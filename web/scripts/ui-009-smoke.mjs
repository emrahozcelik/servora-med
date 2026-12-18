// Production bundle, local fixtures only. Optional captures are for private review.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';

const output = process.env.UI009_CAPTURE;
if (output) await mkdir(output, { recursive: true });
const viewport = { width: 390, height: 844 };
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const results = [];

async function focused(control) {
  await control.page().waitForFunction(el => document.activeElement === el, await control.elementHandle());
  assert(await control.evaluate(el => el.matches(':focus')));
}

async function capture(page, name) {
  if (!output) return;
  const engine = page.context().browser().browserType().name();
  await page.screenshot({ path: join(output, engine + '-' + name + '.png') });
}

async function jobs(page, attempts) {
  const trigger = page.locator('.filter-sheet-trigger');
  await trigger.click();
  const sheet = page.locator('.filter-sheet');
  await sheet.waitFor();
  await sheet.locator('#job-priority').selectOption('urgent');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await focused(trigger);
  await capture(page, 'focus');
  assert.equal(new URL(page.url()).searchParams.has('priority'), false);

  const search = page.locator('#job-search');
  await search.fill('Deneme ');
  await page.waitForURL(url => url.searchParams.get('q') === 'Deneme');
  const retry = page.getByRole('button', { name: 'Tekrar dene', exact: true });
  await retry.waitFor();
  assert.equal(await search.inputValue(), 'Deneme ');
  assert.equal(new URLSearchParams(attempts[0]).get('q'), 'Deneme');
  assert.equal(attempts.length, 1);
  await capture(page, 'retry');
  await retry.click();
  await page.getByText('“Deneme” için sonuç yok').first().waitFor();
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1], attempts[0], 'Retry must preserve all search parameters');
  assert.equal(new URL(page.url()).searchParams.get('q'), 'Deneme');
  return ['drawer-cancel', 'focus-return', 'live-search', '503-retry'];
}

async function schedule(page) {
  const trigger = page.locator('#task-scheduled-at');
  await trigger.click();
  const wheels = page.locator('[data-wheel-mode="datetime"] [role="spinbutton"]');
  const minute = wheels.last();
  await minute.press('ArrowUp');
  await capture(page, 'datetime');
  await page.locator('.wheel-sheet-actions .primary-button').click();
  const proxy = page.locator('input.wheel-field-proxy[type="datetime-local"]');
  assert.equal(await proxy.inputValue(), '2026-11-05T09:05');
  await focused(trigger);
  await trigger.click();
  const day = wheels.first();
  const initialDay = await day.getAttribute('aria-valuenow');
  await day.press('ArrowUp');
  assert.notEqual(await day.getAttribute('aria-valuenow'), initialDay);
  await page.keyboard.press('Escape');
  await page.locator('.wheel-sheet').waitFor({ state: 'detached' });
  await focused(trigger);
  assert.equal(await proxy.inputValue(), '2026-11-05T09:05');
  return ['datetime-commit-cancel'];
}

async function customer(page) {
  const phone = page.locator('#customer-phone');
  await page.locator('#customer-name').fill('Örnek Klinik');
  await phone.fill('+49 30 1234567');
  await page.locator('.customer-form button[type="submit"]').click();
  await page.locator('#customer-phone-error').waitFor();
  assert.equal(await phone.getAttribute('aria-invalid'), 'true');
  assert((await phone.inputValue()).startsWith('+49'));
  await focused(phone);
  await capture(page, 'invalid');
  await phone.fill('05321234567');
  await page.locator('#customer-phone-error').waitFor({ state: 'detached' });
  assert.equal(await phone.inputValue(), '(0532) 123 45 67');
  return ['phone-validation-mask'];
}

async function duplicateBreadcrumb(page) {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.locator('.duplicate-candidates').waitFor();
  const link = page.locator('.route-breadcrumb a[href="/customers"]');
  await link.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const reverse = page.context().browser().browserType().name() === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  for (const scale of ['100%', '200%']) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size; }, scale);
    await page.waitForFunction(() => {
      const bar = document.querySelector('.desktop-shell-topbar');
      return parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)
        >= bar.getBoundingClientRect().height;
    });
    await page.locator('.route-return-link').focus();
    // Reproduce a partially scrolled page with the breadcrumb under the sticky bar.
    await link.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 16));
    await page.keyboard.press(reverse);
    await focused(link);
    await page.waitForFunction(() => {
      const el = document.activeElement;
      const rect = el.getBoundingClientRect();
      const bar = document.querySelector('.desktop-shell-topbar');
      return el.matches('.route-breadcrumb a:focus-visible')
        && rect.top >= bar.getBoundingClientRect().bottom
        && el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
    }, null, { timeout: 2000 });
    await capture(page, 'breadcrumb-' + scale.slice(0, -1));
  }
  return ['reverse focus clears sticky header at 100% and 200%'];
}

async function check(browser, routeName, scenario) {
  const page = await browser.newPage({ viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  const engine = browser.browserType().name();
  const errors = [], attempts = [];
  const api = createApi({ role: 'ADMIN', state: 'populated' });
  try {
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.setFixedTime(new Date(FIXED_CLOCK));
    await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
    await page.route('**/*', async route => {
      const request = route.request();
      const { pathname, searchParams } = new URL(request.url());
      if (!request.url().startsWith(base) || request.method() !== 'GET') {
        errors.push(request.method() + ' ' + pathname);
        return route.abort();
      }
      if (!pathname.startsWith('/api/')) return route.continue();
      if (pathname === '/api/job-cards' && searchParams.get('q') === 'Deneme') {
        attempts.push(searchParams.toString());
        if (attempts.length === 1) return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
        return route.fulfill({ json: { items: [], total: 0, offset: 0, limit: Number(searchParams.get('limit')) } });
      }
      const response = api('GET', pathname, searchParams, request);
      if (!response || response.status >= 400) errors.push(pathname + ' ' + (response?.status ?? 404));
      return route.fulfill({ status: response?.status ?? 404, json: response?.json ?? {} });
    });
    await page.goto(base + routeName);
    const checks = await scenario(page, attempts);
    await capture(page, scenario.name);
    assert.deepEqual(errors, []);
    results.push({ engine, version: browser.version(), routeName, checks });
    console.log(engine, routeName, checks.join(', '));
  } catch (error) {
    throw new Error([engine, routeName, ...errors].join(' '), { cause: error });
  } finally {
    await page.close();
  }
}

try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      await check(browser, 'customers/duplicate-candidates', duplicateBreadcrumb);
      await check(browser, 'jobs', jobs);
      await check(browser, 'jobs/new-task', schedule);
      await check(browser, 'customers/new', customer);
    } finally {
      await browser.close();
    }
  }
  if (output) await writeFile(join(output, 'results.json'),
    JSON.stringify({ viewport, clock: FIXED_CLOCK, results }, null, 2) + '\n');
} finally {
  await server.close();
}
