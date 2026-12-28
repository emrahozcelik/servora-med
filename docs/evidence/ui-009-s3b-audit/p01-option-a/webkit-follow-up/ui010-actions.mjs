import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildUser, createApi, FIXED_CLOCK } from '../../../../../web/scripts/ui-009-s3b-fixtures.mjs';

// Run from web/ with OUT set. App, JobDetail, F40 and CSS are real; the
// transport emits deterministic SSE and canonical reads from synthetic data.
assert.ok(process.env.OUT, 'Set OUT to an evidence output directory');
const out = resolve(process.env.OUT);
mkdirSync(out, { recursive: true });
const require = createRequire(resolve('package.json'));
const { chromium, webkit } = require('playwright');
const { createServer: createViteServer } = await import(require.resolve('vite'));
const job = '50000000-0000-4000-8000-000000000501';
const detail = `/api/job-cards/${job}`;
const entryPath = '/__p01-ui010-evidence.tsx';
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from '/src/App';
import { ServoraAntProvider } from '/src/ui/antd/ServoraAntProvider';
import '@fontsource-variable/source-sans-3';
import '/src/styles.css';
createRoot(document.getElementById('root')).render(
  <ServoraAntProvider><BrowserRouter><App initialUser={${JSON.stringify(buildUser('ADMIN'))}} /></BrowserRouter></ServoraAntProvider>
);`;
const vite = await createViteServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  plugins: [{
    name: 'ui-010-action-evidence',
    resolveId(id) { if (id === entryPath) return resolve('.' + entryPath); },
    load(id) { if (id === resolve('.' + entryPath)) return entry; },
  }],
  server: { host: '127.0.0.1', middlewareMode: true, hmr: false, ws: false },
});
const server = createServer(async (request, response) => {
  if (request.url === `/jobs/${job}`) {
    response.setHeader('Content-Type', 'text/html;charset=utf-8');
    response.end(await vite.transformIndexHtml(request.url,
      `<!doctype html><html lang="tr"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="${entryPath}"></script></html>`));
  } else {
    vite.middlewares(request, response);
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/jobs/${job}`;

async function viaKeyboard(page, target, start, key) {
  await start.focus();
  for (let step = 1; step <= 100; step += 1) {
    await page.keyboard.press(key);
    if (await target.evaluate((element) => element === document.activeElement)) return step;
  }
  throw new Error('Target was not reached by keyboard');
}

async function checkGeometry(target) {
  return target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const dialog = element.closest('[role="dialog"]');
    const top = dialog?.getBoundingClientRect().top
      ?? document.querySelector('.mobile-top-bar').getBoundingClientRect().bottom;
    const bottom = dialog?.getBoundingClientRect().bottom
      ?? document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top;
    const hit = [rect.top + 4, (rect.top + rect.bottom) / 2, rect.bottom - 4]
      .every((y) => element.contains(document.elementFromPoint((rect.left + rect.right) / 2, y)));
    const focus = element === document.activeElement && element.matches(':focus-visible');
    return {
      clear: rect.top >= top - 1 && rect.bottom <= bottom + 1
        && rect.left >= 0 && rect.right <= innerWidth,
      hit, focus, top, bottom, rect: { top: rect.top, bottom: rect.bottom },
      scrollY, dialog: Boolean(dialog), font: getComputedStyle(document.documentElement).fontSize,
    };
  });
}

async function run(engine, viewport, textScale) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce', hasTouch: true });
    page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => console.error(error));
    page.on('console', (message) => { if (message.type() === 'error') console.error(message.text()); });
    await page.clock.setFixedTime(new Date(FIXED_CLOCK));
    await page.addInitScript((scale) => {
      if (scale) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%'; });
      window.EventSource = class extends EventTarget {
        constructor() {
          super();
          window.auditEvents = this;
          queueMicrotask(() => this.dispatchEvent(new Event('open')));
        }
        close() {}
      };
    }, textScale);
    const key = engine === webkit ? 'Alt+Tab' : 'Tab';
    const reverseKey = engine === webkit ? 'Alt+Shift+Tab' : 'Shift+Tab';
    const observations = { engine: engine.name(), version: browser.version(), viewport, textScale };
    const capture = async (name) => page.screenshot({
      path: resolve(out, `${engine.name()}-${viewport.width}x${viewport.height}-${textScale || 100}-${name}.png`),
      animations: 'disabled',
    });
    const fixture = createApi({
      role: 'ADMIN', state: 'recovery-offer-proposal', row: 'F40-A-r22',
      caseHandler(method, path, _searchParams, request) {
        if (method === 'POST' && path === '/api/job-cards/available-slots') {
          return { status: 200, json: { slots: [], jobVersion: request.postDataJSON().expectedJobVersion } };
        }
      },
    });
    let version = 0;
    let failNext = false;
    const unexpected = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      let value = fixture(request.method(), url.pathname, url.searchParams, request);
      if (url.pathname === detail && failNext) {
        failNext = false;
        value = { status: 503, json: { error: 'Fixture read failed', code: 'SERVICE_UNAVAILABLE' } };
      } else if (url.pathname === detail) {
        value = { ...value, json: { ...value.json, version: value.json.version + version } };
      }
      if (!value?.status) {
        unexpected.push([request.method(), url.pathname]);
        await route.fulfill({ status: 501, json: { error: 'Unexpected fixture API' } });
      } else {
        await route.fulfill({ status: value.status, json: value.json });
      }
    });
    const change = async () => {
      version += 1;
      await page.evaluate(({ job, version }) => window.auditEvents.dispatchEvent(new MessageEvent('servora.change', {
        data: JSON.stringify({
          id: String(version), type: 'job.updated', entity: { type: 'job-card', id: job },
          resourceKeys: [`job-detail:${job}`], occurredAt: new Date().toISOString(),
        }),
      })), { job, version });
    };
    const ready = page.locator('[data-job-detail="true"]');
    const refreshed = page.locator('[data-job-detail-realtime-refreshed="true"]');
    const failed = page.locator('[data-job-detail-realtime-stale="failed"]');
    const form = page.locator('[data-manager-recovery-form="true"]');
    const trigger = page.locator('[data-manager-recovery-trigger="true"]');
    const retry = failed.getByRole('button', { name: 'Tekrar dene' });
    const reload = form.getByRole('button', { name: 'En güncel bilgileri yükle' });
    const submit = form.locator('[data-recovery-submit="true"]');

    await page.goto(address);
    try {
      await ready.waitFor();
    } catch (error) {
      await capture('blocked');
      throw new Error(`${engine.name()} ${viewport.height}: ${await page.locator('body').innerText()}`, { cause: error });
    }
    await page.waitForFunction(() => Boolean(window.auditEvents));
    await page.evaluate(() => document.fonts.ready);
    await change();
    await refreshed.waitFor();
    assert.match(await refreshed.innerText(), /Güncel bilgiler yüklendi/);
    await refreshed.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await capture('refreshed');

    failNext = true;
    await change();
    await retry.waitFor();
    assert.match(await failed.innerText(), /Güncel bilgiler yüklenemedi/);
    observations.retryTabs = await viaKeyboard(page, retry, page.locator('.shell-notification-trigger'), key);
    observations.retry = await checkGeometry(retry);
    assert.ok(observations.retry.clear && observations.retry.hit && observations.retry.focus, JSON.stringify(observations.retry));
    await capture('retry');
    await page.keyboard.press('Enter');
    await failed.waitFor({ state: 'hidden' });
    await refreshed.waitFor();

    await trigger.click();
    const selected = form.locator('input[value="REJECT_CHANGE_REQUEST"]');
    await selected.check();
    const note = 'Kalıcı sentetik klavye kanıtı.';
    const reason = form.locator('textarea[name="rejectNote"]');
    await reason.fill(note);
    await change();
    await reload.waitFor();
    assert.equal(await reason.inputValue(), note);
    const documentY = await page.evaluate(() => scrollY);
    observations.reloadTabs = await viaKeyboard(page, reload, page.getByRole('dialog').getByRole('button', { name: 'Formu kapat' }), key);
    observations.reload = await checkGeometry(reload);
    assert.ok(observations.reload.dialog && observations.reload.clear && observations.reload.hit && observations.reload.focus, JSON.stringify(observations.reload));
    assert.equal(observations.reload.scrollY, documentY, 'Drawer keyboard scrolling must stay inside the dialog');
    await capture('drawer-reload');
    await page.keyboard.press('Enter');
    await form.locator('[data-recovery-adopted="true"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('[data-recovery-submit="true"]'));
    await page.keyboard.press(reverseKey);
    await page.keyboard.press(key);
    observations.submit = await checkGeometry(submit);
    assert.ok(observations.submit.dialog && observations.submit.clear && observations.submit.hit && observations.submit.focus, JSON.stringify(observations.submit));
    assert.equal(await reason.inputValue(), note);
    assert.equal(observations.submit.scrollY, documentY);
    await capture('drawer-submit');

    assert.deepEqual(unexpected, []);
    return observations;
  } finally {
    await browser.close();
  }
}

const results = [];
try {
  for (const engine of [chromium, webkit]) {
    for (const [height, scale] of [[844, 0], [540, 200]]) {
      results.push(await run(engine, { width: 390, height }, scale));
    }
  }
  writeFileSync(resolve(out, 'ui010-actions.json'), JSON.stringify(results, null, 2) + '\n');
} finally {
  await vite.close();
  await new Promise((done) => server.close(done));
}
