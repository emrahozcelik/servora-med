// UI-010 pre-implementation evidence: reproduce G-d, G-a and G-b with two
// independent browser sessions against a real local server (real realtime SSE,
// real PostgreSQL). Observation only: no product code is changed.
//
// Run from web/ (Playwright resolves from web/node_modules):
//   DEV_SEED_PASSWORD=… OUT=<dir> node ../docs/evidence/ui-010-auto-refresh/two-session-probe.mjs
// Session A = MANAGER (the user whose screen we observe).
// Session B = ADMIN in a separate browser context (its own login and cookies),
// changing the same job through the product API from its own page.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE, USERS, password, createRecoveryTask } from './setup.mjs';

const { chromium } = createRequire(resolve(process.cwd(), 'package.json'))('playwright');
const OUT = resolve(process.env.OUT ?? '.ui-evidence/ui-010-two-session');
mkdirSync(OUT, { recursive: true });
const VIEWPORT = { width: 390, height: 844 };
const PAGE_NOTICE = 'Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.';
const DRAWER_STALE = 'İş başka bir işlemle güncellendi. Devam etmek için güncel bilgileri inceleyip formu yeniden açın.';
const RELOAD = 'En güncel bilgileri yükle';

const browser = await chromium.launch();
const results = { base: BASE, viewport: VIEWPORT, startedAt: new Date().toISOString(), scenarios: {} };

async function session(email) {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/');
  await page.fill('input[name="email"]', email);
  await page.fill('input[name="password"]', password());
  await Promise.all([page.waitForResponse((r) => r.url().includes('/api/auth/login')), page.keyboard.press('Enter')]);
  await page.waitForTimeout(800);
  return { ctx, page, errors };
}

async function openJob(page, jobId) {
  await page.goto(`${BASE}/jobs/${jobId}`);
  await page.waitForSelector('[data-job-detail="true"]', { timeout: 15000 });
  await page.waitForTimeout(1500); // let the realtime stream subscribe
}

// Session B changes the job from its own page (expectedVersion = its own read).
async function changeFromB(pageB, jobId, description) {
  return pageB.evaluate(async ({ jobId, description }) => {
    const current = await (await fetch(`/api/job-cards/${jobId}`)).json();
    const res = await fetch(`/api/job-cards/${jobId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: current.version, description }),
    });
    const body = await res.json();
    return { status: res.status, fromVersion: current.version, toVersion: body.version };
  }, { jobId, description });
}

const shot = (page, name) => page.screenshot({ path: resolve(OUT, `${name}.png`) });
const textVisible = (scope, text) => scope.getByText(text, { exact: false }).first().isVisible().catch(() => false);
async function waitText(scope, text, ms = 10000) {
  try { await scope.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout: ms }); return true; }
  catch { return false; }
}

async function drawerState(page) {
  const dialog = page.locator('[role="dialog"]').first();
  if (!(await dialog.isVisible().catch(() => false))) return { open: false };
  return dialog.evaluate((d, stale) => {
    const checked = d.querySelector('input[type=radio]:checked');
    const label = checked?.closest('label')?.innerText?.split('\n')[0]?.trim() ?? checked?.value ?? null;
    const area = d.querySelector('textarea');
    const submit = [...d.querySelectorAll('button')].filter((b) => /primary-button/.test(b.className)).pop();
    return {
      open: true,
      selectedDecision: label,
      selectedValue: checked?.value ?? null,
      noteValue: area ? area.value : null,
      // :disabled also covers controls inside a disabled <fieldset>.
      radiosDisabled: [...d.querySelectorAll('input[type=radio]')].every((r) => r.matches(':disabled')),
      noteDisabled: area ? area.matches(':disabled') : null,
      submitLabel: submit?.textContent?.trim() ?? null,
      submitDisabled: submit ? submit.disabled : null,
      staleMessage: d.innerText.includes(stale),
    };
  }, DRAWER_STALE);
}

// ---------- G-d: open F40 drawer, change in another session ----------
{
  const r = { gap: 'G-d' };
  const { jobId } = await createRecoveryTask('G-d');
  const A = await session(USERS.manager);
  const B = await session(USERS.admin);
  await openJob(A.page, jobId);
  await openJob(B.page, jobId);
  await A.page.click('[data-manager-recovery-trigger="true"]');
  const dialog = A.page.locator('[role="dialog"]').first();
  await dialog.waitFor();
  await dialog.getByText('Talebi reddet', { exact: false }).first().click();
  const area = dialog.locator('textarea').first();
  if (await area.count()) await area.fill('Planlanan saat uygundur; ziyaret yapılacak.');
  r.beforeChange = await drawerState(A.page);
  await shot(A.page, 'g-d-1-drawer-before');
  r.change = await changeFromB(B.page, jobId, 'B oturumunun güncellediği açıklama');
  r.staleShown = await waitText(dialog, DRAWER_STALE);
  r.afterChange = await drawerState(A.page);
  r.pageNoticeShown = await textVisible(A.page, PAGE_NOTICE);
  await shot(A.page, 'g-d-2-drawer-after-change');
  const reload = dialog.getByRole('button', { name: RELOAD });
  r.reloadButtonInDrawer = await reload.isVisible().catch(() => false);
  if (r.reloadButtonInDrawer) {
    await reload.click();
    await A.page.waitForTimeout(3000);
  }
  r.afterReload = await drawerState(A.page);
  await shot(A.page, 'g-d-3-after-reload');
  await A.page.click('[data-manager-recovery-trigger="true"]').catch(() => {});
  await A.page.waitForTimeout(1500);
  r.afterReopen = await drawerState(A.page);
  await shot(A.page, 'g-d-4-after-reopen');
  r.pageErrors = [...A.errors, ...B.errors];
  results.scenarios.gd = r;
  await A.ctx.close(); await B.ctx.close();
}

// ---------- G-a: record editor open, change, then cancel ----------
{
  const r = { gap: 'G-a' };
  const { jobId } = await createRecoveryTask('G-a');
  const A = await session(USERS.manager);
  const B = await session(USERS.admin);
  await openJob(A.page, jobId);
  await openJob(B.page, jobId);
  await A.page.getByRole('button', { name: 'Görevi düzenle' }).click();
  await A.page.waitForSelector('[data-cancel-general-task-edit]');
  r.change = await changeFromB(B.page, jobId, 'G-a: B oturumunun açıklaması');
  r.noticeWhileEditing = await waitText(A.page, PAGE_NOTICE);
  await shot(A.page, 'g-a-1-editor-open-notice');
  await A.page.click('[data-cancel-general-task-edit]');
  await A.page.waitForTimeout(5000);
  r.editorOpenAfterCancel = await A.page.locator('[data-cancel-general-task-edit]').isVisible().catch(() => false);
  r.noticeAfterCancel = await textVisible(A.page, PAGE_NOTICE);
  r.newDescriptionVisibleAfterCancel = await textVisible(A.page, 'G-a: B oturumunun açıklaması');
  await shot(A.page, 'g-a-2-after-cancel');
  const reload = A.page.getByRole('button', { name: RELOAD }).first();
  if (await reload.isVisible().catch(() => false)) {
    await reload.click();
    await A.page.waitForTimeout(3000);
  }
  r.newDescriptionVisibleAfterButton = await textVisible(A.page, 'G-a: B oturumunun açıklaması');
  r.noticeAfterButton = await textVisible(A.page, PAGE_NOTICE);
  await shot(A.page, 'g-a-3-after-button');
  r.pageErrors = [...A.errors, ...B.errors];
  results.scenarios.ga = r;
  await A.ctx.close(); await B.ctx.close();
}

// ---------- G-b: nothing open, background read fails ----------
{
  const r = { gap: 'G-b' };
  const { jobId } = await createRecoveryTask('G-b');
  const A = await session(USERS.manager);
  const B = await session(USERS.admin);
  await openJob(A.page, jobId);
  await openJob(B.page, jobId);
  let failed = 0;
  const detailPath = new RegExp(`/api/job-cards/${jobId}(\\?.*)?$`);
  await A.page.route((url) => detailPath.test(url.toString()), async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    failed += 1;
    return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"probe","code":"SERVICE_UNAVAILABLE"}' });
  });
  r.editorOpen = await A.page.locator('[data-cancel-general-task-edit]').isVisible().catch(() => false);
  r.drawerOpen = await A.page.locator('[role="dialog"]').first().isVisible().catch(() => false);
  r.change = await changeFromB(B.page, jobId, 'G-b: B oturumunun açıklaması');
  r.noticeShown = await waitText(A.page, PAGE_NOTICE);
  r.failedDetailReads = failed;
  r.feedbackTexts = await A.page.$$eval('.detail-feedback, [role="status"], [role="alert"]',
    (els) => els.map((e) => e.innerText.trim()).filter(Boolean).slice(0, 6));
  await shot(A.page, 'g-b-1-read-failed-notice');
  r.pageErrors = [...A.errors, ...B.errors];
  results.scenarios.gb = r;
  await A.ctx.close(); await B.ctx.close();
}

await browser.close();
results.finishedAt = new Date().toISOString();
writeFileSync(resolve(OUT, 'observations.json'), JSON.stringify(results, null, 1) + '\n');
console.log(JSON.stringify(results, null, 1));
