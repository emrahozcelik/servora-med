import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  ApiClient,
  BASE_URL,
  DbVerifier,
  EVIDENCE_DIR,
  FLEET_EVIDENCE_DIR,
  WEB_ROOT,
  ensureAccounts,
  resolveGitSha,
  restartFastifyWithFlag,
  setupFixtures,
} from './lib.mjs';

const playwrightMod = await import(
  pathToFileURL(resolve(WEB_ROOT, 'node_modules/playwright/index.mjs')).href
);
const { chromium } = playwrightMod;

const sourceSha = resolveGitSha();
mkdirSync(EVIDENCE_DIR, { recursive: true });
if (FLEET_EVIDENCE_DIR) mkdirSync(FLEET_EVIDENCE_DIR, { recursive: true });

function saveEvidenceFile(filename, content) {
  const target = resolve(EVIDENCE_DIR, filename);
  writeFileSync(target, content);
  if (FLEET_EVIDENCE_DIR) {
    copyFileSync(target, resolve(FLEET_EVIDENCE_DIR, filename));
  }
}

async function capturePng(page, filename, evidenceList) {
  const target = resolve(EVIDENCE_DIR, filename);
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

const uiStorageStateCache = new Map();

async function openUiSession(browser, email, password, viewport) {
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

const results = [];
let db = null;
let browser = null;
let flagToggledOff = false;

try {
  console.log('[run-a] Ensuring acceptance accounts...');
  const { accounts, sessions } = await ensureAccounts();

  console.log('[run-a] Setting up isolated API + Org2 fixtures...');
  const fixtures = await setupFixtures(accounts, sessions);
  saveEvidenceFile('fixtures.json', JSON.stringify(fixtures, null, 2) + '\n');

  db = new DbVerifier();
  browser = await chromium.launch({ headless: true });

  const staffApi = sessions.staff.client;
  const managerApi = sessions.manager.client;
  const staff2Api = sessions.staff2.client;
  const org2ManagerApi = sessions.org2Manager.client;
  const org2StaffApi = sessions.org2Staff.client;

  const jobA = fixtures.org1.jobA;
  const jobB = fixtures.org1.jobB;
  const jobC = fixtures.org1.jobC;
  const jobD = fixtures.org1.jobD;

  // =========================================================================
  // Pre-end negative on Job A BEFORE waiting for scheduledEndsAt
  // =========================================================================
  console.log('[run-a] S1 pre-end negative checks on Job A...');
  const s1Evidence = [];
  const s1DbChecks = [];
  let s1PreEndPassed = false;
  let s1PreEndNote = '';

  const preEndGet = await staffApi.get(`/api/job-cards/${jobA.id}`);
  assert.equal(preEndGet.status, 200);
  assert.equal(preEndGet.data.pastMeetingRecordAvailable, false, 'Expected pastMeetingRecordAvailable=false before scheduledEndsAt');

  const preEndPost = await staffApi.post(`/api/job-cards/${jobA.id}/record-past-meeting`, {
    clientActionId: randomUUID(),
    expectedVersion: preEndGet.data.version,
    meetingAt: new Date().toISOString(),
  });
  assert.equal(preEndPost.status, 409, `Expected 409 before scheduledEndsAt, got ${preEndPost.status}: ${preEndPost.text}`);
  assert.equal(preEndPost.data.code, 'PAST_MEETING_RECORD_NOT_ELIGIBLE');

  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const ui = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, vp);
    try {
      await ui.goto(`/jobs/${jobA.id}`, '[data-job-decision-panel="true"]');
      const triggerCount = await ui.page.locator('[data-past-meeting-record-trigger="true"]').count();
      assert.equal(triggerCount, 0, `Trigger must be absent before scheduledEndsAt at ${vp.width}px`);
      await capturePng(ui.page, `s1-pre-end-${vp.width}.png`, s1Evidence);
    } finally {
      await ui.close();
    }
  }
  s1PreEndPassed = true;
  s1PreEndNote = `pre-end GET available=false, POST=${preEndPost.status}/${preEndPost.data.code}, UI button count=0 at 1440 & 390`;

  // =========================================================================
  // Wait once until Job A scheduledEndsAt passes (+ 2.5s safety margin)
  // =========================================================================
  const endMs = Date.parse(jobA.scheduledEndsAt);
  const minReadyMs = Math.max(endMs + 2_500, Date.parse(jobA.acceptedAt) + 125_000);
  const waitMs = Math.max(0, minReadyMs - Date.now());
  console.log(`[run-a] Waiting ${Math.ceil(waitMs / 1000)}s (${waitMs}ms) until Job A scheduledEndsAt (${jobA.scheduledEndsAt}) passes...`);
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
  const actualWaitedMs = waitMs;

  // =========================================================================
  // S1: Staff records past meeting in browser + remaining negatives
  // =========================================================================
  console.log('[run-a] Running S1...');
  try {
    assert(s1PreEndPassed);

    // Negative: job without request/declaration (Job C)
    const jobCGet = await staffApi.get(`/api/job-cards/${jobC.id}`);
    assert.equal(jobCGet.status, 200);
    assert.equal(jobCGet.data.pastMeetingRecordAvailable, false);
    const jobCPost = await staffApi.post(`/api/job-cards/${jobC.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobCGet.data.version,
      meetingAt: new Date(Date.now() - 5_000).toISOString(),
    });
    assert.equal(jobCPost.status, 409);
    assert.equal(jobCPost.data.code, 'PAST_MEETING_RECORD_NOT_ELIGIBLE');
    {
      const uiC = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiC.goto(`/jobs/${jobC.id}`, '[data-job-decision-panel="true"]');
        assert.equal(await uiC.page.locator('[data-past-meeting-record-trigger="true"]').count(), 0);
        await capturePng(uiC.page, 's1-no-request-1440.png', s1Evidence);
      } finally {
        await uiC.close();
      }
    }

    // Negative: second staff (not assignee) on Job A
    const s2Get = await staff2Api.get(`/api/job-cards/${jobA.id}`);
    assert([403, 404].includes(s2Get.status), `Expected 403/404 for STAFF2 GET, got ${s2Get.status}`);
    const s2Post = await staff2Api.post(`/api/job-cards/${jobA.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobA.version,
      meetingAt: new Date(Date.now() - 5_000).toISOString(),
    });
    assert([403, 404].includes(s2Post.status), `Expected 403/404 for STAFF2 POST, got ${s2Post.status}`);
    {
      const uiS2 = await openUiSession(browser, accounts.STAFF2_EMAIL, accounts.STAFF2_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiS2.goto(`/jobs/${jobA.id}`, 'main');
        assert.equal(await uiS2.page.locator('[data-past-meeting-record-trigger="true"]').count(), 0);
      } finally {
        await uiS2.close();
      }
    }

    // Negative: Org 2 manager and staff on Job A
    const o2mGet = await org2ManagerApi.get(`/api/job-cards/${jobA.id}`);
    assert([403, 404].includes(o2mGet.status), `Expected 403/404 for ORG2_MANAGER GET, got ${o2mGet.status}`);
    const o2mPost = await org2ManagerApi.post(`/api/job-cards/${jobA.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobA.version,
      meetingAt: new Date(Date.now() - 5_000).toISOString(),
    });
    assert([403, 404].includes(o2mPost.status), `Expected 403/404 for ORG2_MANAGER POST, got ${o2mPost.status}`);

    const o2sGet = await org2StaffApi.get(`/api/job-cards/${jobA.id}`);
    assert([403, 404].includes(o2sGet.status), `Expected 403/404 for ORG2_STAFF GET, got ${o2sGet.status}`);
    const o2sPost = await org2StaffApi.post(`/api/job-cards/${jobA.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobA.version,
      meetingAt: new Date(Date.now() - 5_000).toISOString(),
    });
    assert([403, 404].includes(o2sPost.status), `Expected 403/404 for ORG2_STAFF POST, got ${o2sPost.status}`);

    // Mobile 390x844 inspection of entry & drawer before recording
    {
      const ui390 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 390, height: 844 });
      try {
        await ui390.goto(`/jobs/${jobA.id}`, '[data-past-meeting-record-trigger="true"]');
        const trigger390 = ui390.page.locator('[data-past-meeting-record-trigger="true"]');
        assert.equal((await trigger390.textContent()).trim(), 'Geçmiş görüşmeyi kaydet');
        await capturePng(ui390.page, 's1-entry-390.png', s1Evidence);

        await trigger390.click();
        const drawer390 = ui390.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer390.waitFor({ state: 'visible' });
        await drawer390.getByText('Görüşmenin yapıldığı zaman', { exact: false }).waitFor({ state: 'visible' });
        await capturePng(ui390.page, 's1-drawer-390.png', s1Evidence);
        await drawer390.getByRole('button', { name: 'Vazgeç', exact: true }).click();
        await drawer390.waitFor({ state: 'hidden' });
      } finally {
        await ui390.close();
      }
    }

    // Desktop 1440x900: open drawer, fill time, click primary "Geçmiş görüşmeyi kaydet"
    {
      const ui1440 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await ui1440.goto(`/jobs/${jobA.id}`, '[data-past-meeting-record-trigger="true"]');
        const trigger = ui1440.page.locator('[data-past-meeting-record-trigger="true"]');
        await capturePng(ui1440.page, 's1-entry-1440.png', s1Evidence);

        await trigger.click();
        const drawer = ui1440.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        await drawer.getByLabel('Görüşmenin yapıldığı zaman').waitFor({ state: 'visible' });
        const meetingLocal = toIstanbulLocalMinute(Date.now() - 15_000);
        await drawer.locator('#past-meeting-at').fill(meetingLocal);
        await capturePng(ui1440.page, 's1-drawer-1440.png', s1Evidence);

        const submitBtn = drawer.locator('button[type="submit"]');
        assert.equal((await submitBtn.textContent()).trim(), 'Geçmiş görüşmeyi kaydet');
        await submitBtn.click();

        await ui1440.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        const badge = ui1440.page.locator('[data-past-meeting-pending-badge="true"]');
        await badge.waitFor({ state: 'visible' });
        assert.equal((await badge.textContent()).trim(), 'Geçmiş görüşme · Sonuç kaydı bekleniyor');
        await capturePng(ui1440.page, 's1-settled-1440.png', s1Evidence);
      } finally {
        await ui1440.close();
      }
    }

    const postRecordJobA = (await staffApi.get(`/api/job-cards/${jobA.id}`)).data;
    assert.equal(postRecordJobA.status, 'IN_PROGRESS');
    assert.equal(postRecordJobA.pastMeetingResultPending, true);
    assert(postRecordJobA.retrospectiveRecordedAt !== null);

    const dbRowA = await db.query(
      `SELECT id, status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobA.id],
    );
    s1DbChecks.push({
      purpose: 'Job A status IN_PROGRESS and retrospective_recorded_at set',
      result: dbRowA[0],
    });

    results.push({
      id: 'S1',
      status: 'PASS',
      method: 'Browser UI (1440x900 & 390x844) + API negatives + DB check',
      sourceSha,
      expected: 'Staff records past meeting via drawer -> IN_PROGRESS, receipt shown, badge visible; negatives (pre-end, no-request, STAFF2, Org2) rejected.',
      actual: `Recorded Job A (${jobA.id}) -> IN_PROGRESS, badge visible; ${s1PreEndNote}; no-request=${jobCPost.status}/${jobCPost.data.code}; STAFF2=${s2Get.status}/${s2Post.status}; ORG2_MGR=${o2mGet.status}/${o2mPost.status}; ORG2_STF=${o2sGet.status}/${o2sPost.status}.`,
      dbChecks: s1DbChecks,
      evidence: s1Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S1',
      status: 'FAIL',
      method: 'Browser UI + API + DB',
      sourceSha,
      expected: 'S1 happy path and all negatives pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s1DbChecks,
      evidence: s1Evidence,
    });
  }

  // =========================================================================
  // S12: Pending visibility across detail, list, board, follow-up (staff & mgr), then disappears after submit
  // =========================================================================
  console.log('[run-a] Running S12...');
  const s12Evidence = [];
  const s12DbChecks = [];
  try {
    const expectedText = 'Geçmiş görüşme · Sonuç kaydı bekleniyor';

    const checkViewsForRole = async (roleLabel, email, password) => {
      // 1440x900 across detail, list, board, follow-up list (+ FollowUpChildrenPanel for manager)
      const ui = await openUiSession(browser, email, password, { width: 1440, height: 900 });
      try {
        // Detail
        await ui.goto(`/jobs/${jobA.id}`, '[data-job-detail-meta="true"]');
        const detailBadge = ui.page.locator('[data-job-detail-meta="true"] [data-past-meeting-pending-badge="true"]');
        await detailBadge.waitFor({ state: 'visible' });
        assert.equal((await detailBadge.textContent()).trim(), expectedText);
        await capturePng(ui.page, `s12-${roleLabel}-detail-1440.png`, s12Evidence);

        // Jobs list
        await ui.goto('/jobs', '.structured-job-list');
        const rowBadge = ui.page.locator(`[data-job-id="${jobA.id}"] [data-past-meeting-pending-badge="true"]`);
        await rowBadge.waitFor({ state: 'visible' });
        assert.equal((await rowBadge.textContent()).trim(), expectedText);
        await capturePng(ui.page, `s12-${roleLabel}-list-1440.png`, s12Evidence);

        // Board
        await ui.goto('/jobs?view=board', '[data-job-board="true"]');
        const boardCard = ui.page.locator(`[data-board-card="${jobA.id}"]`);
        await boardCard.waitFor({ state: 'visible' });
        await boardCard.scrollIntoViewIfNeeded();
        const boardBadge = boardCard.locator('[data-past-meeting-pending-badge="true"]');
        await boardBadge.waitFor({ state: 'visible' });
        assert.equal((await boardBadge.textContent()).trim(), expectedText);
        await capturePng(ui.page, `s12-${roleLabel}-board-1440.png`, s12Evidence);

        // Follow-up workspace view (/jobs?followUp=only)
        await ui.goto('/jobs?followUp=only', '.structured-job-list');
        const fuRowBadge = ui.page.locator(`[data-job-id="${jobA.id}"] [data-past-meeting-pending-badge="true"]`);
        await fuRowBadge.waitFor({ state: 'visible' });
        assert.equal((await fuRowBadge.textContent()).trim(), expectedText);
        await capturePng(ui.page, `s12-${roleLabel}-followup-1440.png`, s12Evidence);

        if (roleLabel === 'manager') {
          await ui.goto(`/jobs/${fixtures.org1.sourceGeneralTaskId}`, '.follow-up-children');
          const childBadge = ui.page.locator('.follow-up-children [data-past-meeting-pending-badge="true"]');
          await childBadge.waitFor({ state: 'visible' });
          assert.equal((await childBadge.textContent()).trim(), expectedText);
          await capturePng(ui.page, 's12-manager-followup-children-1440.png', s12Evidence);
        }
      } finally {
        await ui.close();
      }

      // 390x844 mobile spot-check on detail
      const ui390 = await openUiSession(browser, email, password, { width: 390, height: 844 });
      try {
        await ui390.goto(`/jobs/${jobA.id}`, '[data-job-detail-meta="true"]');
        const detailBadge = ui390.page.locator('[data-job-detail-meta="true"] [data-past-meeting-pending-badge="true"]');
        await detailBadge.waitFor({ state: 'visible' });
        assert.equal((await detailBadge.textContent()).trim(), expectedText);
        await capturePng(ui390.page, `s12-${roleLabel}-detail-390.png`, s12Evidence);
      } finally {
        await ui390.close();
      }
    };

    await checkViewsForRole('staff', accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD);
    await checkViewsForRole('manager', accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD);

    // Now Staff edits meeting result and submits Job A in browser -> badge must disappear!
    {
      const uiSubmit = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiSubmit.goto(`/jobs/${jobA.id}`, '.meeting-details');
        await uiSubmit.page.locator('.meeting-details button.secondary-button').click();
        const drawer = uiSubmit.page.locator('.meeting-result-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        await drawer.locator('#meeting-outcome').selectOption('POSITIVE');
        await drawer.locator('#meeting-met-contact').selectOption(fixtures.org1.contactId);
        await drawer.locator('#meeting-summary').fill('Müşteri ile geçmiş görüşme sonucu olumlu tamamlandı.');
        await drawer.getByRole('button', { name: 'Görüşme sonucunu kaydet', exact: true }).click();
        await uiSubmit.page.getByText('Görüşme sonucu kaydedildi.', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
        await drawer.waitFor({ state: 'hidden' });

        // Submit for approval
        await uiSubmit.page.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        const dialog = uiSubmit.page.locator('[role="dialog"]');
        await dialog.waitFor({ state: 'visible' });
        await dialog.locator('textarea').fill('Geçmiş görüşme sonucu onay için gönderildi.');
        await dialog.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        await dialog.waitFor({ state: 'hidden', timeout: 15_000 });

        await uiSubmit.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        assert.equal(await uiSubmit.page.locator('[data-past-meeting-pending-badge="true"]').count(), 0);
        await capturePng(uiSubmit.page, 's12-after-submit-detail-1440.png', s12Evidence);

        // Verify disappeared on list, board, and follow-up
        await uiSubmit.goto('/jobs', '.structured-job-list');
        assert.equal(await uiSubmit.page.locator(`[data-job-id="${jobA.id}"] [data-past-meeting-pending-badge="true"]`).count(), 0);
        await uiSubmit.goto('/jobs?view=board', '[data-job-board="true"]');
        assert.equal(await uiSubmit.page.locator(`[data-board-card="${jobA.id}"] [data-past-meeting-pending-badge="true"]`).count(), 0);
        await uiSubmit.goto('/jobs?followUp=only', '.structured-job-list');
        assert.equal(await uiSubmit.page.locator(`[data-job-id="${jobA.id}"] [data-past-meeting-pending-badge="true"]`).count(), 0);
      } finally {
        await uiSubmit.close();
      }
    }

    // Manager also sees badge gone on detail & FollowUpChildrenPanel
    {
      const uiMgrAfter = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgrAfter.goto(`/jobs/${jobA.id}`, '[data-job-detail-meta="true"]');
        assert.equal(await uiMgrAfter.page.locator('[data-past-meeting-pending-badge="true"]').count(), 0);
        await uiMgrAfter.goto(`/jobs/${fixtures.org1.sourceGeneralTaskId}`, '.follow-up-children');
        assert.equal(await uiMgrAfter.page.locator('.follow-up-children [data-past-meeting-pending-badge="true"]').count(), 0);
      } finally {
        await uiMgrAfter.close();
      }
    }

    const dbS12 = await db.query(
      `SELECT status, retrospective_recorded_at FROM job_cards WHERE id = $1`,
      [jobA.id],
    );
    s12DbChecks.push({ purpose: 'Job A moved to WAITING_APPROVAL after submit', result: dbS12[0] });

    results.push({
      id: 'S12',
      status: 'PASS',
      method: 'Browser UI (1440x900 & 390x844, Staff & Manager)',
      sourceSha,
      expected: 'Pending badge visible in detail, list, board, and follow-up views for staff & manager before submit; disappears after submit.',
      actual: 'Verified badge text "Geçmiş görüşme · Sonuç kaydı bekleniyor" across detail, list, board, /jobs?followUp=only (staff & manager) and FollowUpChildrenPanel (manager); verified badge disappeared on all views after submit.',
      dbChecks: s12DbChecks,
      evidence: s12Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S12',
      status: 'FAIL',
      method: 'Browser UI',
      sourceSha,
      expected: 'Pending badge visible before submit and hidden after submit across all views.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s12DbChecks,
      evidence: s12Evidence,
    });
  }

  // =========================================================================
  // S5 & S6: Closure + No fake START (checked before & after Manager approve on Job A)
  // =========================================================================
  console.log('[run-a] Running S5 & S6...');
  const s5Evidence = [];
  const s5DbChecks = [];
  const s6DbChecks = [];
  try {
    // Before approve: change request on Job A must still be OPEN, and LATE_START incident must already be recovered by staff at retrospective_recorded_at
    const preApproveCr = await db.query(
      `SELECT id, state, resolution, resolved_at, resolved_by
         FROM job_card_change_requests
        WHERE job_card_id = $1`,
      [jobA.id],
    );
    assert.equal(preApproveCr.length, 1);
    assert.equal(preApproveCr[0].state, 'OPEN', 'Open CR must remain OPEN after staff record and submit before manager approve');
    s5DbChecks.push({ purpose: 'CR stays OPEN before manager approve', result: preApproveCr[0] });

    const preApproveInc = await db.query(
      `SELECT i.id, i.delay_type, i.episode_no, i.deadline_at, i.breached_at,
              i.recovered_at, i.recovery_actor_user_id, i.ended_at, i.end_reason,
              j.retrospective_recorded_at
         FROM job_card_overdue_incidents i
         JOIN job_cards j ON j.id = i.job_card_id
        WHERE i.job_card_id = $1`,
      [jobA.id],
    );
    assert.equal(preApproveInc.length, 1, 'Expected exactly 1 LATE_START overdue incident on Job A');
    assert.equal(preApproveInc[0].delay_type, 'LATE_START');
    assert(preApproveInc[0].recovered_at !== null, 'LATE_START incident must be recovered');
    assert.equal(preApproveInc[0].recovery_actor_user_id, fixtures.org1.staffId);
    assert.equal(
      new Date(preApproveInc[0].recovered_at).toISOString(),
      new Date(preApproveInc[0].retrospective_recorded_at).toISOString(),
      'LATE_START recovered_at must equal retrospective_recorded_at',
    );
    s5DbChecks.push({ purpose: 'LATE_START closed at record time with staff actor', result: preApproveInc[0] });

    // Manager approves Job A (without sale) in browser
    {
      const uiMgrApprove = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgrApprove.goto(`/jobs/${jobA.id}`, '[data-job-decision-panel="true"]');
        await uiMgrApprove.page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
        const dialog = uiMgrApprove.page.locator('[role="dialog"]');
        await dialog.waitFor({ state: 'visible' });
        await dialog.locator('textarea').fill('Yönetici kontrolü tamamlandı, onaylandı.');
        await dialog.getByRole('button', { name: 'İşi tamamla', exact: true }).click();
        await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
        await uiMgrApprove.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiMgrApprove.page, 's5-approved-1440.png', s5Evidence);
      } finally {
        await uiMgrApprove.close();
      }
    }

    // After approve: CR closed SUPERSEDED; no open intervention in API or DB
    const postApproveCr = await db.query(
      `SELECT id, state, resolution, resolved_at, resolved_by
         FROM job_card_change_requests
        WHERE job_card_id = $1`,
      [jobA.id],
    );
    assert.equal(postApproveCr[0].state, 'CLOSED');
    assert.equal(postApproveCr[0].resolution, 'SUPERSEDED');
    assert.equal(postApproveCr[0].resolved_by, fixtures.org1.managerId);
    s5DbChecks.push({ purpose: 'CR closed SUPERSEDED after manager approve', result: postApproveCr[0] });

    const openInc = await db.query(
      `SELECT COUNT(*)::int AS open_incidents
         FROM job_card_overdue_incidents
        WHERE job_card_id = $1 AND recovered_at IS NULL AND ended_at IS NULL`,
      [jobA.id],
    );
    assert.equal(openInc[0].open_incidents, 0);
    const openOffers = await db.query(
      `SELECT COUNT(*)::int AS open_offers
         FROM job_card_assignment_offers
        WHERE job_card_id = $1 AND state = 'OPEN'`,
      [jobA.id],
    );
    assert.equal(openOffers[0].open_offers, 0);
    s5DbChecks.push({ purpose: 'No open DB incidents or offers after completion', result: { ...openInc[0], ...openOffers[0] } });

    const interventionsRes = await managerApi.get('/api/job-cards/interventions?filter=ALL&limit=100');
    assert.equal(interventionsRes.status, 200);
    assert(!interventionsRes.data.items.some((it) => it.jobCardId === jobA.id), 'Job A must not appear in /interventions');
    const trackingRes = await managerApi.get('/api/job-cards/interventions/tracking?limit=100');
    assert.equal(trackingRes.status, 200);
    assert(!trackingRes.data.items.some((it) => it.jobCardId === jobA.id), 'Job A must not appear in /interventions/tracking');
    s5DbChecks.push({
      purpose: 'Interventions API & tracking API show zero open items for Job A',
      result: {
        interventionsHasJobA: false,
        trackingHasJobA: false,
      },
    });

    results.push({
      id: 'S5',
      status: 'PASS',
      method: 'Browser UI approve + Interventions API + DB verification',
      sourceSha,
      expected: 'LATE_START closed at record time with staff actor; open CR stays OPEN after record and closes SUPERSEDED on approve; zero open interventions after completion.',
      actual: 'All DB and interventions/tracking API closure checks passed for Job A.',
      dbChecks: s5DbChecks,
      evidence: s5Evidence,
    });

    // S6 DB invariants on Job A
    const s6Card = await db.query(
      `SELECT id, type, status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobA.id],
    );
    assert.equal(s6Card[0].started_at, null, 'started_at must remain NULL');
    assert(s6Card[0].retrospective_recorded_at !== null, 'retrospective_recorded_at must be set');
    s6DbChecks.push({ purpose: 'job_cards started_at IS NULL and retrospective_recorded_at set', result: s6Card[0] });

    const s6Act = await db.query(
      `SELECT event_type, COUNT(*)::int AS cnt
         FROM job_card_activity_logs
        WHERE job_card_id = $1
        GROUP BY event_type
        ORDER BY event_type`,
      [jobA.id],
    );
    const actMap = Object.fromEntries(s6Act.map((r) => [r.event_type, r.cnt]));
    assert.equal(actMap.JOB_STARTED ?? 0, 0, 'No JOB_STARTED activity allowed');
    assert.equal(actMap.JOB_PAST_MEETING_RECORDED ?? 0, 1, 'Exactly 1 JOB_PAST_MEETING_RECORDED activity required');
    s6DbChecks.push({ purpose: 'Activity counts (0 JOB_STARTED, 1 JOB_PAST_MEETING_RECORDED)', result: actMap });

    const s6Loc = await db.query(
      `SELECT COUNT(*)::int AS location_rows
         FROM job_action_locations
        WHERE job_card_id = $1`,
      [jobA.id],
    );
    assert.equal(s6Loc[0].location_rows, 0, 'No job_action_locations row allowed for retrospective record');
    s6DbChecks.push({ purpose: 'job_action_locations count = 0', result: s6Loc[0] });

    const s6Dups = await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM job_cards WHERE source_job_card_id = $1) AS follow_up_children_for_source,
         (SELECT COUNT(*)::int FROM job_cards WHERE sale_source_visit_id = $2) AS linked_sales_for_job_a`,
      [fixtures.org1.sourceGeneralTaskId, jobA.id],
    );
    assert.equal(s6Dups[0].follow_up_children_for_source, 1);
    assert.equal(s6Dups[0].linked_sales_for_job_a, 0);
    s6DbChecks.push({ purpose: 'No duplicate meeting or sale card created', result: s6Dups[0] });

    results.push({
      id: 'S6',
      status: 'PASS',
      method: 'Read-only PostgreSQL verification on Job A',
      sourceSha,
      expected: 'started_at IS NULL, retrospective_recorded_at set once, 0 JOB_STARTED activity, 1 JOB_PAST_MEETING_RECORDED, 0 location rows, no duplicate meeting/sale.',
      actual: 'All S6 DB invariants verified on Job A.',
      dbChecks: s6DbChecks,
      evidence: [],
    });
  } catch (err) {
    if (!results.some((r) => r.id === 'S5')) {
      results.push({
        id: 'S5',
        status: 'FAIL',
        method: 'Browser UI + API + DB',
        sourceSha,
        expected: 'S5 closure checks pass.',
        actual: err instanceof Error ? err.stack || err.message : String(err),
        dbChecks: s5DbChecks,
        evidence: s5Evidence,
      });
    }
    if (!results.some((r) => r.id === 'S6')) {
      results.push({
        id: 'S6',
        status: 'FAIL',
        method: 'DB verification',
        sourceSha,
        expected: 'S6 no-fake-START DB invariants pass.',
        actual: err instanceof Error ? err.stack || err.message : String(err),
        dbChecks: s6DbChecks,
        evidence: [],
      });
    }
  }

  // =========================================================================
  // S3: Manager declares first (MEETING_HELD), then Staff records, then both times visible on approval review
  // =========================================================================
  console.log('[run-a] Running S3...');
  const s3Evidence = [];
  const s3DbChecks = [];
  try {
    // Ensure distinct minutes: managerReportedLocal = ceil(acceptedAt), staffMeetingLocal = floor(now) > managerReportedLocal
    const jobBAcceptedMs = Date.parse(jobB.acceptedAt);
    const ceilMinMs = Math.ceil(jobBAcceptedMs / 60_000) * 60_000;
    let floorNowMs = Math.floor(Date.now() / 60_000) * 60_000;
    if (floorNowMs <= ceilMinMs) {
      const extraWait = (ceilMinMs + 61_000) - Date.now();
      if (extraWait > 0) await new Promise((r) => setTimeout(r, extraWait));
      floorNowMs = Math.floor(Date.now() / 60_000) * 60_000;
    }
    const managerReportedLocal = toIstanbulLocalMinute(ceilMinMs);
    const staffMeetingLocal = toIstanbulLocalMinute(floorNowMs);
    assert.notEqual(managerReportedLocal, staffMeetingLocal);

    // 390x844 check of ManagerRecoveryDrawer MEETING_HELD option before desktop confirm
    {
      const uiMgr390 = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 390, height: 844 });
      try {
        await uiMgr390.goto(`/jobs/${jobB.id}`, '[data-manager-recovery-trigger="true"]');
        await uiMgr390.page.locator('[data-manager-recovery-trigger="true"]').click();
        const form390 = uiMgr390.page.locator('[data-manager-recovery-form="true"]');
        await form390.waitFor({ state: 'visible' });
        await form390.locator('[data-recovery-decision="MEETING_HELD"]').click();
        await form390.locator('[data-recovery-preview="MEETING_HELD"]').waitFor({ state: 'visible' });
        await capturePng(uiMgr390.page, 's3-manager-drawer-390.png', s3Evidence);
        await uiMgr390.page.locator('.manager-recovery-drawer-root').getByRole('button', { name: 'Vazgeç', exact: true }).click();
      } finally {
        await uiMgr390.close();
      }
    }

    // 1440x900 Manager selects MEETING_HELD, enters reported time + note, confirms
    {
      const uiMgr = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgr.goto(`/jobs/${jobB.id}`, '[data-manager-recovery-trigger="true"]');
        await uiMgr.page.locator('[data-manager-recovery-trigger="true"]').click();
        const form = uiMgr.page.locator('[data-manager-recovery-form="true"]');
        await form.waitFor({ state: 'visible' });
        const option = form.locator('[data-recovery-decision="MEETING_HELD"]');
        assert(
          (await option.textContent()).includes('Görüşme gerçekleşti, sonuç kaydı bekleniyor'),
          'Expected MEETING_HELD option label',
        );
        await option.click();
        await form.locator('input[name="reportedMeetingAt"]').fill(managerReportedLocal);
        await form.locator('textarea[name="meetingHeldNote"]').fill('Yönetici klinikle görüşmenin yapıldığını teyit etti.');
        await capturePng(uiMgr.page, 's3-manager-drawer-1440.png', s3Evidence);

        await form.locator('[data-recovery-submit="true"]').click();
        await uiMgr.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiMgr.page, 's3-manager-receipt-1440.png', s3Evidence);
      } finally {
        await uiMgr.close();
      }
    }

    // Verify DB after Manager MEETING_HELD declaration
    const dbAfterDecl = await db.query(
      `SELECT cr.id, cr.state, cr.resolution, cr.reported_meeting_at, cr.resolved_by, j.status AS job_status
         FROM job_card_change_requests cr
         JOIN job_cards j ON j.id = cr.job_card_id
        WHERE cr.job_card_id = $1`,
      [jobB.id],
    );
    assert.equal(dbAfterDecl[0].state, 'CLOSED');
    assert.equal(dbAfterDecl[0].resolution, 'MEETING_HELD');
    assert(dbAfterDecl[0].reported_meeting_at !== null);
    assert.equal(dbAfterDecl[0].job_status, 'ACCEPTED');
    s3DbChecks.push({ purpose: 'CR closed MEETING_HELD with reported_meeting_at while job remains ACCEPTED', result: dbAfterDecl[0] });

    // Staff records past meeting on Job B with staffMeetingLocal, fills result, and submits
    {
      const uiStaff = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaff.goto(`/jobs/${jobB.id}`, '[data-past-meeting-record-trigger="true"]');
        await uiStaff.page.locator('[data-past-meeting-record-trigger="true"]').click();
        const drawer = uiStaff.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        await drawer.locator('#past-meeting-at').fill(staffMeetingLocal);
        await drawer.locator('button[type="submit"]').click();
        await uiStaff.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiStaff.page, 's3-staff-record-1440.png', s3Evidence);

        // Save meeting result
        await uiStaff.page.locator('.meeting-details button.secondary-button').click();
        const mdDrawer = uiStaff.page.locator('.meeting-result-drawer .form-drawer[role="dialog"]');
        await mdDrawer.waitFor({ state: 'visible' });
        await mdDrawer.locator('#meeting-outcome').selectOption('POSITIVE');
        await mdDrawer.locator('#meeting-met-contact').selectOption(fixtures.org1.contactId);
        await mdDrawer.locator('#meeting-summary').fill('Personel görüşme saatini ve özetini ayrı olarak kaydetti.');
        await mdDrawer.getByRole('button', { name: 'Görüşme sonucunu kaydet', exact: true }).click();
        await uiStaff.page.getByText('Görüşme sonucu kaydedildi.', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
        await mdDrawer.waitFor({ state: 'hidden' });

        // Submit for approval
        await uiStaff.page.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        const dialog = uiStaff.page.locator('[role="dialog"]');
        await dialog.waitFor({ state: 'visible' });
        await dialog.locator('textarea').fill('Yönetici beyanlı geçmiş görüşme onaya gönderildi.');
        await dialog.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
      } finally {
        await uiStaff.close();
      }
    }

    const dbTwoTimes = await db.query(
      `SELECT cr.reported_meeting_at, md.meeting_at AS staff_meeting_at, j.status, j.retrospective_recorded_at
         FROM job_cards j
         JOIN job_card_change_requests cr ON cr.job_card_id = j.id
         JOIN job_card_meeting_details md ON md.job_card_id = j.id
        WHERE j.id = $1`,
      [jobB.id],
    );
    assert.equal(dbTwoTimes[0].status, 'WAITING_APPROVAL');
    assert.notEqual(
      new Date(dbTwoTimes[0].reported_meeting_at).toISOString(),
      new Date(dbTwoTimes[0].staff_meeting_at).toISOString(),
      'Manager reported_meeting_at and staff meeting_at must stay stored separately',
    );
    s3DbChecks.push({ purpose: 'Separate manager reported_meeting_at and staff meeting_at in DB', result: dbTwoTimes[0] });

    // Manager opens approval review at 1440x900 & 390x844 and sees both times side by side
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const uiMgrRev = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, vp);
      try {
        await uiMgrRev.goto(`/jobs/${jobB.id}`, '[data-approval-review-meeting-times="true"]');
        const timesBlock = uiMgrRev.page.locator('[data-approval-review-meeting-times="true"]');
        const text = await timesBlock.textContent();
        assert(text.includes('Personelin kaydettiği görüşme zamanı'), 'Missing staff time label on approval review');
        assert(text.includes('Yöneticinin beyan ettiği görüşme zamanı'), 'Missing manager time label on approval review');
        assert.equal(await timesBlock.locator('time').count() >= 2, true);
        await capturePng(uiMgrRev.page, `s3-approval-review-${vp.width}.png`, s3Evidence);
      } finally {
        await uiMgrRev.close();
      }
    }

    results.push({
      id: 'S3',
      status: 'PASS',
      method: 'Browser UI (Manager + Staff + Manager review at 1440 & 390) + DB verification',
      sourceSha,
      expected: 'Manager declares MEETING_HELD with reportedMeetingAt; Staff records distinct meetingAt & submits; DB stores both separately and approval review displays both side by side.',
      actual: `Manager declared (${managerReportedLocal}), Staff recorded (${staffMeetingLocal}), both distinct times persisted in DB and displayed side by side on JobApprovalReviewPanel.`,
      dbChecks: s3DbChecks,
      evidence: s3Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S3',
      status: 'FAIL',
      method: 'Browser UI + DB',
      sourceSha,
      expected: 'S3 manager-first declaration + staff record + side-by-side approval review pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s3DbChecks,
      evidence: s3Evidence,
    });
  }

  // =========================================================================
  // FLAG: Fastify off/on toggle with PAST_MEETING_RECOVERY_ENABLED=false -> true on Job D
  // =========================================================================
  console.log('[run-a] Running FLAG off/on...');
  const flagEvidence = [];
  const flagDbChecks = [];
  try {
    // Baseline before toggle: Job D is eligible
    const preToggleGet = await staffApi.get(`/api/job-cards/${jobD.id}`);
    assert.equal(preToggleGet.status, 200);
    assert.equal(preToggleGet.data.pastMeetingRecordAvailable, true);

    // 1. Restart Fastify with PAST_MEETING_RECOVERY_ENABLED=false
    console.log('[run-a] Restarting Fastify with PAST_MEETING_RECOVERY_ENABLED=false...');
    flagToggledOff = true;
    const offPid = await restartFastifyWithFlag('false');

    // Re-authenticate API clients (sessions are in DB, so existing cookies still work, but let's verify)
    const offGet = await staffApi.get(`/api/job-cards/${jobD.id}`);
    assert.equal(offGet.status, 200);
    assert.equal(offGet.data.pastMeetingRecordAvailable, false);
    assert.equal(offGet.data.meetingHeldDecisionAvailable, false);
    assert.equal(offGet.data.pastMeetingResultPending, false);
    assert.equal(offGet.data.retrospectiveRecordedAt, null);
    assert.equal(offGet.data.meetingHeldDeclaration, null);
    assert(offGet.data.workflowContext.allowedCommands.includes('START'), 'Normal START must still be offered when flag is false');

    const offPost = await staffApi.post(`/api/job-cards/${jobD.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: offGet.data.version,
      meetingAt: new Date(Date.now() - 10_000).toISOString(),
    });
    assert.equal(offPost.status, 409);
    assert.equal(offPost.data.code, 'PAST_MEETING_RECOVERY_DISABLED');

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const uiOff = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, vp);
      try {
        await uiOff.goto(`/jobs/${jobD.id}`, '[data-job-decision-panel="true"]');
        assert.equal(await uiOff.page.locator('[data-past-meeting-record-trigger="true"]').count(), 0);
        await uiOff.page.getByRole('button', { name: 'İşi başlat', exact: true }).waitFor({ state: 'visible' });
        await capturePng(uiOff.page, `flag-off-${vp.width}.png`, flagEvidence);
      } finally {
        await uiOff.close();
      }
    }

    // 2. Restart Fastify back with PAST_MEETING_RECOVERY_ENABLED=true
    console.log('[run-a] Restarting Fastify with PAST_MEETING_RECOVERY_ENABLED=true...');
    const onPid = await restartFastifyWithFlag('true');
    flagToggledOff = false;

    const onGet = await staffApi.get(`/api/job-cards/${jobD.id}`);
    assert.equal(onGet.status, 200);
    assert.equal(onGet.data.pastMeetingRecordAvailable, true);

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const uiOn = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, vp);
      try {
        await uiOn.goto(`/jobs/${jobD.id}`, '[data-past-meeting-record-trigger="true"]');
        await uiOn.page.locator('[data-past-meeting-record-trigger="true"]').waitFor({ state: 'visible' });
        await capturePng(uiOn.page, `flag-on-${vp.width}.png`, flagEvidence);
      } finally {
        await uiOn.close();
      }
    }

    results.push({
      id: 'FLAG',
      status: 'PASS',
      method: 'Fastify process restart (env override) + API + Browser UI (1440 & 390)',
      sourceSha,
      expected: 'Flag=false: no button, DTO facts false/null, POST rejected with PAST_MEETING_RECOVERY_DISABLED, normal START offered; Flag=true: button returns.',
      actual: `Restarted Fastify (off pid=${offPid} -> on pid=${onPid}): flag=false returned DTO facts false/null, START in allowedCommands, POST=409/PAST_MEETING_RECOVERY_DISABLED, UI START visible & PM button absent; flag=true restored PM button and pastMeetingRecordAvailable=true.`,
      dbChecks: flagDbChecks,
      evidence: flagEvidence,
    });
  } catch (err) {
    results.push({
      id: 'FLAG',
      status: 'FAIL',
      method: 'Fastify restart + API + Browser UI',
      sourceSha,
      expected: 'Flag off/on toggle behaves cleanly and leaves flag=true.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: flagDbChecks,
      evidence: flagEvidence,
    });
  }

  // Write results.json & Turkish README.md
  const metaSummary = {
    sourceSha,
    baseUrl: BASE_URL,
    waitedForScheduledEndMs: actualWaitedMs,
    results,
  };
  saveEvidenceFile('results.json', JSON.stringify(results, null, 2) + '\n');
  saveEvidenceFile('run-meta.json', JSON.stringify(metaSummary, null, 2) + '\n');

  const lines = [
    '# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu A)',
    '',
    `- **SHA:** \`${sourceSha}\``,
    `- **Ortam:** \`${BASE_URL}\` (gerçek Vite preview + Fastify + PostgreSQL 17)`,
    `- **Planlanan bitiş bekleme süresi:** ${Math.round(actualWaitedMs / 1000)} sn (${actualWaitedMs} ms)`,
    '',
    '| Senaryo | Durum | Özet |',
    '| --- | --- | --- |',
    ...results.map((r) => `| ${r.id} | ${r.status} | ${r.actual.replace(/\|/g, '/')} |`),
    '',
    '## Fixture Kimlikleri',
    '',
    `- Org 1: \`${fixtures.org1.organizationId}\``,
    `- Kaynak Tamamlanan Görev: \`${fixtures.org1.sourceGeneralTaskId}\``,
    `- Job A (S1/S5/S6/S12): \`${fixtures.org1.jobA.id}\``,
    `- Job B (S3): \`${fixtures.org1.jobB.id}\``,
    `- Job C (S1 talepsiz negatif): \`${fixtures.org1.jobC.id}\``,
    `- Job D (FLAG toggle): \`${fixtures.org1.jobD.id}\``,
    `- Org 2: \`${fixtures.org2.organizationId}\`, Job E: \`${fixtures.org2.jobId}\``,
    '',
  ];
  saveEvidenceFile('README.md', lines.join('\n'));

  console.log('[run-a] Summary:');
  for (const r of results) {
    console.log(`  ${r.id}: ${r.status}`);
  }
  const anyFail = results.some((r) => r.status !== 'PASS');
  if (anyFail) {
    process.exitCode = 1;
  }
} finally {
  if (flagToggledOff) {
    try {
      console.log('[run-a] Restoring Fastify PAST_MEETING_RECOVERY_ENABLED=true in cleanup...');
      await restartFastifyWithFlag('true');
    } catch (restoreErr) {
      console.error('Failed to restore Fastify with flag=true:', restoreErr);
      process.exitCode = 1;
    }
  }
  await browser?.close();
  await db?.close();
}
