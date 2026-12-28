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

try {
  const { accounts, sessions } = await ensureAccounts();
  const fixtures = JSON.parse((await import('node:fs')).readFileSync(resolve(EVIDENCE_DIR, 'fixtures.json'), 'utf8'));
  db = new DbVerifier();
  browser = await chromium.launch({ headless: true });
  const staffApi = sessions.staff.client;
  const managerApi = sessions.manager.client;
  const jobA = fixtures.org1.jobA;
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
        await dialog.getByRole('button', { name: /^İşi onayla/ }).click();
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

} finally {
  if (browser) await browser.close().catch(() => {});
  if (db) await db.close?.().catch?.(() => {});
}
const fs = await import('node:fs');
const resultsPath = resolve(EVIDENCE_DIR, 'results.json');
const prior = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
for (const r of results) r.rerun = 's5s6 rerun on existing Job A after fixing the approve button label in the runner';
const merged = prior.filter((r) => !results.some((n) => n.id === r.id)).concat(results);
fs.writeFileSync(resultsPath, JSON.stringify(merged, null, 2) + '\n');
for (const r of results) console.log(`  ${r.id}: ${r.status}`);
process.exit(results.every((r) => r.status === 'PASS') ? 0 : 1);
