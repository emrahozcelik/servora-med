// Run from web after npm run build. Only synthetic GETs reach the fixture.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';
import { MODES } from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P065_OUT || '.ui-evidence/p065');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const mode of MODES) {
        const api = createApi({ role: 'MANAGER', row: 'R37', state: 'populated' });
        const page = await browser.newPage({ viewport: mode, locale: 'tr-TR', serviceWorkers: 'block',
          reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference' });
        const errors = [], reads = [];
        let failOnce = true;
        page.on('pageerror', error => errors.push(error.message));
        page.setDefaultTimeout(8000);
        await page.clock.setFixedTime(new Date(FIXED_CLOCK));
        await page.addInitScript(scale => {
          Object.defineProperty(window, 'EventSource', { value: undefined });
          document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = scale + '%'; });
        }, mode.textScale);
        let releaseCustomer, releaseProduct, releaseEmpty;
        const emptyPending = new Promise(resolve => { releaseEmpty = resolve; });
        const customerPending = new Promise(resolve => { releaseCustomer = resolve; });
        const productPending = new Promise(resolve => { releaseProduct = resolve; });
        await page.route('**/*', async route => {
          const req = route.request();
          if (!req.url().startsWith(base)) return route.abort();
          const url = new URL(req.url());
          if (!url.pathname.startsWith('/api/')) return route.continue();
          if (req.method() !== 'GET') return route.abort();
          if (url.pathname === '/api/products') reads.push(url.searchParams.get('q'));
          if (url.pathname === '/api/customers' && url.searchParams.get('q') === 'Ege') await customerPending;
          if (url.pathname === '/api/products' && url.searchParams.get('q') === 'BioOss') await productPending;
          if (url.pathname === '/api/customers' && url.searchParams.get('q') === 'eslesmez') await emptyPending;
          if (url.pathname === '/api/customers' && url.searchParams.get('q') === 'Anadolu' && failOnce) {
            failOnce = false;
            return route.fulfill({ status: 503, json: { error: 'offline' } });
          }
          const response = api('GET', url.pathname, url.searchParams, req);
          return route.fulfill({ status: response?.status ?? 404, json: response?.json ?? {} });
        });
        await page.goto(base + 'products');
        const input = page.locator('#product-search');
        const first = page.getByText(/ProSeal Kollajen/).first();
        const second = page.getByText(/BioOss Spongiosa/).first();
        await second.waitFor();
        await input.fill('ProSeal');
        await page.waitForResponse(r => new URL(r.url()).searchParams.get('q') === 'ProSeal');
        await first.waitFor();
        assert.equal(await second.count(), 0);
        assert(await input.evaluate(el => document.activeElement === el));
        assert(await page.locator('.list-search-icon').isVisible());
        const clear = page.locator('.list-search-field button');
        const box = await clear.boundingBox();
        assert(box.width >= 44 && box.height >= 44);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), mode.width);
        const id = engine.name() + '-products-' + mode.name;
        if (mode.saveShots) await page.screenshot({ path: resolve(out, id + '.png'), animations: 'disabled' });
        await clear.click();
        await second.waitFor();
        assert.equal(await input.inputValue(), '');
        assert(await input.evaluate(el => document.activeElement === el));
        assert.deepEqual(reads, [null, 'ProSeal', null]);
        // Keep both replacement responses in flight. The previous choice must
        // disappear on input, before the request and throughout the wait.
        await page.goto(base + 'jobs/new-sale');
        const customer = page.locator('.customer-search-select input');
        await customer.click();
        const options = page.locator('.servora-ant-select-item-option');
        await options.filter({ hasText: 'Anadolu' }).first().waitFor();
        // An empty page followed by a request failure must offer a single
        // retry for the current query without selecting or submitting.
        await customer.fill('no-such-clinic');
        await page.getByText('Sonuç bulunamadı', { exact: true }).waitFor();
        await customer.fill('Anadolu');
        const retry = page.getByRole('button', { name: 'Tekrar dene', exact: true });
        await retry.first().waitFor();
        assert.equal(await retry.count(), 1);
        assert.equal(await customer.inputValue(), 'Anadolu');
        await retry.click();
        await options.filter({ hasText: 'Anadolu' }).first().waitFor();
        assert.equal(await retry.count(), 0);
        const customerRequest = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === 'Ege');
        await customer.fill('Ege');
        assert.equal(await options.count(), 0);
        await customerRequest;
        assert.equal(await options.count(), 0);
        releaseCustomer();
        await options.filter({ hasText: 'Ege' }).first().click();
        // A pinned selection leaves a disabled option in the menu, so the
        // default empty-state slot cannot communicate the search status.
        await customer.click();
        const emptyRequest = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === 'eslesmez');
        await customer.fill('eslesmez');
        const status = page.locator('.customer-search-status[role="status"]');
        await status.filter({ hasText: 'Aranıyor…' }).waitFor();
        await emptyRequest;
        assert.equal(await status.textContent(), 'Aranıyor…');
        releaseEmpty();
        await status.filter({ hasText: 'Sonuç bulunamadı' }).waitFor();
        assert.equal(await options.count(), 1);
        assert(await options.filter({ hasText: 'Ege' }).isVisible());
        assert(await options.evaluate(el => el.classList.contains('servora-ant-select-item-option-disabled')));
        // A selected row used to cover the field-level retry. Use a real
        // pointer click and observe the retried query, not a synthetic event.
        failOnce = true;
        await customer.fill('Anadolu');
        await retry.first().waitFor();
        assert.equal(await retry.count(), 1);
        const retried = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === 'Anadolu');
        await retry.click();
        await retried;
        await options.filter({ hasText: 'Anadolu' }).first().waitFor();
        assert.equal(await retry.count(), 0);
        assert.equal(await customer.inputValue(), 'Anadolu');
        await customer.press('Escape');
        const product = page.locator('.product-select input[type="search"]');
        const choices = page.locator('.product-select-list button');
        await product.fill('ProSeal');
        await choices.filter({ hasText: 'ProSeal' }).waitFor();
        const productRequest = page.waitForRequest(req => new URL(req.url()).searchParams.get('q') === 'BioOss');
        await product.fill('BioOss');
        assert.equal(await choices.count(), 0);
        await productRequest;
        assert.equal(await choices.count(), 0);
        releaseProduct();
        await choices.filter({ hasText: 'BioOss' }).click();
        await page.locator('.product-select-selected').filter({ hasText: 'BioOss' }).waitFor();
        assert.deepEqual(errors, []);
        console.log('PASS', id);
        await page.close();
      }
    } finally { await browser.close(); }
  }
} finally { await server.httpServer.close(); }
