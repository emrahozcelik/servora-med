import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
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

const results = [];
let db = null;
let browser = null;
let s2SaleId = null;
let s2Succeeded = false;

try {
  console.log('[run-b] Ensuring acceptance accounts...');
  const { accounts, sessions } = await ensureAccounts();

  console.log('[run-b] Setting up isolated Run B fixtures...');
  const fixtures = await setupFixturesB(accounts, sessions);

  const fixturesSummary = {
    createdAt: fixtures.createdAt,
    org1: {
      organizationId: fixtures.org1.organizationId,
      managerId: fixtures.org1.managerId,
      staffId: fixtures.org1.staffId,
      staff2Id: fixtures.org1.staff2Id,
      customerId: fixtures.org1.customerId,
      contactId: fixtures.org1.contactId,
      productIds: fixtures.org1.products.map((p) => p.id),
      jobIds: Object.fromEntries(
        Object.entries(fixtures.org1.jobs).map(([key, job]) => [key, job.id]),
      ),
    },
    org2: fixtures.org2,
  };
  saveEvidenceFile('fixtures.json', JSON.stringify(fixturesSummary, null, 2) + '\n');

  // Wait once until the next minute boundary after the latest acceptedAt so
  // YYYY-MM-DDTHH:mm UI inputs (:00 seconds) always satisfy acceptedAt <= meetingAt <= now.
  const maxAcceptedMs = Math.max(
    ...Object.values(fixtures.org1.jobs).map((j) => Date.parse(j.acceptedAt)),
  );
  const minuteAlignMs = Math.ceil(maxAcceptedMs / 60_000) * 60_000 + 2_500;
  const alignWaitMs = Math.max(0, minuteAlignMs - Date.now());
  if (alignWaitMs > 0) {
    console.log(`[run-b] Aligning clock past acceptedAt minute boundary (${Math.ceil(alignWaitMs / 1000)}s)...`);
    await new Promise((r) => setTimeout(r, alignWaitMs));
  }

  db = new DbVerifier();
  browser = await chromium.launch({ headless: true });

  const managerApi = sessions.manager.client;
  const staffApi = sessions.staff.client;
  const org2StaffApi = sessions.org2Staff.client;
  const {
    contactId,
    products,
    staffId,
    staff2Id,
    jobs,
  } = fixtures.org1;

  // =========================================================================
  // S2: Linked sale (record -> edit result -> create sale -> save draft -> pair submit)
  // =========================================================================
  console.log('[run-b] Running S2...');
  const s2Evidence = [];
  const s2DbChecks = [];
  try {
    const product = products[0];

    // Mobile 390x844 spot check of eligible visit before recording
    {
      const ui390 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 390, height: 844 });
      try {
        await ui390.goto(`/jobs/${jobs.jobS2.id}`, '[data-past-meeting-record-trigger="true"]');
        await capturePng(ui390.page, 's2-entry-390.png', s2Evidence);
      } finally {
        await ui390.close();
      }
    }

    // Desktop 1440x900 full linked-sale flow
    {
      const ui = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await ui.goto(`/jobs/${jobs.jobS2.id}`, '[data-past-meeting-record-trigger="true"]');
        const meetingLocal = toIstanbulLocalMinute(Date.now());
        await recordPastMeetingInUi(ui.page, meetingLocal);
        await saveMeetingResultInUi(ui.page, {
          outcome: 'POSITIVE',
          contactId,
          summary: 'S2 geçmiş görüşme olumlu geçti; bağlı satış açılacak.',
        });

        // Create linked sale via RelatedSalesSection link (SALE-002 flow)
        const createSaleLink = ui.page.locator(`.related-sales a[href="/jobs/${jobs.jobS2.id}/new-sale"]`);
        await createSaleLink.waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(ui.page, 's2-visit-before-sale-1440.png', s2Evidence);
        await createSaleLink.click();

        await ui.page.locator('#sale-title').waitFor({ state: 'visible', timeout: 15_000 });
        await ui.page.locator('.sale-contact-select').selectOption(contactId);

        const prodSearch = ui.page.locator('.product-select input[type="search"]');
        await prodSearch.fill(product.sku || product.name);
        await ui.page.locator('.product-select').getByRole('button', { name: 'Ürün ara', exact: true }).click();
        const prodChoice = ui.page.locator(`[data-product-id="${product.id}"]`);
        await prodChoice.waitFor({ state: 'visible', timeout: 15_000 });
        await prodChoice.click();
        await ui.page.locator(`[data-selected-product-id="${product.id}"]`).waitFor({ state: 'visible' });
        await ui.page.locator('#sale-description').fill('Geçmiş görüşme sonrası oluşturulan bağlı satış.');
        await capturePng(ui.page, 's2-sale-create-1440.png', s2Evidence);

        const [createSaleRes] = await Promise.all([
          ui.page.waitForResponse(
            (r) => r.url().includes(`/api/job-cards/${jobs.jobS2.id}/sales`) && r.request().method() === 'POST',
          ),
          ui.page.getByRole('button', { name: 'Satış kaydını oluştur', exact: true }).click(),
        ]);
        assert.equal(createSaleRes.status(), 201, `UI create sale failed: ${createSaleRes.status()}`);
        const createSaleBody = await createSaleRes.json();
        s2SaleId = createSaleBody.jobCardId;
        assert(s2SaleId, 'Expected created sale jobCardId');

        // Wait until redirected to /jobs/:saleId and save an edit to the sale draft
        await ui.page.waitForURL(new RegExp(`/jobs/${s2SaleId}$`), { timeout: 15_000 });
        await ui.page.locator('.sale-correction').waitFor({ state: 'visible', timeout: 15_000 });
        const qtyInput = ui.page.locator('.sale-correction').getByLabel(`${product.name} satış adedi`, { exact: true });
        await qtyInput.fill('2');
        await ui.page.locator('.sale-correction').getByRole('button', { name: `Adedi kaydet: ${product.name}`, exact: true }).click();
        await ui.page.getByText('Satış kaydı güncellendi.', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(ui.page, 's2-sale-draft-1440.png', s2Evidence);

        // Navigate back to source visit and pair-submit visit + sale together
        await ui.page.locator(`.sale-details a[href="/jobs/${jobs.jobS2.id}"]`).click();
        await ui.page.locator('[data-job-detail="true"]').waitFor({ state: 'visible', timeout: 15_000 });

        await ui.page.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        const submitDialog = ui.page.locator('[role="dialog"]');
        await submitDialog.waitFor({ state: 'visible' });
        await submitDialog.locator('[data-sale-pair="submit"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(ui.page, 's2-pair-submit-dialog-1440.png', s2Evidence);
        await submitDialog.locator('textarea').fill('Geçmiş görüşme ve bağlı satış birlikte onaya gönderildi.');
        await submitDialog.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
        await submitDialog.waitFor({ state: 'hidden', timeout: 15_000 });
        await ui.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(ui.page, 's2-pair-submitted-1440.png', s2Evidence);
      } finally {
        await ui.close();
      }
    }

    const dbVisit = await db.query(
      `SELECT id, status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobs.jobS2.id],
    );
    assert.equal(dbVisit[0].status, 'WAITING_APPROVAL');
    assert.equal(dbVisit[0].started_at, null);
    assert(dbVisit[0].retrospective_recorded_at !== null);
    s2DbChecks.push({ purpose: 'Visit WAITING_APPROVAL with started_at=NULL and retrospective_recorded_at set', result: dbVisit[0] });

    const dbSales = await db.query(
      `SELECT id, status, started_at, sale_source_visit_id
         FROM job_cards
        WHERE sale_source_visit_id = $1 AND type = 'SALE'`,
      [jobs.jobS2.id],
    );
    assert.equal(dbSales.length, 1, 'Expected exactly 1 linked sale for S2 visit');
    assert.equal(dbSales[0].id, s2SaleId);
    assert.equal(dbSales[0].status, 'WAITING_APPROVAL');
    assert.equal(dbSales[0].started_at, null);
    s2DbChecks.push({ purpose: 'Exactly 1 active linked sale submitted together to WAITING_APPROVAL', result: dbSales[0] });

    const dbAct = await db.query(
      `SELECT job_card_id, event_type, COUNT(*)::int AS cnt
         FROM job_card_activity_logs
        WHERE job_card_id IN ($1, $2)
          AND event_type IN ('JOB_PAST_MEETING_RECORDED', 'JOB_STARTED', 'JOB_SUBMITTED_FOR_APPROVAL')
        GROUP BY job_card_id, event_type
        ORDER BY job_card_id, event_type`,
      [jobs.jobS2.id, s2SaleId],
    );
    const visitPastCount = dbAct.find((r) => r.job_card_id === jobs.jobS2.id && r.event_type === 'JOB_PAST_MEETING_RECORDED')?.cnt ?? 0;
    const visitStartCount = dbAct.find((r) => r.job_card_id === jobs.jobS2.id && r.event_type === 'JOB_STARTED')?.cnt ?? 0;
    const visitSubmitCount = dbAct.find((r) => r.job_card_id === jobs.jobS2.id && r.event_type === 'JOB_SUBMITTED_FOR_APPROVAL')?.cnt ?? 0;
    const saleSubmitCount = dbAct.find((r) => r.job_card_id === s2SaleId && r.event_type === 'JOB_SUBMITTED_FOR_APPROVAL')?.cnt ?? 0;
    assert.equal(visitPastCount, 1);
    assert.equal(visitStartCount, 0);
    assert.equal(visitSubmitCount, 1);
    assert.equal(saleSubmitCount, 1);
    s2DbChecks.push({ purpose: 'Pair activity logs (1 past-record, 0 started, 1 submit each)', result: dbAct });

    s2Succeeded = true;
    results.push({
      id: 'S2',
      status: 'PASS',
      method: 'Browser UI (1440x900 & 390x844) + PostgreSQL verification',
      sourceSha,
      expected: 'Staff records past meeting, edits result, creates linked sale, saves sale draft, and pair-submits visit+sale together; started_at NULL, retrospective_recorded_at set once, 1 active linked sale.',
      actual: `Recorded visit (${jobs.jobS2.id}), created & saved draft on sale (${s2SaleId}), pair-submitted both to WAITING_APPROVAL with started_at=NULL.`,
      dbChecks: s2DbChecks,
      evidence: s2Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S2',
      status: 'FAIL',
      method: 'Browser UI + DB',
      sourceSha,
      expected: 'S2 linked sale + pair submit succeeds.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s2DbChecks,
      evidence: s2Evidence,
    });
  }

  // =========================================================================
  // S4: Approvals (S2 pair with sale + separate retrospective meeting without sale)
  // =========================================================================
  console.log('[run-b] Running S4...');
  const s4Evidence = [];
  const s4DbChecks = [];
  try {
    assert(s2Succeeded && s2SaleId, 'S4 requires S2 pair to be in WAITING_APPROVAL');

    // Prepare separate retrospective visit without sale (jobS4b)
    await recordAndSubmitPastMeeting(
      staffApi,
      jobs.jobS4b.id,
      contactId,
      'S4 satışsız geçmiş görüşme sonucu.',
    );

    // Manager approves S2 pair in desktop UI (1440x900)
    {
      const uiMgr1440 = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgr1440.goto(`/jobs/${jobs.jobS2.id}`, '[data-job-decision-panel="true"]');
        await approveJobInUi(uiMgr1440.page, 'S2 ziyaret ve bağlı satış çifti onaylandı.', {
          expectPair: true,
          beforeConfirm: async (dialog) => {
            // Earlier runs left delivery jobs on the suggested slot; pick a
            // run-specific future hour so the delivery does not hit
            // CALENDAR_CONFLICT (correct server behaviour, not under test).
            const deliveryAt = new Date(Date.now() + (3 + Math.floor(Math.random() * 20)) * 86_400_000);
            deliveryAt.setUTCHours(6 + Math.floor(Math.random() * 8), 0, 0, 0);
            await dialog.getByLabel('Planlanan teslim zamanı').fill(toIstanbulLocalMinute(deliveryAt.valueOf()));
            await capturePng(uiMgr1440.page, 's4-pair-approve-dialog-1440.png', s4Evidence);
          },
        });
        await capturePng(uiMgr1440.page, 's4-pair-approved-1440.png', s4Evidence);
      } finally {
        await uiMgr1440.close();
      }
    }

    // Manager approves jobS4b (without sale) in mobile UI (390x844)
    {
      const uiMgr390 = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 390, height: 844 });
      try {
        await uiMgr390.goto(`/jobs/${jobs.jobS4b.id}`, '[data-job-decision-panel="true"]');
        await approveJobInUi(uiMgr390.page, 'S4 satışsız geçmiş görüşme onaylandı.');
        await capturePng(uiMgr390.page, 's4-single-approved-390.png', s4Evidence);
      } finally {
        await uiMgr390.close();
      }
    }

    const dbCards = await db.query(
      `SELECT id, type, status, started_at, retrospective_recorded_at
         FROM job_cards
        WHERE id IN ($1, $2, $3)
        ORDER BY type, id`,
      [jobs.jobS2.id, s2SaleId, jobs.jobS4b.id],
    );
    assert.equal(dbCards.length, 3);
    for (const row of dbCards) {
      assert.equal(row.status, 'COMPLETED', `Expected COMPLETED for ${row.id}, got ${row.status}`);
      assert.equal(row.started_at, null, `Expected started_at=NULL for ${row.id}`);
    }
    s4DbChecks.push({ purpose: 'S2 visit, linked sale, and S4b visit all COMPLETED', result: dbCards });

    const dbCrs = await db.query(
      `SELECT job_card_id, state, resolution, resolved_by
         FROM job_card_change_requests
        WHERE job_card_id IN ($1, $2)`,
      [jobs.jobS2.id, jobs.jobS4b.id],
    );
    assert.equal(dbCrs.length, 2);
    for (const cr of dbCrs) {
      assert.equal(cr.state, 'CLOSED');
      assert.equal(cr.resolution, 'SUPERSEDED');
      assert.equal(cr.resolved_by, fixtures.org1.managerId);
    }
    s4DbChecks.push({ purpose: 'Open change requests closed SUPERSEDED on approve', result: dbCrs });

    const dbInc = await db.query(
      `SELECT job_card_id, delay_type, recovered_at, ended_at
         FROM job_card_overdue_incidents
        WHERE job_card_id IN ($1, $2)`,
      [jobs.jobS2.id, jobs.jobS4b.id],
    );
    assert.equal(dbInc.length, 2);
    for (const inc of dbInc) {
      assert.equal(inc.delay_type, 'LATE_START');
      assert(inc.recovered_at !== null, `LATE_START incident must be closed for ${inc.job_card_id}`);
    }
    s4DbChecks.push({ purpose: 'LATE_START incidents closed for both approved retrospective cards', result: dbInc });

    results.push({
      id: 'S4',
      status: 'PASS',
      method: 'Browser UI (1440x900 pair approve & 390x844 single approve) + DB verification',
      sourceSha,
      expected: 'Manager approves S2 pair and S4b single retrospective meeting; all cards COMPLETED, open CRs closed SUPERSEDED, LATE_START incidents closed.',
      actual: `Approved S2 pair (${jobs.jobS2.id} + ${s2SaleId}) and S4b (${jobs.jobS4b.id}); all COMPLETED, CRs SUPERSEDED, LATE_START recovered.`,
      dbChecks: s4DbChecks,
      evidence: s4Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S4',
      status: 'FAIL',
      method: 'Browser UI + DB',
      sourceSha,
      expected: 'S4 pair & non-sale retrospective approvals pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s4DbChecks,
      evidence: s4Evidence,
    });
  }

  // =========================================================================
  // S7 (a-e): Revision, withdraw, concurrency races, stale version, idempotency
  // =========================================================================
  console.log('[run-b] Running S7 (a-e)...');
  const s7Evidence = [];
  const s7DbChecks = [];
  try {
    // (a) Revision: manager requests revision, staff resumes & resubmits
    const prep7a = await recordAndSubmitPastMeeting(
      staffApi,
      jobs.jobS7a.id,
      contactId,
      'S7a ilk görüşme özeti.',
    );
    const initialRetroAt7a = prep7a.recorded.retrospectiveRecordedAt;

    {
      const uiMgrRev = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgrRev.goto(`/jobs/${jobs.jobS7a.id}`, '[data-job-decision-panel="true"]');
        await uiMgrRev.page.getByRole('button', { name: 'Düzeltme için personele geri gönder', exact: true }).click();
        const revDialog = uiMgrRev.page.locator('[role="dialog"]');
        await revDialog.waitFor({ state: 'visible' });
        await revDialog.locator('textarea').fill('Görüşme özeti detaylandırılmalı.');
        await revDialog.getByRole('button', { name: 'Düzeltme için geri gönder', exact: true }).click();
        await revDialog.waitFor({ state: 'hidden', timeout: 15_000 });
        await uiMgrRev.page.locator('[data-job-workflow-panel="revision"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiMgrRev.page, 's7a-revision-requested-1440.png', s7Evidence);
      } finally {
        await uiMgrRev.close();
      }
    }

    {
      const uiStaff7a = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaff7a.goto(`/jobs/${jobs.jobS7a.id}`, '[data-job-decision-panel="true"]');
        await uiStaff7a.page.locator('[data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
        await uiStaff7a.page.getByRole('button', { name: 'Düzeltmeye başla', exact: true }).click();
        await uiStaff7a.page.getByRole('button', { name: 'Yeniden kontrole gönder', exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
        await saveMeetingResultInUi(uiStaff7a.page, {
          outcome: 'POSITIVE',
          contactId,
          summary: 'S7a düzeltme sonrası güncellenmiş görüşme özeti.',
        });
        await submitJobInUi(uiStaff7a.page, 'Düzeltme tamamlandı, yeniden gönderildi.', { resubmit: true });
        await capturePng(uiStaff7a.page, 's7a-resubmitted-1440.png', s7Evidence);
      } finally {
        await uiStaff7a.close();
      }
    }

    const db7a = await db.query(
      `SELECT status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobs.jobS7a.id],
    );
    assert.equal(db7a[0].status, 'WAITING_APPROVAL');
    assert.equal(db7a[0].started_at, null);
    assert.equal(new Date(db7a[0].retrospective_recorded_at).toISOString(), initialRetroAt7a);
    s7DbChecks.push({ purpose: 'S7a revision/resubmit keeps retrospective_recorded_at unchanged and started_at=NULL', result: db7a[0] });

    // (b) Withdraw: staff withdraws submitted retrospective card and resubmits in UI
    const prep7b = await recordAndSubmitPastMeeting(
      staffApi,
      jobs.jobS7b.id,
      contactId,
      'S7b geri çekme testi görüşme özeti.',
    );
    const initialRetroAt7b = prep7b.recorded.retrospectiveRecordedAt;
    {
      const uiStaff7b = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaff7b.goto(`/jobs/${jobs.jobS7b.id}`, '[data-job-decision-panel="true"]');
        await uiStaff7b.page.getByRole('button', { name: 'Kontrolden geri çek ve düzenle', exact: true }).click();
        const wdDialog = uiStaff7b.page.locator('[role="dialog"]');
        await wdDialog.waitFor({ state: 'visible' });
        await wdDialog.getByRole('button', { name: 'Geri çek ve düzenle', exact: true }).click();
        await wdDialog.waitFor({ state: 'hidden', timeout: 15_000 });
        await uiStaff7b.page.locator('[data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible', timeout: 15_000 });
        // Withdraw opens inline SalesMeetingEditForm; close it to reveal Kontrole gönder
        const cancelEditBtn = uiStaff7b.page.getByRole('button', { name: 'Vazgeç', exact: true });
        if (await cancelEditBtn.isVisible().catch(() => false)) {
          await cancelEditBtn.click();
        }
        await capturePng(uiStaff7b.page, 's7b-withdrawn-1440.png', s7Evidence);
        await submitJobInUi(uiStaff7b.page, 'Geri çekme sonrası yeniden kontrole gönderildi.');
        await capturePng(uiStaff7b.page, 's7b-resubmitted-1440.png', s7Evidence);
      } finally {
        await uiStaff7b.close();
      }
    }

    const db7b = await db.query(
      `SELECT status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobs.jobS7b.id],
    );
    assert.equal(db7b[0].status, 'WAITING_APPROVAL');
    assert.equal(db7b[0].started_at, null);
    assert.equal(new Date(db7b[0].retrospective_recorded_at).toISOString(), initialRetroAt7b);
    s7DbChecks.push({ purpose: 'S7b withdraw/resubmit keeps retrospective_recorded_at unchanged and started_at=NULL', result: db7b[0] });

    // (c) Concurrent commands through the real API via Promise.all
    // (c1) RECORD_PAST_MEETING vs START
    const race1Time = new Date(Date.now() - 1_000).toISOString();
    const [r1Record, r1Start] = await Promise.all([
      staffApi.post(`/api/job-cards/${jobs.jobS7c1.id}/record-past-meeting`, {
        clientActionId: randomUUID(),
        expectedVersion: jobs.jobS7c1.version,
        meetingAt: race1Time,
      }),
      staffApi.post(`/api/job-cards/${jobs.jobS7c1.id}/start`, {
        clientActionId: randomUUID(),
        expectedVersion: jobs.jobS7c1.version,
      }),
    ]);
    const r1Statuses = [r1Record.status, r1Start.status].sort((a, b) => a - b);
    assert.equal(r1Statuses[0], 200, `Expected one 200 in race 1, got ${r1Record.status}/${r1Start.status}`);
    assert.equal(r1Statuses[1], 409, `Expected one 409 in race 1, got ${r1Record.status}/${r1Start.status}`);
    const db7c1 = await db.query(
      `SELECT status, started_at, retrospective_recorded_at FROM job_cards WHERE id = $1`,
      [jobs.jobS7c1.id],
    );
    assert.equal(db7c1[0].status, 'IN_PROGRESS');
    if (r1Record.status === 200) {
      assert.equal(db7c1[0].started_at, null);
      assert(db7c1[0].retrospective_recorded_at !== null);
    } else {
      assert(db7c1[0].started_at !== null);
      assert.equal(db7c1[0].retrospective_recorded_at, null);
    }
    s7DbChecks.push({ purpose: 'S7c1 RECORD_PAST_MEETING vs START single winner', result: { statuses: { record: r1Record.status, start: r1Start.status }, db: db7c1[0] } });

    // (c2) RECORD_PAST_MEETING vs manager MEETING_HELD resolve
    const race2Time = new Date(Date.now() - 1_000).toISOString();
    const [r2Record, r2Held] = await Promise.all([
      staffApi.post(`/api/job-cards/${jobs.jobS7c2.id}/record-past-meeting`, {
        clientActionId: randomUUID(),
        expectedVersion: jobs.jobS7c2.version,
        meetingAt: race2Time,
      }),
      managerApi.post(`/api/job-cards/${jobs.jobS7c2.id}/change-requests/${jobs.jobS7c2.changeRequestId}/resolve`, {
        clientActionId: randomUUID(),
        resolution: 'MEETING_HELD',
        reportedMeetingAt: race2Time,
        note: 'Yarış testi MEETING_HELD.',
      }),
    ]);
    assert.equal(r2Record.status, 200, `Expected RECORD_PAST_MEETING 200 in race 2, got ${r2Record.status}: ${r2Record.text}`);
    const db7c2 = await db.query(
      `SELECT j.status, j.started_at, j.retrospective_recorded_at, cr.state AS cr_state, cr.resolution AS cr_resolution
         FROM job_cards j
         JOIN job_card_change_requests cr ON cr.job_card_id = j.id
        WHERE j.id = $1`,
      [jobs.jobS7c2.id],
    );
    assert.equal(db7c2[0].status, 'IN_PROGRESS');
    assert.equal(db7c2[0].started_at, null);
    assert(db7c2[0].retrospective_recorded_at !== null);
    if (r2Held.status === 200) {
      // MEETING_HELD committed first, then RECORD_PAST_MEETING remained eligible & succeeded
      assert.equal(db7c2[0].cr_state, 'CLOSED');
      assert.equal(db7c2[0].cr_resolution, 'MEETING_HELD');
    } else {
      // RECORD_PAST_MEETING committed first, so MEETING_HELD rejected on IN_PROGRESS
      assert([400, 409].includes(r2Held.status), `Unexpected MEETING_HELD failure status ${r2Held.status}`);
      assert.equal(db7c2[0].cr_state, 'OPEN');
    }
    s7DbChecks.push({ purpose: 'S7c2 RECORD_PAST_MEETING vs MEETING_HELD consistent outcome', result: { statuses: { record: r2Record.status, held: r2Held.status }, db: db7c2[0] } });

    // (c3) RECORD_PAST_MEETING vs manager reschedule
    const existingStaffJobsRes = await managerApi.get(`/api/job-cards?assignedTo=${staffId}&limit=100`);
    const existingStaffJobs = Array.isArray(existingStaffJobsRes.data?.items) ? existingStaffJobsRes.data.items : [];
    let futureStartMs = Date.now() + 48 * 60 * 60_000;
    for (let step = 0; step < 30; step += 1) {
      const candidateEndMs = futureStartMs + 60 * 60_000;
      const overlaps = existingStaffJobs.some((item) => {
        if (!item.scheduledAt || ['COMPLETED', 'CANCELLED', 'INVALIDATED'].includes(item.status)) return false;
        const s = Date.parse(item.scheduledAt);
        const e = item.scheduledEndsAt ? Date.parse(item.scheduledEndsAt) : s + 60 * 60_000;
        return s < candidateEndMs && e > futureStartMs;
      });
      if (!overlaps) break;
      futureStartMs += 90 * 60_000;
    }
    const futureRescheduleAt = new Date(futureStartMs).toISOString();
    const [r3Record, r3Resched] = await Promise.all([
      staffApi.post(`/api/job-cards/${jobs.jobS7c3.id}/record-past-meeting`, {
        clientActionId: randomUUID(),
        expectedVersion: jobs.jobS7c3.version,
        meetingAt: new Date(Date.now() - 1_000).toISOString(),
      }),
      rescheduleJobByManager(managerApi, jobs.jobS7c3.id, {
        expectedVersion: jobs.jobS7c3.version,
        scheduledAt: futureRescheduleAt,
        changeRequestId: jobs.jobS7c3.changeRequestId,
      }),
    ]);
    const r3Statuses = [r3Record.status, r3Resched.status].sort((a, b) => a - b);
    assert.equal(r3Statuses[0], 200, `Expected one 200 in race 3, got record=${r3Record.status}, resched=${r3Resched.status} (${r3Resched.text})`);
    assert.equal(r3Statuses[1], 409, `Expected one 409 in race 3, got record=${r3Record.status}, resched=${r3Resched.status}`);
    const db7c3 = await db.query(
      `SELECT j.status, j.started_at, j.retrospective_recorded_at, j.scheduled_at, cr.state AS cr_state, cr.resolution AS cr_resolution
         FROM job_cards j
         JOIN job_card_change_requests cr ON cr.job_card_id = j.id
        WHERE j.id = $1`,
      [jobs.jobS7c3.id],
    );
    if (r3Record.status === 200) {
      assert.equal(db7c3[0].status, 'IN_PROGRESS');
      assert(db7c3[0].retrospective_recorded_at !== null);
      assert.equal(db7c3[0].cr_state, 'OPEN');
    } else {
      assert.equal(db7c3[0].status, 'NEW');
      assert.equal(db7c3[0].retrospective_recorded_at, null);
      assert.equal(db7c3[0].cr_state, 'CLOSED');
      assert.equal(db7c3[0].cr_resolution, 'RESCHEDULED');
    }
    s7DbChecks.push({ purpose: 'S7c3 RECORD_PAST_MEETING vs manager reschedule single winner', result: { statuses: { record: r3Record.status, reschedule: r3Resched.status }, db: db7c3[0] } });

    // (d) Stale expectedVersion rejected with 409
    assert(jobs.jobS7d.version >= 2, 'Expected accepted jobS7d version >= 2');
    const staleRes = await staffApi.post(`/api/job-cards/${jobs.jobS7d.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobs.jobS7d.version - 1,
      meetingAt: new Date(Date.now() - 1_000).toISOString(),
    });
    assert.equal(staleRes.status, 409, `Expected 409 for stale expectedVersion, got ${staleRes.status}`);
    assert.equal(staleRes.data.code, 'VERSION_CONFLICT');

    // (e) Replay of same clientActionId+payload returns original result & writes once; different payload conflicts
    const replayCid = randomUUID();
    const meetingAt1 = new Date(Date.now() - 2_000).toISOString();
    const meetingAt2 = new Date(Date.now() - 1_000).toISOString();
    const firstRec = await staffApi.post(`/api/job-cards/${jobs.jobS7d.id}/record-past-meeting`, {
      clientActionId: replayCid,
      expectedVersion: jobs.jobS7d.version,
      meetingAt: meetingAt1,
    });
    assert.equal(firstRec.status, 200, `First record-past-meeting failed: ${firstRec.status} ${firstRec.text}`);

    const replayRec = await staffApi.post(`/api/job-cards/${jobs.jobS7d.id}/record-past-meeting`, {
      clientActionId: replayCid,
      expectedVersion: jobs.jobS7d.version,
      meetingAt: meetingAt1,
    });
    assert.equal(replayRec.status, 200, `Replay failed: ${replayRec.status} ${replayRec.text}`);
    assert.equal(replayRec.data.version, firstRec.data.version);
    assert.equal(replayRec.data.retrospectiveRecordedAt, firstRec.data.retrospectiveRecordedAt);

    const conflictRec = await staffApi.post(`/api/job-cards/${jobs.jobS7d.id}/record-past-meeting`, {
      clientActionId: replayCid,
      expectedVersion: jobs.jobS7d.version,
      meetingAt: meetingAt2,
    });
    assert.equal(conflictRec.status, 409, `Expected 409 on different payload with same clientActionId, got ${conflictRec.status}`);

    const db7dAct = await db.query(
      `SELECT COUNT(*)::int AS cnt
         FROM job_card_activity_logs
        WHERE job_card_id = $1 AND event_type = 'JOB_PAST_MEETING_RECORDED'`,
      [jobs.jobS7d.id],
    );
    assert.equal(db7dAct[0].cnt, 1, 'Replay must not write a second JOB_PAST_MEETING_RECORDED activity');
    s7DbChecks.push({ purpose: 'S7d stale version 409 & S7e idempotent replay (1 activity) / mismatch 409', result: { staleCode: staleRes.data.code, conflictStatus: conflictRec.status, activityCount: db7dAct[0].cnt } });

    results.push({
      id: 'S7',
      status: 'PASS',
      method: 'Browser UI (revision & withdraw) + concurrent API Promise.all + DB verification',
      sourceSha,
      expected: 'Revision & withdraw preserve retrospective_recorded_at and started_at=NULL; concurrent races produce one consistent outcome; stale expectedVersion=409; idempotent replay returns original receipt and different payload conflicts (409).',
      actual: 'All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409.',
      dbChecks: s7DbChecks,
      evidence: s7Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S7',
      status: 'FAIL',
      method: 'Browser UI + API + DB',
      sourceSha,
      expected: 'S7 (a)-(e) safety invariants pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s7DbChecks,
      evidence: s7Evidence,
    });
  }

  // S7f: Rollback cannot be forced through the real API without fault injection
  results.push({
    id: 'S7f',
    status: 'NOT_RUN',
    method: 'PostgreSQL integration suite reference (fault-injection rollback unavailable via real HTTP API)',
    sourceSha,
    expected: 'Transactional rollback leaves zero partial state if a step inside RECORD_PAST_MEETING or pair lifecycle fails.',
    actual: 'NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts.',
    dbChecks: [],
    evidence: [],
  });

  // =========================================================================
  // S8: Normal flow unchanged + reports pages load cleanly
  // =========================================================================
  console.log('[run-b] Running S8...');
  const s8Evidence = [];
  const s8DbChecks = [];
  try {
    // Staff: START -> result -> submit (PM button absent)
    {
      const uiStaff8 = await openUiSession(browser, accounts.STAFF2_EMAIL, accounts.STAFF2_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaff8.goto(`/jobs/${jobs.jobS8.id}`, '[data-job-decision-panel="true"]');
        assert.equal(
          await uiStaff8.page.locator('[data-past-meeting-record-trigger="true"]').count(),
          0,
          'PM record button must NOT appear on normal live SALES_MEETING',
        );
        await uiStaff8.page.getByRole('button', { name: 'İşi başlat', exact: true }).click();
        await uiStaff8.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiStaff8.page, 's8-normal-started-1440.png', s8Evidence);

        await saveMeetingResultInUi(uiStaff8.page, {
          outcome: 'POSITIVE',
          contactId,
          summary: 'S8 normal canlı satış görüşmesi tamamlandı.',
        });
        await submitJobInUi(uiStaff8.page, 'Normal görüşme tamamlandı, onaya gönderildi.');
      } finally {
        await uiStaff8.close();
      }
    }

    // Manager: approve normal live meeting + verify reports overview & staff report pages
    {
      const uiMgr8 = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiMgr8.goto(`/jobs/${jobs.jobS8.id}`, '[data-job-decision-panel="true"]');
        await approveJobInUi(uiMgr8.page, 'Normal canlı görüşme onaylandı.');
        await capturePng(uiMgr8.page, 's8-normal-approved-1440.png', s8Evidence);

        // Reports overview (/reports)
        await uiMgr8.goto('/reports', '.reports-overview');
        await uiMgr8.page.locator('.reports-overview .report-section').first().waitFor({ state: 'visible', timeout: 15_000 });
        assert.equal(await uiMgr8.page.getByText('yüklenemedi', { exact: false }).count(), 0, 'Reports overview shows a load error');
        assert.equal(await uiMgr8.page.getByText('Rapor özeti yüklenemedi', { exact: false }).count(), 0);
        await capturePng(uiMgr8.page, 's8-reports-overview-1440.png', s8Evidence);

        // Staff performance overview (/reports/staff)
        await uiMgr8.goto('/reports/staff', '.staff-performance-results');
        assert.equal(await uiMgr8.page.getByText('Personel operasyon analizi yüklenemedi', { exact: false }).count(), 0);
        await capturePng(uiMgr8.page, 's8-reports-staff-1440.png', s8Evidence);

        // Specific staff report (/staff/:staffId/reports)
        await uiMgr8.goto(`/staff/${staffId}/reports`, '.staff-report-identity');
        assert.equal(await uiMgr8.page.getByText('Personel operasyon raporu yüklenemedi', { exact: false }).count(), 0);
        await capturePng(uiMgr8.page, 's8-staff-report-1440.png', s8Evidence);

        assert.equal(uiMgr8.pageErrors.length, 0, `Manager pageErrors: ${uiMgr8.pageErrors.join('; ')}`);
        assert.equal(uiMgr8.consoleErrors.length, 0, `Manager consoleErrors: ${uiMgr8.consoleErrors.join('; ')}`);
      } finally {
        await uiMgr8.close();
      }
    }

    // Staff own report/profile view (/staff)
    {
      const uiStaffRep = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaffRep.goto('/staff', 'main');
        await uiStaffRep.page.locator('.staff-report-screen, .staff-profiles-screen, main').first().waitFor({ state: 'visible', timeout: 15_000 });
        assert.equal(uiStaffRep.pageErrors.length, 0, `Staff report pageErrors: ${uiStaffRep.pageErrors.join('; ')}`);
        assert.equal(uiStaffRep.consoleErrors.length, 0, `Staff report consoleErrors: ${uiStaffRep.consoleErrors.join('; ')}`);
        await capturePng(uiStaffRep.page, 's8-staff-own-report-1440.png', s8Evidence);
      } finally {
        await uiStaffRep.close();
      }
    }

    const db8 = await db.query(
      `SELECT status, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobs.jobS8.id],
    );
    assert.equal(db8[0].status, 'COMPLETED');
    assert(db8[0].started_at !== null, 'Normal flow must set started_at');
    assert.equal(db8[0].retrospective_recorded_at, null, 'Normal flow must keep retrospective_recorded_at NULL');
    s8DbChecks.push({ purpose: 'Normal live meeting COMPLETED with started_at set and retrospective_recorded_at NULL', result: db8[0] });

    results.push({
      id: 'S8',
      status: 'PASS',
      method: 'Browser UI (1440x900) + DB verification',
      sourceSha,
      expected: 'Normal SALES_MEETING goes START -> result -> submit -> approve with PM button absent; started_at set, retrospective_recorded_at NULL; /reports, /reports/staff, /staff/:id/reports, /staff load with zero errors.',
      actual: `Normal meeting (${jobs.jobS8.id}) completed via START; PM button count=0; reports overview and staff report pages loaded with zero page/console errors.`,
      dbChecks: s8DbChecks,
      evidence: s8Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S8',
      status: 'FAIL',
      method: 'Browser UI + DB',
      sourceSha,
      expected: 'S8 normal flow & report pages pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s8DbChecks,
      evidence: s8Evidence,
    });
  }

  // =========================================================================
  // S11: Actual-time rule (API bounds, readiness, UI min=ceil(acceptedAt) & max=now)
  // =========================================================================
  console.log('[run-b] Running S11...');
  const s11Evidence = [];
  const s11DbChecks = [];
  try {
    const acceptedMs = Date.parse(jobs.jobS11.acceptedAt);
    const expectedMinLocal = toIstanbulLocalMinuteCeil(jobs.jobS11.acceptedAt);

    // UI min/max enforcement on desktop (1440x900) and mobile proxy (390x844)
    {
      const ui11 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await ui11.goto(`/jobs/${jobs.jobS11.id}`, '[data-past-meeting-record-trigger="true"]');
        const openBeforeLocal = toIstanbulLocalMinute(Date.now());
        await ui11.page.locator('[data-past-meeting-record-trigger="true"]').click();
        const drawer = ui11.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        const input = drawer.locator('input#past-meeting-at');
        const minAttr = await input.getAttribute('min');
        const maxAttr = await input.getAttribute('max');
        const openAfterLocal = toIstanbulLocalMinute(Date.now());
        assert.equal(minAttr, expectedMinLocal, `Expected min=${expectedMinLocal}, got ${minAttr}`);
        assert(
          maxAttr === openBeforeLocal || maxAttr === openAfterLocal,
          `Expected max in [${openBeforeLocal}, ${openAfterLocal}], got ${maxAttr}`,
        );
        await capturePng(ui11.page, 's11-time-bounds-1440.png', s11Evidence);
        await drawer.getByRole('button', { name: 'Vazgeç', exact: true }).click();
      } finally {
        await ui11.close();
      }
    }

    {
      const ui11m = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 390, height: 844 });
      try {
        await ui11m.goto(`/jobs/${jobs.jobS11.id}`, '[data-past-meeting-record-trigger="true"]');
        const openBeforeLocal = toIstanbulLocalMinute(Date.now());
        await ui11m.page.locator('[data-past-meeting-record-trigger="true"]').click();
        const drawer = ui11m.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        const proxy = drawer.locator('input.wheel-field-proxy');
        const minAttr = await proxy.getAttribute('min');
        const maxAttr = await proxy.getAttribute('max');
        const openAfterLocal = toIstanbulLocalMinute(Date.now());
        assert.equal(minAttr, expectedMinLocal, `Expected mobile proxy min=${expectedMinLocal}, got ${minAttr}`);
        assert(
          maxAttr === openBeforeLocal || maxAttr === openAfterLocal,
          `Expected mobile proxy max in [${openBeforeLocal}, ${openAfterLocal}], got ${maxAttr}`,
        );
      } finally {
        await ui11m.close();
      }
    }

    // API pre-record out-of-range checks
    const beforeAccIso = new Date(acceptedMs - 5_000).toISOString();
    const afterNowIso = new Date(Date.now() + 5 * 60_000).toISOString();
    const recEarly = await staffApi.post(`/api/job-cards/${jobs.jobS11.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobs.jobS11.version,
      meetingAt: beforeAccIso,
    });
    assert.equal(recEarly.status, 400);
    assert.equal(recEarly.data.code, 'VALIDATION_ERROR');

    const recLate = await staffApi.post(`/api/job-cards/${jobs.jobS11.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobs.jobS11.version,
      meetingAt: afterNowIso,
    });
    assert.equal(recLate.status, 400);
    assert.equal(recLate.data.code, 'VALIDATION_ERROR');

    // Valid record
    const validMeetingAt = new Date(Math.max(acceptedMs + 1_000, Date.now() - 2_000)).toISOString();
    const recOk = await staffApi.post(`/api/job-cards/${jobs.jobS11.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobs.jobS11.version,
      meetingAt: validMeetingAt,
    });
    assert.equal(recOk.status, 200, `S11 record failed: ${recOk.status} ${recOk.text}`);

    // On recorded retrospective card, PATCH /api/job-cards/:id/meeting-details with out-of-range meetingAt rejected
    const patchBeforeAcc = await staffApi.patch(`/api/job-cards/${jobs.jobS11.id}/meeting-details`, {
      clientActionId: randomUUID(),
      expectedVersion: recOk.data.version,
      meetingAt: new Date(acceptedMs - 5_000).toISOString(),
    });
    assert.equal(patchBeforeAcc.status, 400, `Expected 400 for meetingAt < acceptedAt, got ${patchBeforeAcc.status}`);
    assert.equal(patchBeforeAcc.data.code, 'VALIDATION_ERROR');

    const patchAfterNow = await staffApi.patch(`/api/job-cards/${jobs.jobS11.id}/meeting-details`, {
      clientActionId: randomUUID(),
      expectedVersion: recOk.data.version,
      meetingAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    assert.equal(patchAfterNow.status, 400, `Expected 400 for meetingAt > now, got ${patchAfterNow.status}`);
    assert.equal(patchAfterNow.data.code, 'VALIDATION_ERROR');

    // Not-held null meetingAt exception denied on retrospective card
    const patchNull = await staffApi.patch(`/api/job-cards/${jobs.jobS11.id}/meeting-details`, {
      clientActionId: randomUUID(),
      expectedVersion: recOk.data.version,
      meetingAt: null,
      outcome: 'FOLLOW_UP_REQUIRED',
      unsuccessfulReason: 'CONTACT_BUSY',
    });
    assert.equal(patchNull.status, 400);
    assert.equal(patchNull.data.code, 'VALIDATION_ERROR');

    // Readiness check on recorded card (persisted out-of-range meeting_at cannot be forced through HTTP API)
    const s11Detail = await staffApi.get(`/api/job-cards/${jobs.jobS11.id}`);
    assert.equal(s11Detail.status, 200);
    const timeReq = s11Detail.data.workflowContext.submissionReadiness.items.find((it) => it.code === 'MEETING_TIME_VALID');
    assert.equal(timeReq?.state, 'met');
    const prematureSubmit = await staffApi.post(`/api/job-cards/${jobs.jobS11.id}/submit-for-approval`, {
      clientActionId: randomUUID(),
      expectedVersion: s11Detail.data.version,
      note: 'Eksik sonuç testi.',
    });
    assert.equal(prematureSubmit.status, 400);
    assert.equal(prematureSubmit.data.code, 'MEETING_NOT_READY');

    const db11 = await db.query(
      `SELECT meeting_at, outcome FROM job_card_meeting_details WHERE job_card_id = $1`,
      [jobs.jobS11.id],
    );
    s11DbChecks.push({ purpose: 'S11 persisted meeting_at stays within [acceptedAt, now]', result: db11[0] });

    results.push({
      id: 'S11',
      status: 'PASS',
      method: 'Browser UI (1440 & 390 min/max attrs) + API bounds + DB verification',
      sourceSha,
      expected: 'UI enforces min=ceil(acceptedAt) and max=now; POST /record-past-meeting and PATCH /meeting-details reject < acceptedAt, > now, and null; submit readiness rejects invalid/incomplete state.',
      actual: `UI min=${expectedMinLocal}, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6).`,
      dbChecks: s11DbChecks,
      evidence: s11Evidence,
    });
  } catch (err) {
    results.push({
      id: 'S11',
      status: 'FAIL',
      method: 'Browser UI + API + DB',
      sourceSha,
      expected: 'S11 actual-time rule checks pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: s11DbChecks,
      evidence: s11Evidence,
    });
  }

  // =========================================================================
  // ACCESS: Direct POST 403/404 + canonical access loss + Org2 isolation
  // =========================================================================
  console.log('[run-b] Running ACCESS...');
  const accessEvidence = [];
  const accessDbChecks = [];
  try {
    // Org2 staff direct POST on Org1 job -> 403/404
    const org2Post = await org2StaffApi.post(`/api/job-cards/${jobs.jobAccess.id}/record-past-meeting`, {
      clientActionId: randomUUID(),
      expectedVersion: jobs.jobAccess.version,
      meetingAt: new Date(Date.now() - 1_000).toISOString(),
    });
    assert([403, 404].includes(org2Post.status), `Expected 403/404 for Org2 staff POST, got ${org2Post.status}`);

    // Staff opens record drawer on eligible jobAccess (SSE disabled on this page so
    // background SSE doesn't close the drawer before the direct POST click is exercised).
    const uiAccess = await openUiSession(
      browser,
      accounts.STAFF_EMAIL,
      accounts.STAFF_PASSWORD,
      { width: 1440, height: 900 },
      { disableRealtimeSse: true },
    );
    let postCount = 0;
    let postStatus = null;
    let postCode = null;
    let canonicalGetCount = 0;
    let canonicalGetStatus = null;
    let uiOutcome = '';
    try {
      await uiAccess.goto(`/jobs/${jobs.jobAccess.id}`, '[data-past-meeting-record-trigger="true"]');
      await uiAccess.page.locator('[data-past-meeting-record-trigger="true"]').click();
      const drawer = uiAccess.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
      await drawer.waitFor({ state: 'visible' });
      await drawer.locator('#past-meeting-at').fill(toIstanbulLocalMinute(Date.now()));

      // Manager reassigns jobAccess to staff2 via API
      await reassignJobToStaff(managerApi, jobs.jobAccess.id, jobs.jobAccess.version, staff2Id);

      // Track requests after reassignment
      const postPath = `/api/job-cards/${jobs.jobAccess.id}/record-past-meeting`;
      const getPath = `/api/job-cards/${jobs.jobAccess.id}`;
      uiAccess.page.on('request', (req) => {
        const urlPath = new URL(req.url()).pathname;
        if (req.method() === 'POST' && urlPath === postPath) postCount += 1;
        if (req.method() === 'GET' && urlPath === getPath) canonicalGetCount += 1;
      });
      uiAccess.page.on('response', async (res) => {
        const urlPath = new URL(res.url()).pathname;
        if (res.request().method() === 'POST' && urlPath === postPath) {
          postStatus = res.status();
          postCode = await res.json().then((b) => b?.code ?? null).catch(() => null);
        }
        if (res.request().method() === 'GET' && urlPath === getPath) canonicalGetStatus = res.status();
      });

      await drawer.locator('button[type="submit"]').click();

      // Wait for terminal access-lost state ("İş yüklenemedi") OR refreshed read-only view
      await uiAccess.page.waitForFunction(
        () => {
          const text = document.body.innerText || '';
          return text.includes('İş yüklenemedi') || text.includes('Bu işlem için yetkiniz artık bulunmuyor');
        },
        { timeout: 15_000 },
      );
      await uiAccess.page.waitForTimeout(300);

      // The reassignment bumped the version, so the stale UI click is refused
      // with 409 VERSION_CONFLICT before the actor guard runs; a version-matched
      // non-assignee POST gets 403 FORBIDDEN (checked in run-b-followup.mjs).
      // Either way the UI runs the canonical GET, which decides access.
      // Only the contract's refusals count: 409 VERSION_CONFLICT (the
      // reassignment moved the version), 403 FORBIDDEN (non-assignee) or 404.
      const refusal = `${postStatus}/${postCode}`;
      assert(
        ['409/VERSION_CONFLICT', '403/FORBIDDEN', '404/NOT_FOUND'].includes(refusal),
        `Expected a contract refusal, got ${refusal}`,
      );
      assert.equal(postCount, 1, `POST must not be resent (count=${postCount})`);
      assert(canonicalGetCount >= 1, `Expected canonical GET after refused POST, got ${canonicalGetCount}`);

      const hasTerminal = (await uiAccess.page.getByText('İş yüklenemedi', { exact: false }).count()) > 0;
      if (hasTerminal) {
        assert([403, 404].includes(canonicalGetStatus), `Expected canonical GET 403/404 for terminal state, got ${canonicalGetStatus}`);
        uiOutcome = `Terminal access-lost UI "İş yüklenemedi" shown (canonical GET=${canonicalGetStatus})`;
      } else {
        assert.equal(canonicalGetStatus, 200);
        uiOutcome = 'Refreshed read-only job with permission message shown (canonical GET=200)';
      }
      await capturePng(uiAccess.page, 'access-loss-1440.png', accessEvidence);
    } finally {
      await uiAccess.close();
    }

    const dbAccess = await db.query(
      `SELECT id, assigned_to, status, retrospective_recorded_at FROM job_cards WHERE id = $1`,
      [jobs.jobAccess.id],
    );
    assert.equal(dbAccess[0].assigned_to, staff2Id);
    assert.equal(dbAccess[0].retrospective_recorded_at, null);
    accessDbChecks.push({ purpose: 'Reassigned jobAccess remained unrecorded', result: dbAccess[0] });

    results.push({
      id: 'ACCESS',
      status: 'PASS',
      method: 'Browser UI request/response interception (no REST mocks) + Org2 API + DB',
      sourceSha,
      expected: 'Reassigned staff POST is refused (stale UI version: 409 VERSION_CONFLICT; version-matched non-assignee: 403 FORBIDDEN, checked in run-b-followup; unreadable record: 404), followed by canonical GET, POST not resent (count=1), terminal access-lost or refreshed read-only UI shown; Org2 POST rejected 403/404.',
      actual: `POST=${postStatus}/${postCode} (count=${postCount}), canonical GET=${canonicalGetStatus} (count=${canonicalGetCount}), ${uiOutcome}; Org2 POST=${org2Post.status}.`,
      dbChecks: accessDbChecks,
      evidence: accessEvidence,
    });
  } catch (err) {
    results.push({
      id: 'ACCESS',
      status: 'FAIL',
      method: 'Browser UI + API + DB',
      sourceSha,
      expected: 'ACCESS direct POST 403/404 and canonical access loss pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: accessDbChecks,
      evidence: accessEvidence,
    });
  }

  // =========================================================================
  // LOCATION: Controlled SUBMIT location capability profile on 127.0.0.1:3001
  // =========================================================================
  console.log('[run-b] Running LOCATION...');
  const locationDbChecks = [];
  try {
    const geoPid = await startGeoFastify();
    try {
      const geoStaff = new GeoApiClient(GEO_BASE_URL);
      await geoStaff.login(accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD);

      const recGeo = await geoStaff.post(
        `/api/job-cards/${jobs.jobLocation.id}/record-past-meeting?includeSubmitLocationCapability=true`,
        {
          clientActionId: randomUUID(),
          expectedVersion: jobs.jobLocation.version,
          meetingAt: new Date(Date.now() - 1_000).toISOString(),
        },
      );
      assert.equal(recGeo.status, 200, `Geo 3001 record-past-meeting failed: ${recGeo.status} ${recGeo.text}`);
      assert.equal(recGeo.data.workflowContext?.submitLocationCaptureEnabled, true, 'Expected submitLocationCaptureEnabled=true in record receipt');
      assert(recGeo.data.retrospectiveRecordedAt !== null);
      assert.equal(recGeo.data.workflowContext.lifecycle.startedAt, null);

      const detailGeo = await geoStaff.get(
        `/api/job-cards/${jobs.jobLocation.id}?includeSubmitLocationCapability=true`,
      );
      assert.equal(detailGeo.status, 200);
      assert.equal(detailGeo.data.workflowContext?.submitLocationCaptureEnabled, true, 'Expected submitLocationCaptureEnabled=true in detail');
    } finally {
      await stopGeoFastify();
    }

    const dbLoc = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM job_action_locations WHERE job_card_id = $1`,
      [jobs.jobLocation.id],
    );
    assert.equal(dbLoc[0].cnt, 0, 'No job_action_locations row may be written for RECORD_PAST_MEETING');
    locationDbChecks.push({ purpose: 'Zero job_action_locations rows for RECORD_PAST_MEETING under geolocation profile', result: dbLoc[0] });

    results.push({
      id: 'LOCATION',
      status: 'PASS',
      method: 'Secondary Fastify on 127.0.0.1:3001 (ACTION_SCOPED_GEOLOCATION_ENABLED=true) + DB check',
      sourceSha,
      expected: 'record-past-meeting?includeSubmitLocationCapability=true returns submitLocationCaptureEnabled=true, sends no location, writes 0 job_action_locations rows, and stops 3001 cleanly.',
      actual: `Secondary Fastify (pid=${geoPid}) on ${GEO_BASE_URL} returned submitLocationCaptureEnabled=true on record & detail; 0 job_action_locations rows written; 3001 stopped.`,
      dbChecks: locationDbChecks,
      evidence: [],
    });
  } catch (err) {
    results.push({
      id: 'LOCATION',
      status: 'FAIL',
      method: 'Secondary Fastify on 3001 + DB',
      sourceSha,
      expected: 'LOCATION capability profile check passes and stops 3001.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: locationDbChecks,
      evidence: [],
    });
  }

  // =========================================================================
  // P14_UI010: P-14 lifecycle indicator + UI-010 deferred realtime refresh in drawer
  // =========================================================================
  console.log('[run-b] Running P14_UI010...');
  const p14Evidence = [];
  const p14DbChecks = [];
  try {
    const typedLocal = toIstanbulLocalMinute(Date.now());
    const updatedDescription = 'UI-010 yönetici canlı güncelleme notu (Run B)';

    // UI-010: staff opens drawer & types time; manager updates description via API;
    // drawer retains typed time + shows deferred notice; closing drawer applies refresh.
    {
      const uiStaffP14 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 1440, height: 900 });
      try {
        await uiStaffP14.goto(`/jobs/${jobs.jobP14.id}`, '[data-past-meeting-record-trigger="true"]');
        // Give SSE a brief moment to connect
        await uiStaffP14.page.waitForTimeout(300);

        await uiStaffP14.page.locator('[data-past-meeting-record-trigger="true"]').click();
        const drawer = uiStaffP14.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
        await drawer.waitFor({ state: 'visible' });
        const timeInput = drawer.locator('#past-meeting-at');
        await timeInput.fill(typedLocal);

        const patchRes = await managerApi.patch(`/api/job-cards/${jobs.jobP14.id}`, {
          expectedVersion: jobs.jobP14.version,
          description: updatedDescription,
        });
        assert.equal(patchRes.status, 200, `Manager PATCH for UI-010 failed: ${patchRes.status} ${patchRes.text}`);

        const deferredNotice = drawer.locator('[data-past-meeting-realtime-stale="deferred"]');
        await deferredNotice.waitFor({ state: 'visible', timeout: 15_000 });
        assert.equal(await timeInput.inputValue(), typedLocal, 'Typed meeting time must be preserved while deferred notice shows');
        await capturePng(uiStaffP14.page, 'p14-ui010-drawer-deferred-1440.png', p14Evidence);

        // Closing drawer applies the deferred refresh
        await drawer.getByRole('button', { name: 'Vazgeç', exact: true }).click();
        await drawer.waitFor({ state: 'hidden', timeout: 15_000 });
        await uiStaffP14.page.locator('[data-job-detail-realtime-refreshed="true"]').waitFor({ state: 'visible', timeout: 15_000 });
        await uiStaffP14.page.getByText(updatedDescription, { exact: false }).waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiStaffP14.page, 'p14-ui010-after-close-refresh-1440.png', p14Evidence);

        // Now record past meeting on jobP14 in UI and screenshot P-14 lifecycle indicator for staff
        await recordPastMeetingInUi(uiStaffP14.page, toIstanbulLocalMinute(Date.now()));
        await uiStaffP14.page.locator('[data-job-detail-section="lifecycle"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiStaffP14.page, 'p14-lifecycle-staff-1440.png', p14Evidence);
      } finally {
        await uiStaffP14.close();
      }
    }

    // Mobile 390x844 lifecycle indicator for staff
    {
      const uiStaff390 = await openUiSession(browser, accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, { width: 390, height: 844 });
      try {
        await uiStaff390.goto(`/jobs/${jobs.jobP14.id}`, '[data-job-detail-section="lifecycle"]');
        await uiStaff390.page.locator('[data-workflow-compact="true"]').waitFor({ state: 'visible', timeout: 15_000 });
        await capturePng(uiStaff390.page, 'p14-lifecycle-staff-390.png', p14Evidence);
      } finally {
        await uiStaff390.close();
      }
    }

    // Manager views P-14 lifecycle indicator at 1440x900 & 390x844
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const uiMgr = await openUiSession(browser, accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, vp);
      try {
        await uiMgr.goto(`/jobs/${jobs.jobP14.id}`, '[data-job-detail-section="lifecycle"]');
        await capturePng(uiMgr.page, `p14-lifecycle-manager-${vp.width}.png`, p14Evidence);
      } finally {
        await uiMgr.close();
      }
    }

    const dbP14 = await db.query(
      `SELECT status, description, started_at, retrospective_recorded_at
         FROM job_cards WHERE id = $1`,
      [jobs.jobP14.id],
    );
    assert.equal(dbP14[0].status, 'IN_PROGRESS');
    assert.equal(dbP14[0].description, updatedDescription);
    assert.equal(dbP14[0].started_at, null);
    assert(dbP14[0].retrospective_recorded_at !== null);
    p14DbChecks.push({ purpose: 'P14_UI010 updated description applied and retrospective card IN_PROGRESS', result: dbP14[0] });

    results.push({
      id: 'P14_UI010',
      status: 'PASS',
      method: 'Browser UI (1440x900 & 390x844, SSE realtime) + DB verification',
      sourceSha,
      expected: 'Open record drawer keeps typed time and shows deferred notice on manager API update; closing drawer applies refresh; P-14 lifecycle indicator captured for staff and manager.',
      actual: `UI-010 deferred notice preserved typed time (${typedLocal}) and refreshed on close with "${updatedDescription}"; captured P-14 lifecycle indicator for staff and manager at 1440 & 390.`,
      dbChecks: p14DbChecks,
      evidence: p14Evidence,
    });
  } catch (err) {
    results.push({
      id: 'P14_UI010',
      status: 'FAIL',
      method: 'Browser UI + SSE + DB',
      sourceSha,
      expected: 'P14_UI010 preservation & UI-010 deferred refresh pass.',
      actual: err instanceof Error ? err.stack || err.message : String(err),
      dbChecks: p14DbChecks,
      evidence: p14Evidence,
    });
  }

  // Write results.json, run-meta.json, and Turkish README.md
  const metaSummary = {
    sourceSha,
    baseUrl: BASE_URL,
    geoBaseUrl: GEO_BASE_URL,
    alignedWaitMs: alignWaitMs,
    results,
  };
  saveEvidenceFile('results.json', JSON.stringify(results, null, 2) + '\n');
  saveEvidenceFile('run-meta.json', JSON.stringify(metaSummary, null, 2) + '\n');

  const lines = [
    '# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)',
    '',
    `- **SHA:** \`${sourceSha}\``,
    `- **Ortam:** \`${BASE_URL}\` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili \`${GEO_BASE_URL}\``,
    `- **Kabul dakikası hizalama beklemesi:** ${Math.round(alignWaitMs / 1000)} sn (${alignWaitMs} ms)`,
    '',
    '| Senaryo | Durum | Özet |',
    '| --- | --- | --- |',
    ...results.map((r) => `| ${r.id} | ${r.status} | ${r.actual.replace(/\|/g, '/')} |`),
    '',
    '## Fixture Kimlikleri',
    '',
    `- Org 1: \`${fixturesSummary.org1.organizationId}\``,
    ...Object.entries(fixturesSummary.org1.jobIds).map(([k, id]) => `- ${k}: \`${id}\``),
    ...(s2SaleId ? [`- s2LinkedSaleId: \`${s2SaleId}\``] : []),
    `- Org 2: \`${fixturesSummary.org2.organizationId}\``,
    '',
  ];
  saveEvidenceFile('README.md', lines.join('\n'));

  console.log('[run-b] Summary:');
  for (const r of results) {
    console.log(`  ${r.id}: ${r.status}`);
  }
  const anyFail = results.some((r) => r.status === 'FAIL');
  if (anyFail) {
    process.exitCode = 1;
  }
} finally {
  try {
    await stopGeoFastify();
  } catch (stopErr) {
    console.error('Failed to stop secondary geo Fastify:', stopErr);
    process.exitCode = 1;
  }
  await browser?.close();
  await db?.close();
}
