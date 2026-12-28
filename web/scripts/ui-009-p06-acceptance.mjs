// Run after npm run build. Only the local Vite preview and the synthetic API are used.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';
import { MODES } from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P06_OUT || '.ui-evidence/p06');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const runs = [], failures = [];
async function check(browser, mode, customer) {
  const mobile = mode.width < 1024;
  const path = customer ? 'customers' : 'jobs';
  const role = customer ? 'MANAGER' : 'STAFF';
  const api = createApi({ role, row: customer ? 'R37' : 'R11', state: 'populated' });
  const id = [browser.browserType().name(), path, mode.name].join('-');
  const page = await browser.newPage({ viewport: mode, locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
    serviceWorkers: 'block', reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference' });
  page.setDefaultTimeout(4500);
  const errors = [], targets = [], retries = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(scale => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = scale + '%'; });
  }, mode.textScale);
  const checks = [];
  let releaseSearch;
  const deferred = new Promise(resolve => { releaseSearch = resolve; });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (!req.url().startsWith(base)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const { pathname, searchParams } = url;
    const allowed = req.method() === 'GET' || (req.method() === 'POST' && pathname === '/api/notifications/read-by-entity');
    const response = allowed && structuredClone(api(req.method(), pathname, searchParams, req));
    if (pathname === (customer ? '/api/customers' : '/api/job-cards') && response) {
      if (customer && searchParams.get('q') === 'Ege' && searchParams.get('city') === 'İstanbul') await deferred;
      if (searchParams.get('q') === 'Deneme') {
        retries.push(searchParams.toString());
        if (retries.length === 1) return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: 'Tekrar deneyin.' } });
        return route.fulfill({ json: { items: [], offset: 0, total: 0, limit: Number(searchParams.get('limit')) } });
      }
      const offset = Number(searchParams.get('offset')), limit = Number(searchParams.get('limit'));
      const template = structuredClone(api('GET', pathname, new URLSearchParams()).json.items[searchParams.has('overdue') ? 1 : 0]);
      const data = Array.from({ length: limit + 1 }, (_, i) => {
        if (!customer && searchParams.get('q') === 'Seramik') {
          return { ...template, id: template.id.slice(0, -3) + (300 + i), title: 'Seramik seti ' + (i + 1) };
        }
        if (i === limit && !customer) {
          const job = api('GET', '/api/job-cards/50000000-0000-4000-8000-000000000501', new URLSearchParams()).json;
          return { ...template, id: job.id, title: job.title, status: job.status, version: job.version, allowedCommands: ['START'] };
        }
        if (i === limit || (!i && !customer)) return template;
        return { ...template, id: template.id.slice(0, -3) + (200 + i), ...(customer
          ? { name: i ? 'Anadolu Dental ' + i : 'Anadolu Ağız ve Diş Sağlığı Polikliniği' } : { title: 'Titanyum seti ' + i }) };
      });
      response.json = { items: data.slice(offset, offset + limit), offset, limit, total: data.length };
    }
    if (!response || (response.status >= 400 && !pathname.startsWith('/api/messaging/conversations/job/'))) errors.push(pathname);
    return route.fulfill({ status: response?.status ?? 500, json: response?.json ?? {} });
  });
  const one = s => page.locator(s).first();
  const input = one(customer ? '#customer-search' : '#job-search');
  const button = one(mobile ? '.filter-sheet-trigger' : '.job-more-filters');
  const title = one((customer ? '.customer-list-card' : '.job-list-card') + ' h2 a');
  const query = customer ? 'Anadolu' : 'Titanyum';
  const params = () => new URL(page.url()).searchParams;
  const focus = loc => loc.evaluate(el => document.activeElement === el);
  const shot = async suffix => {
    await page.evaluate(async () => { await document.fonts.ready; });
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.equal(width, mode.width, 'Horizontal overflow: ' + suffix);
    await page.screenshot({ path: resolve(out, id + suffix + '.png'), animations: 'disabled' });
  };
  async function hit(loc) {
    await loc.waitFor();
    const measure = await loc.evaluate((el, min) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const d = min / 2 - 1;
      const diag = d * Math.SQRT1_2;
      const hits = [[0,0],[-d,0],[d,0],[0,d],[0,-d],[-diag,-diag],[diag,-diag],[diag,diag],[-diag,diag]].filter(([a,b]) => el.contains(document.elementFromPoint(x+a,y+b)));
      return { name: el.getAttribute('aria-label') ?? (el.innerText || el.id), min, width:r.width, height:r.height, hits:hits.length };
    }, 44 * mode.textScale / 100);
    targets.push(measure);
    assert(measure.width >= measure.min && measure.height >= measure.min && measure.hits === 9, JSON.stringify(measure));
  }
  try {
    const url = base + path + (customer ? '?q=Anadolu&status=active&city=İstanbul' : '?q=Titanyum&type=PRODUCT_DELIVERY&priority=high');
    await page.goto(url);
    await title.waitFor();
    await shot('');
    if (mobile) assert.equal(await button.getAttribute('data-filter-count'), '2');
    const clear = one('.list-search-field button');
    const tokens = page.locator('[data-filter-remove]');
    assert.equal(await tokens.count(), 2);
    for (const loc of [input, clear, ...await tokens.all(), ...(!customer ? [one('.job-search-submit')] : []), ...(mobile || !customer ? [button] : [])]) await hit(loc);
    if (!customer || mobile) {
      if (!customer) {
        const beforeTyping = await page.evaluate(() => history.length);
        await input.fill('diş ');
        await page.waitForURL(u => u.searchParams.get('q') === 'diş');
        await title.waitFor();
        assert.equal(await input.inputValue(), 'diş ');
        await input.pressSequentially('seti');
        await page.waitForURL(u => u.searchParams.get('q') === 'diş seti');
        assert.equal(await page.evaluate(() => history.length), beforeTyping, 'Typing replaces history');
        checks.push('preserves-word-separator');
        await input.fill('Seramik');
        await page.waitForURL(u => u.searchParams.get('q') === 'Seramik');
        await page.getByRole('link', { name: 'Seramik seti 1', exact: true }).waitFor();
        assert.equal(await title.textContent(), 'Seramik seti 1');
        checks.push('live-search-without-submit');
        if (mode.saveShots) await shot('-search');
        assert.equal(params().get('priority'), 'high');
      }
      await button.click();
      const choice = one(customer ? '#customer-sheet-city' : '#job-priority');
      if (customer) await choice.fill('İzmir');
      else await choice.selectOption('urgent');
      await one('.filter-draft-note').waitFor();
      await choice.evaluate(el => el.scrollIntoView({ block:'center' }));
      await shot('-draft');
      if (mobile) {
        const apply = page.getByRole('button', { name: 'Uygula', exact: true });
        await hit(apply);
        await hit(one('.filter-sheet-actions .secondary-button'));
        await choice.focus();
        await page.keyboard.press('Escape');
        await one('.filter-sheet').waitFor({ state: 'detached' });
        assert(await focus(button), 'Trigger focus');
        assert.equal(await input.inputValue(), customer ? query : 'Seramik');
        await button.click();
        assert.equal(await choice.inputValue(), customer ? 'İstanbul' : 'high');
        if (customer) await choice.fill('Bursa');
        else await choice.selectOption('urgent');
        await apply.click();
        await one('.filter-sheet').waitFor({ state: 'detached' });
        await page.waitForURL(u => u.searchParams.get(customer ? 'city' : 'priority') === (customer ? 'Bursa' : 'urgent'));
        assert.equal(params().get('q'), customer ? query : 'Seramik');
        if (!customer) assert.equal(await input.inputValue(), 'Seramik');
      }
      if (!customer) {
        if (!mobile) {
          assert.equal(params().get('priority'), 'high');
          await one('.job-search-submit').click();
          await page.waitForURL(u => u.searchParams.get('priority') === 'urgent');
        }
        assert.equal(params().get('priority'), 'urgent');
      }
    }
    await tokens.first().focus();
    await page.keyboard.press('Enter');
    await tokens.nth(1).waitFor({ state: 'detached' });
    assert(await focus(tokens.first()), 'Adjacent token focus');
    assert(!params().has(customer ? 'status' : 'type'));
    const beforeClear = await page.evaluate(() => history.length);
    await clear.click();
    await page.waitForURL(u => !u.searchParams.has('q'));
    assert(params().has(customer ? 'city' : 'priority'));
    assert(await focus(input), 'Search focus');
    await title.waitFor();
    const afterClear = await page.evaluate(() => history.length);
    assert.equal(afterClear, beforeClear, 'Clearing replaces history');
    checks.push('no-duplicate-clear-navigation');
    const firstPage = () => page.waitForResponse(res => {
      const u = new URL(res.url());
      return u.pathname === (customer ? '/api/customers' : '/api/job-cards') &&
        Number(u.searchParams.get('offset')) === 0 &&
        !['q', 'city', 'type', 'priority', 'overdue', 'followUp'].some(key => u.searchParams.has(key));
    });
    const cleared = firstPage();
    await tokens.first().click();
    assert.equal(await (await cleared).finished(), null);
    await page.waitForURL(u => !u.search);
    await tokens.first().waitFor({ state:'detached' });
    assert(await focus(!mobile && customer ? one('#customer-status') : button), 'Last token fallback');
    await page.goto(url);
    await title.waitFor();
    await page.getByRole('button', { name:'Sonraki sayfa' }).click();
    await page.waitForURL(u => u.searchParams.get('offset') === (customer ? '6' : '25'));
    const list = page.url();
    await page.locator((customer ? '.customer-list-card' : '.job-list-card') + ' h2 a').nth(1).waitFor({ state:'detached' });
    await title.waitFor();
    if (!customer) await page.getByRole('link', { name:'Titanyum implant ve abutment seti klinik teslimatı' }).waitFor();
    await title.click();
    // The loading header is replaced after the job arrives. Measure the
    // actual detail control, not a detached loading link with a zero rect.
    if (!customer) await one('[data-job-detail-section="heading"]').waitFor();
    const back = one(mobile ? '.route-return-link:visible' : '.route-context-control:visible');
    await back.waitFor();
    assert.equal(await back.getAttribute('href'), list.slice(base.length-1));
    assert.match(await back.innerText(), /Filtreli listeye dön/);
    if (!mobile) assert.equal(await one('.route-breadcrumb a').getAttribute('href'), '/' + path);
    await hit(back);
    if (mode.saveShots) await shot('-return');
    await back.click();
    await page.waitForURL(list);
    await title.waitFor();
    const firstAfterRemove = page.waitForResponse(res => {
      const u = new URL(res.url());
      return u.pathname === (customer ? '/api/customers' : '/api/job-cards') && u.searchParams.get('q') === query &&
        !u.searchParams.has(customer ? 'status' : 'type') && u.searchParams.has(customer ? 'city' : 'priority');
    });
    await tokens.first().click();
    const response = await firstAfterRemove;
    assert.equal(await response.finished(), null);
    assert.equal(Number(new URL(response.url()).searchParams.get('offset')), 0);
    assert(!params().has('offset'));
    checks.push('page-two-remove');
    if (customer && mobile) {
      const pending = page.waitForResponse(res => new URL(res.url()).searchParams.get('q') === 'Ege');
      await input.fill('Ege');
      await button.click();
      const city = page.getByRole('textbox', { name:'Şehir', exact:true });
      await city.fill('Bursa');
      await one('.filter-draft-note').waitFor();
      releaseSearch();
      assert.equal(await (await pending).finished(), null);
      await title.waitFor();
      assert.equal(await city.inputValue(), 'Bursa');
      await page.keyboard.press('Escape');
      await one('.filter-sheet').waitFor({ state:'detached' });
      assert.equal(params().get('city'), 'İstanbul');
      assert.equal(params().get('q'), 'Ege');
      await button.click();
      assert.equal(await city.inputValue(), 'İstanbul');
      await city.fill('Bursa');
      const updated = page.waitForResponse(res => {
        const u = new URL(res.url());
        return u.searchParams.get('q') === 'Ege' && u.searchParams.get('city') === 'Bursa';
      });
      await page.getByRole('button', { name:'Uygula', exact:true }).click();
      assert.equal(await (await updated).finished(), null);
      await page.waitForURL(u => u.searchParams.get('city') === 'Bursa' && u.searchParams.get('q') === 'Ege');
      checks.push('debounced-response-during-draft');
    }
    if (!customer) {
      if (!mobile) {
        await button.click();
        assert.equal(await page.locator('#job-assignee').count(), 0);
        const customerFilter = one('#job-customer');
        await customerFilter.fill('Ege');
        await page.locator('.servora-ant-select-item-option:visible').filter({ hasText: 'Ege' }).first().waitFor();
        await customerFilter.press('Escape');
        await button.click();
        await one('.job-search-submit').click();
        assert(!params().has('customerId'));
        checks.push('customer-text-without-selection');
      }
      await page.goto(base + 'jobs?followUp=only&priority=high');
      await title.waitFor();
      if (mobile) await button.click();
      assert.match(await one(mobile ? '.filter-sheet-actions' : '.filter-reset').innerText(), /Aktif işlere dön/);
      const all = firstPage();
      await one(mobile ? '.filter-sheet-actions .secondary-button' : '.filter-reset').click();
      assert.equal(await (await all).finished(), null);
      await page.waitForURL(u => !u.search);
      checks.push('follow-up-reset');
      await page.goto(base + 'jobs?overdue=true&type=GENERAL_TASK&priority=normal');
      await title.waitFor();
      if (mobile) await button.click();
      const reset = one(mobile ? '.filter-sheet-actions .secondary-button' : '.filter-reset');
      assert.match(await one(mobile ? '.filter-sheet-actions' : '.filter-reset').innerText(), /Aktif işlere dön/);
      if (mobile) await hit(one('.filter-sheet-header button'));
      await hit(reset);
      if (mobile && mode.height >= 800 && mode.textScale === 100) {
        const cancel = await one('.filter-sheet-header button').boundingBox();
        const panel = await one('.filter-sheet').boundingBox();
        assert(cancel.y >= panel.y && cancel.y + cancel.height <= panel.y + panel.height, 'Clipped dismissal');
      }
      if (mode.saveShots) await shot('-reset');
      const active = firstPage();
      await reset.click();
      assert.equal(await (await active).finished(), null);
      await page.waitForURL(u => !u.search);
    }
    if (mode.name === 'phone-390' || mode.name === 'desktop-1440') {
      await page.goto(url);
      await title.waitFor();
      await input.fill('Deneme');
      if (!customer) await input.press('Enter');
      const retry = page.getByRole('button', { name: 'Tekrar dene', exact: true });
      await retry.waitFor();
      assert.equal(await title.count(), 0);
      await retry.click();
      await page.getByText('“Deneme” için sonuç yok').first().waitFor();
      assert.equal(retries.length, 2);
      assert.equal(retries[0], retries[1]);
      assert.equal(params().get('q'), 'Deneme');
      assert.equal(await input.inputValue(), 'Deneme');
      if (mobile) {
        await page.goto(url + (customer ? '&customerType=clinic' : '&dueAfter=2026-11-01'));
        await title.waitFor();
        const extra = page.getByRole('button', { name: '2 diğer filtre' });
        await hit(extra);
        await extra.click();
        await one('.filter-sheet').waitFor();
        await page.keyboard.press('Shift+Tab');
        assert(await focus(one('.filter-sheet-actions .primary-button')));
        await page.keyboard.press('Tab');
        assert(await focus(one('.filter-sheet-header button')));
        await page.keyboard.press('Escape');
      }
    }
    assert.deepEqual(errors, []);
    runs.push({ id, targets, retries, checks });
    console.log('PASS', id);
  } catch (e) {
    failures.push({ id, message:e.message, stack:e.stack, errors });
    await page.screenshot({ path:resolve(out,id+'-failure.png') });
    console.log('FAIL', id, e.message.slice(0,190), e.stack.split('p06-acceptance.mjs:')[1]?.slice(0,8));
  } finally { releaseSearch(); await page.close(); }
}
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const mode of MODES) {
        if (engine === webkit && !mode.saveShots) continue;
        for (const customer of [true,false]) await check(browser,mode,customer);
      }
    } finally { await browser.close(); }
  }
} finally { await server.httpServer.close(); }
await writeFile(resolve(out,'results.json'),JSON.stringify({ runs, failures },null,2));
assert.deepEqual(failures, []);
