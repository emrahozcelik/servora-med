// Run from web/ after build. Limit all reads to the local synthetic API.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';

const out = resolve(process.env.P065_OUT || '.ui-evidence/p065-nine');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const cases = [
  ['staff', '#staff-query', 'Filtrelere uygun personel bulunamadı'],
  ['docs', '#docs-search', 'Sonuç bulunamadı'],
  ['help', '#help-search', 'Sonuç bulunamadı'],
  ['reports/staff', '#staff-performance-search', 'Aramayla eşleşen personel bulunmuyor'],
  ['reports/customers', '#customer-report-search', 'Filtrelere uygun müşteri bulunamadı.'],
  ['messages', '#create-job-search'],
  ['messages', '#create-customer-search'],
  ['jobs/new-sale', '.sale-contact-search input', 'Sonuç bulunamadı'],
  ['customers', '#command-palette-search'],
];
function watchSearch(page, path) {
  const matches = request => {
    const url = new URL(request.url());
    if (path === 'reports/customers' && url.pathname !== '/api/reports/customers') return false;
    return (url.searchParams.get('q') || url.searchParams.get('search')) === 'Kuzey';
  };
  let sent = false;
  const markSent = request => { if (matches(request)) sent = true; };
  page.on('request', markSent);
  return page.waitForResponse(response => matches(response.request()))
    .then(response => response.ok() ? null : 'Search HTTP ' + response.status())
    .catch(error => error.name === 'TimeoutError'
      ? (sent ? 'Search response timeout' : 'Search request missing')
      : error.message)
    .finally(() => page.off('request', markSent));
}

let failures = 0;
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    console.log(engine.name(), browser.version());
    try {
      for (const width of [390, 1440]) {
        for (const [path, selector, empty] of cases) {
          const id = [engine.name(), width, selector.slice(1).split(' ')[0]].join('-');
          const page = await browser.newPage({ viewport: { width, height: 844 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
          const api = createApi({ role: 'MANAGER', row: 'R37', state: 'populated' });
          const initialRange = path === 'reports/customers' ? Promise.withResolvers() : null;
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          page.setDefaultTimeout(6000);
          try {
            await page.clock.setFixedTime(new Date(FIXED_CLOCK));
            await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
            await page.route('**/*', async route => {
              const request = route.request();
              if (!request.url().startsWith(base)) return route.abort();
              const url = new URL(request.url());
              if (!url.pathname.startsWith('/api/')) return route.continue();
              if (request.method() !== 'GET') return route.abort();
              if (initialRange && url.pathname === '/api/reports/customers' && !url.searchParams.has('from')) {
                await initialRange.promise;
              }
              const response = api('GET', url.pathname, url.searchParams, request);
              const q = url.searchParams.get('q') || url.searchParams.get('search');
              let json = response?.json;
              if (q === 'Kuzey' && json?.items) json = { ...json, total: 0, items: [] };
              if (q === 'Ece' && url.pathname.endsWith('/contacts')) {
                json = { ...json, total: 1, items: json.items.filter(item => item.name.includes(q)) };
              }
              return route.fulfill({ status: response?.status ?? 404, json: json ?? {} });
            });
            await page.goto(base + path);
            if (path === 'messages') {
              await page.getByText('Yeni konuşma', { exact: true }).first().click();
              if (selector.includes('customer')) await page.getByRole('radio', { name: 'Müşteri' }).click();
              await page.locator('.create-option').first().waitFor();
            }
            if (path === 'jobs/new-sale') {
              await page.locator('.customer-search-select input').click();
              await page.locator('.servora-ant-select-item-option').filter({ hasText: 'Ege' }).first().click();
              await page.locator('.sale-contact-search summary').click();
              await page.locator('.sale-contact-select option').nth(1).waitFor({ state: 'attached' });
            }
            if (path === 'customers') {
              await page.locator('#customer-search').waitFor();
              await page.keyboard.press('Control+k');
              // AppShell only registers the command palette shortcut on desktop.
              if (width === 390) {
                assert.equal(await page.locator(selector).count(), 0);
                console.log('DESKTOP ONLY', id);
                continue;
              }
            }
            const input = page.locator(selector);
            await input.waitFor();
            const field = input.locator('..');
            await field.locator('.list-search-icon').waitFor();
            const remote = ['messages', 'jobs/new-sale', 'customers', 'reports/customers'].includes(path);
            if (path === 'jobs/new-sale') {
              await input.fill('Ece');
              await page.locator('.sale-contact-matches button').filter({ hasText: 'Ece' }).waitFor();
              assert.equal(await page.locator('.sale-contact-select').inputValue(), '');
              await page.screenshot({ path: resolve(out, id + '-matches.png'), animations: 'disabled' });
            }
            const read = remote && watchSearch(page, path);
            // Let the server choose the initial dates only after editing has started.
            const original = initialRange && await input.elementHandle();
            await input.fill('Kuzey');
            initialRange?.resolve();
            if (read) {
              const failure = await read;
              if (failure) throw new Error(failure);
            }
            if (empty) await page.getByText(empty, { exact: true }).first().waitFor();
            if (original) {
              await page.waitForURL(url => url.searchParams.has('from') && url.searchParams.has('to'));
              assert(await original.evaluate(el => el.isConnected && el === document.activeElement && el.value === 'Kuzey'),
                'Customer report search was replaced, blurred or overwritten during date resolution');
            }
            if (path === 'messages') {
              await page.locator('.create-options .empty-recipients').waitFor();
              assert(await page.locator('.create-options').evaluate(el => el.scrollHeight <= el.clientHeight));
            }
            const clear = field.getByRole('button', { name: 'Aramayı temizle' });
            const box = await clear.boundingBox();
            assert(box?.width >= 44 && box.height >= 44, JSON.stringify(box));
            assert(await input.evaluate(el => el === document.activeElement));
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
            await page.screenshot({ path: resolve(out, id + '.png'), animations: 'disabled' });
            await clear.click();
            assert.equal(await input.inputValue(), '');
            assert(await input.evaluate(el => el === document.activeElement));
            if (empty) await page.getByText(empty, { exact: true }).first().waitFor({ state: 'hidden' });
            if (original) {
              await input.fill('Ege');
              await page.waitForURL(url => url.searchParams.get('search') === 'Ege');
              await clear.click();
              await input.fill('Yeni');
              await page.waitForURL(url => url.searchParams.get('search') === 'Yeni');
              assert(await original.evaluate(el => el === document.activeElement && el.value === 'Yeni'));
              await page.locator('.report-customer-card').first().waitFor();
            }
            if (path === 'messages') await page.locator('.create-option').first().waitFor();
            if (path === 'customers') {
              await page.keyboard.press('Escape');
              await input.waitFor({ state: 'hidden' });
            }
            assert.deepEqual(errors, []);
            console.log('PASS', id);
          } catch (error) {
            console.log('FAIL', id, error.message.slice(0, 250), (await page.locator('body').innerText()).slice(-175), errors);
            failures++;
          } finally { initialRange?.resolve(); await page.close(); }
        }
      }
    } finally { await browser.close(); }
  }
} finally { await server.httpServer.close(); }
assert.equal(failures, 0);
