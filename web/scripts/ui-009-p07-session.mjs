// Run after npm run build. Exercise the real router, shell and /auth/me handler with synthetic responses.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';

const scenarios = [
  ['customers', '/api/customers', 'MANAGER', 'R37'],
  ['customers', '/api/staff', 'MANAGER', 'R37'],
  ['jobs', '/api/job-cards', 'STAFF', 'R11'],
  ['jobs?view=board', '/api/job-cards/board', 'MANAGER', 'R11'],
  ['staff', '/api/staff', 'ADMIN', 'R26'],
  ['reports/interventions', '/api/job-cards/interventions/operations-report', 'MANAGER', 'R14'],
];

async function check(browser, base, [path, source, role, row], status, identityStatus = 401) {
  const page = await browser.newPage({ locale: 'tr-TR', timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  page.setDefaultTimeout(7000);
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
  const api = createApi({ role, row, state: 'populated' });
  const report = path === 'reports/interventions';
  const options = path === 'customers' && source === '/api/staff';
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let identities = 0, reads = 0, release;
  const started = Promise.withResolvers();
  const held = new Promise(resolve => { release = resolve; });
  const fail = code => ({ status: code, json: {
    code: code === 401 ? 'UNAUTHORIZED' : code === 403 ? 'FORBIDDEN' : 'UNAVAILABLE', error: 'PRIVATE_ERROR',
  } });
  await page.route('**/*', async route => {
    const req = route.request();
    if (!req.url().startsWith(base)) return route.abort();
    const { pathname, searchParams } = new URL(req.url());
    if (!pathname.startsWith('/api/')) return route.continue();
    if (pathname === '/api/auth/me' && ++identities > 1) {
      started.resolve();
      await held;
      if (identityStatus !== 200) return route.fulfill(fail(identityStatus));
    }
    if (pathname === source && ++reads === (report ? 2 : 1)) return route.fulfill(fail(status));
    const response = api(req.method(), pathname, searchParams, req);
    return route.fulfill({ status: response?.status ?? 500, json: response?.json ?? {} });
  });
  async function open() {
    await page.goto(base + path);
    if (report) {
      await page.getByRole('heading', { name: 'Güncel değerlendirme' }).waitFor();
      await page.getByRole('button', { name: 'Raporu yenile' }).click();
    }
  }
  try {
    console.log('CHECK', path, source, status, status === 401 ? identityStatus : '');
    if (status === 401) {
      // Resolve only when a second identity request is held in the route handler.
      await open();
      const warning = page.getByRole('heading', { name: 'Oturum doğrulanamadı', exact: true });
      await warning.waitFor();
      await Promise.race([started.promise, new Promise((_, reject) => {
        const timeout = setTimeout(() => reject(new Error('Missing identity check')), 7000);
        started.promise.then(() => clearTimeout(timeout));
      })]);
      assert.equal(await page.locator('[data-result-status="403"], .intervention-report, .customer-list-card, #customer-staff, .job-quick-views').count(), 0);
      assert.equal(await page.getByText('PRIVATE_ERROR').count(), 0);
      if (process.env.P07_SESSION_OUT && identityStatus === 401 && source === '/api/customers') {
        for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
          await page.setViewportSize(viewport);
          await page.evaluate(async () => { await document.fonts.ready; });
          const retry = page.getByRole('button', { name: 'Tekrar dene', exact: true });
          await retry.focus();
          const box = await retry.boundingBox();
          assert(box && box.width >= 44 && box.height >= 44);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
          await page.screenshot({ animations: 'disabled',
            path: resolve(process.env.P07_SESSION_OUT, 'customers-401-' + viewport.width + '.png') });
        }
      }
      const checked = page.waitForResponse(res => new URL(res.url()).pathname === '/api/auth/me');
      release();
      assert.equal((await checked).status(), identityStatus);
      if (identityStatus === 401) {
        await page.locator('#login-title').waitFor();
        assert.equal(await warning.count(), 0);
      } else {
        await page.getByRole('button', { name: 'Tekrar dene', exact: true }).click();
        await page.locator('.customer-list-card').first().waitFor();
        assert.equal(reads, 2);
      }
      assert.equal(identities, 2);
    } else {
      await open();
      await page.getByText(options ? 'Sorumlu filtresine erişiminiz yok'
        : report ? 'Bu rapora erişim yetkiniz yok.' : 'Bu alana erişim yetkiniz yok', { exact: true }).first().waitFor();
      if (options) await page.locator('.customer-list-card').first().waitFor();
      if (report) assert.equal(await page.locator('.intervention-report').count(), 0);
      assert.equal(identities, 1);
    }
    if (status === 403 || identityStatus === 401) assert.equal(reads, report ? 2 : 1);
    assert.deepEqual(errors, []);
    console.log('PASS', path, status);
  } finally {
    release();
    await page.close();
  }
}

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch();
try {
  const base = server.resolvedUrls.local[0];
  for (const scenario of scenarios) {
    for (const status of [401, 403]) await check(browser, base, scenario, status);
  }
  for (const identityStatus of [200, 503]) await check(browser, base, scenarios[0], 401, identityStatus);
} finally {
  await browser.close();
  await server.close();
}
