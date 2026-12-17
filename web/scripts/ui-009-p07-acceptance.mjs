// Built frontend, synthetic API only. Run after npm run build.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';
import { MODES } from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P07_OUT || '.ui-evidence/p07');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const runs = [], failures = [];
async function check(browser, mode, path) {
  const id = [browser.browserType().name(), mode.name, path.split('/').pop()].join('-');
  const page = await browser.newPage({ viewport: mode, locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
    serviceWorkers: 'block', reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference' });
  const errors = [], targets = [], cases = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(scale => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = scale + '%'; });
  }, mode.textScale);
  const jobs = path === 'jobs', customer = path === 'customers', staff = path === 'staff';
  const api = createApi({ role: jobs ? 'STAFF' : staff ? 'ADMIN' : 'MANAGER',
    row: jobs ? 'R11' : staff ? 'R26' : customer ? 'R37' : 'R14', state: 'populated' });
  let options = 0, main = 0, reports = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  const fail = (status = 503) => ({ status, json: { code: status === 403 ? 'FORBIDDEN' : 'UNAVAILABLE', error: 'Synthetic' } });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (!req.url().startsWith(base)) return route.abort();
    const { pathname, searchParams } = url;
    if (!pathname.startsWith('/api/')) return route.continue();
    let res = structuredClone(api(req.method(), pathname, searchParams, req));
    if (pathname === '/api/customers') {
      if (++main === 1) await held;
      if (searchParams.get('city') === 'Bursa') res = fail(403);
      else if (searchParams.has('city')) {
        const row = api('GET', pathname, new URLSearchParams()).json.items[0];
        res.json = { items: [row], total: 1, offset: 0, limit: 6 };
      } else res.json = { items: [], total: 0, offset: 0, limit: 6 };
    }
    if (pathname === '/api/staff') {
      if (customer && ++options === 1) res = fail();
      if (staff) res = { status: 200, json: [] };
    }
    if (pathname === '/api/job-cards') res.json = { items: [], total: 0, offset: 0, limit: 25 };
    if (pathname.endsWith('/operations-report')) {
      ++reports;
      if (reports === 2) res = fail();
      if (reports === 3) await held;
      if (reports === 4) res = fail(403);
    }
    return route.fulfill({ status: res?.status ?? 500, json: res?.json ?? {} });
  });
  const first = selector => page.locator(selector).first();
  const heading = name => page.getByRole('heading', {name, exact:true}).first().waitFor();
  async function record(label, button) {
    await page.evaluate(async () => { await document.fonts.ready; });
    if (button) {
      const m = await button.evaluate((node, min) => {
        node.scrollIntoView({block:'center', behavior:'instant'});
        const rect = node.getBoundingClientRect(), d = min / 2 - 1;
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        const hits = Array.from({length:8}, (_,i) => [d * Math.cos(Math.PI*i/4),d * Math.sin(Math.PI*i/4)]);
        return { width:rect.width, height:rect.height, min,
          hits:[[0,0], ...hits].filter(([a,b]) => node.contains(document.elementFromPoint(x+a,y+b))).length };
      }, mode.textScale * 44 / 100);
      assert(m.width >= m.min && m.height >= m.min && m.hits === 9, label + JSON.stringify(m));
      targets.push({label,...m});
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),mode.width,label);
    if (mode.saveShots) await page.screenshot({path:resolve(out,id+'-'+label+'.png'),animations:'disabled'});
    cases.push(label);
  }
  try {
    await page.goto(base+path+(customer?'?city=İstanbul':jobs?'?q=Titanyum&priority=high':''));
    if (customer) {
      await first('[data-servora-loading-skeleton]').waitFor();
      assert.equal(await page.locator('.servora-empty-state').count(),0);
      await record('loading');
      release();
      await first('.customer-list-card').waitFor();
      const retry = first('.customer-options-warning button');
      await retry.waitFor();
      await record('partial',retry);
      await retry.press('Enter');
      await retry.waitFor({state:'detached'});
      assert.equal(main,1);
      assert.equal(options,2);
      assert.equal(new URL(page.url()).searchParams.get('city'),'İstanbul');
      assert.equal(await page.evaluate(()=>document.activeElement.id || document.activeElement.className),
        mode.width < 1024 ? await first('.filter-sheet-trigger').getAttribute('class') : 'customer-staff');
      await first('[data-filter-remove=city]').click();
      await heading('Aktif veya aday müşteri yok');
      await record('scope');
      await page.goto(base+'customers?city=Bursa');
      await heading('Bu alana erişim yetkiniz yok');
      assert.equal(await page.locator('.filter-region,.customer-list-card,.customer-pagination,.page-create-action').count(),0);
      await record('denied');
    } else if (jobs) {
      await heading('“Titanyum” için sonuç yok');
      const search = first('#job-search');
      await search.fill('Seramik');
      await heading('“Seramik” için sonuç yok');
      const edit = first('.empty-list-actions .primary-button');
      await record('edit',edit);
      await edit.press('Enter');
      if (mode.width < 1024) {
        await first('.filter-sheet').waitFor();
        await page.keyboard.press('Escape');
        await first('.filter-sheet').waitFor({state:'detached'});
      } else await first('#job-advanced').waitFor();
      const clear = first('.empty-list-actions .secondary-button');
      await record('clear',clear);
      await clear.press('Enter');
      await heading('Seçilen filtrelere uygun iş yok');
      assert.equal(await search.inputValue(),'');
      assert.equal(new URL(page.url()).search,'?priority=high');
      await page.goto(base+'jobs?overdue=true');
      await heading('Geciken işiniz yok');
      await record('overdue',first('.servora-empty-state a'));
    } else if (staff) {
      await heading('Aktif personel profili yok');
      await page.getByRole('button',{name:'Pasif',exact:true}).click();
      await heading('Pasif personel profili yok');
      await page.getByRole('button',{name:'Tümü',exact:true}).click();
      await heading('Personel profili yok');
      await record('all');
    } else {
      await heading('Güncel değerlendirme');
      const button = first('.intervention-report-period button');
      const clock = first('.intervention-report-period time');
      const initial = await clock.getAttribute('datetime');
      await button.click();
      await heading('Son doğrulanan durum');
      await record('stale',button);
      await button.click();
      await page.getByText('Tekrar deneniyor…').waitFor();
      assert.equal(await first('.intervention-report-warning time').getAttribute('datetime'),initial);
      assert(await button.isDisabled());
      await record('retry');
      release();
      await heading('Güncel değerlendirme');
      assert.equal(await page.locator('.intervention-report-warning').count(),0);
      await button.click();
      await page.getByText('Bu rapora erişim yetkiniz yok.').waitFor();
      assert.equal(await page.locator('.intervention-report-period,.intervention-report-metric').count(),0);
      assert.equal(reports,4);
    }
    if (jobs || customer) {
      const q = 'İ'.repeat(160);
      await page.goto(base+path+'?q='+encodeURIComponent(q));
      await heading('“'+q+'” için sonuç yok');
      const wrap = await first('.servora-empty-state__description h2').evaluate(e => ({
        style:getComputedStyle(e).overflowWrap, fits:e.scrollWidth <= e.clientWidth+1,
      }));
      assert.deepEqual(wrap,{style:'anywhere',fits:true});
      await record('long');
    }
    assert.deepEqual(errors,[]);
    runs.push({id,targets,cases});
    console.log('PASS',id);
  } catch (e) {
    failures.push({id,message:e.message,errors});
    console.log('FAIL',id,e.message.slice(0,180));
    await page.screenshot({path:resolve(out,id+'-failure.png')});
  } finally { release(); await page.close(); }
}
try {
  for (const engine of [chromium,webkit]) {
    const browser = await engine.launch();
    try {
      for (const mode of MODES) {
        if (engine === webkit && !mode.saveShots) continue;
        for (const path of ['customers','jobs','staff','reports/interventions']) await check(browser,mode,path);
      }
    } finally { await browser.close(); }
  }
} finally { await server.httpServer.close(); }
await writeFile(resolve(out,'results.json'),JSON.stringify({runs,failures},null,2));
assert.deepEqual(failures,[]);
