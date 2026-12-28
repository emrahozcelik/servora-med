/** Run against the built web app. Uses the synthetic S3-B entity and request fixtures. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK, AUDIT_ENTITY_IDS as ids } from './ui-009-s3b-fixtures.mjs';
import { MODES } from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P03_OUT || '.ui-evidence/p03');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const results = [];
const center = 'jobs/interventions';
const cases = [
  ['contact', 'ADMIN', 'R40', 'customers/' + ids.CUSTOMER_1 + '/contacts/' + ids.CONTACT_1, '#contact-name'],
  ['staff', 'STAFF', 'R22.3-S', 'jobs/50000000-0000-4000-8000-000000000503', '[data-job-detail-section="lifecycle"]'],
  ['report', 'MANAGER', 'R32', 'reports/deliveries', '.report-presets'],
  ['center', 'MANAGER', 'R14', center, '[data-intervention-card] [data-return-target]'],
  ['job', 'MANAGER', 'R14', center, '[data-manager-recovery-trigger]'],
];

function availableSlots(method, path, _params, request) {
  if (method === 'POST' && path === '/api/job-cards/available-slots') {
    const { expectedJobVersion } = request.postDataJSON();
    return { status: 200, json: { slots: [], jobVersion: expectedJobVersion } };
  }
}

async function exercise(mode, [key, role, row, path, target]) {
  const id = mode.name + '-' + key;
  console.log(id);
  const page = await browser.newPage({
    viewport: { width: mode.width, height: mode.height }, timezoneId: 'Europe/Istanbul', locale: 'tr-TR',
    reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference', serviceWorkers: 'block',
  });
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(scale => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
    if (scale !== 100) document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = scale + '%';
    });
  }, mode.textScale);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const api = createApi({ role, state: key === 'staff' ? 'in-progress' : 'populated', row, caseHandler: availableSlots });
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!request.url().startsWith(base)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const reply = api(request.method(), url.pathname, url.searchParams, request);
    // S3-B models a job without an existing conversation.
    const noConversation = request.method() === 'GET' && url.pathname.startsWith('/api/messaging/conversations/job/')
      && reply?.status === 404 && reply.json.code === 'NOT_FOUND';
    if (!reply || (reply.status >= 400 && !noConversation)) errors.push(request.method() + ' ' + url.pathname);
    return route.fulfill({ status: reply?.status ?? 500, json: reply?.json ?? {} });
  });
  await page.goto(base + path);
  const card = page.locator('[data-intervention-card] [data-return-target]').first();
  let jobId;
  if (key === 'job') {
    jobId = await card.getAttribute('data-return-target');
    await card.click();
  }
  await page.locator(target).first().waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  const compact = mode.width < 1024;
  const back = page.locator(compact ? '.route-return-link' : '.route-context-control');
  const metrics = await page.evaluate(selector => {
    const mark = document.querySelector(selector).getBoundingClientRect();
    const title = document.querySelector('.mobile-shell-title') ?? document.querySelector('.page-header-title');
    // Source Sans ink can extend below the line box of an unclipped H1.
    // Check the painted range against its actual clipping ancestors.
    const text = document.createRange();
    text.selectNodeContents(title);
    const ink = text.getBoundingClientRect();
    let visible = ink.width > 0 && ink.left >= -1 && ink.right <= innerWidth + 1;
    for (let el = title; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.overflowY !== 'visible' && (ink.top < rect.top - 1 || ink.bottom > rect.bottom + 1)) visible = false;
      if (style.overflowX !== 'visible' && (ink.left < rect.left - 1 || ink.right > rect.right + 1)) visible = false;
    }
    const nav = document.querySelector('.report-nav');
    const controls = [...document.querySelectorAll('.report-nav a, .route-return-link, .route-context-control')]
      .filter(el => el.getClientRects().length > 0);
    const targets = controls.map(el => {
      const box = el.getBoundingClientRect();
      return [Math.round(box.width), Math.round(box.height)];
    });
    const item = nav?.querySelector('[aria-current=page]')?.getBoundingClientRect();
    const bounds = nav?.getBoundingClientRect();
    return {
      h1: document.querySelectorAll('h1').length,
      targets,
      titleSize: [title.scrollWidth, title.clientWidth, title.scrollHeight, title.clientHeight],
      titleFits: visible && title.scrollWidth <= title.clientWidth + 1,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      currentFits: !item || (item.left >= bounds.left - 1 && item.right <= bounds.right + 1),
      top: Math.round(mark.top), bottom: Math.round(mark.bottom),
      bottomLimit: document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect().top ?? innerHeight,
    };
  }, target);
  await page.screenshot({ path: resolve(out, id + '.png') });
  assert(metrics.h1 === 1 && metrics.titleFits && !metrics.overflow && metrics.currentFits, JSON.stringify(metrics));
  for (const [width, height] of metrics.targets) {
    const minimum = 44 * mode.textScale / 100;
    assert(width >= minimum && height >= minimum, id + ' ' + width + 'x' + height);
  }
  if (compact) {
    assert.equal(await page.locator('.route-return-link:visible').count(), 1);
    assert.equal(await page.locator('.route-breadcrumb:visible').count(), 0);
  }
  if (key === 'contact') {
    if (mode.name === 'text-200') {
      // Stress an unbroken record name, then check both sticky transitions.
      const title = page.locator('.mobile-shell-title');
      const original = await title.innerText();
      await title.evaluate(el => { el.textContent = 'W'.repeat(118); });
      await page.waitForFunction(() => document.querySelector('.mobile-top-bar[data-tall]'));
      assert(await title.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
        getComputedStyle(el.closest('header')).position !== 'sticky'));
      await page.locator('#contact-name').focus();
      await page.waitForFunction(() => {
        const input = document.querySelector('#contact-name').getBoundingClientRect();
        const bar = document.querySelector('.mobile-top-bar').getBoundingClientRect();
        return input.top > Math.max(0, bar.bottom) &&
          input.bottom < document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top;
      });
      await title.evaluate((el, value) => { el.textContent = value; }, original);
      await page.waitForFunction(() => !document.querySelector('.mobile-top-bar[data-tall]'));
    }
    const badge = page.locator('.record-status:visible');
    assert.equal(await badge.count(), 1);
    assert(await badge.evaluate((el, mobile) => !!el.closest(mobile ? '.contact-fields-heading' : '.page-header'), compact));
    assert.equal(await page.locator('.page-header-eyebrow').count(), 0);
    if (mode.name === 'phone-390') {
      const save = await page.getByRole('button', { name: 'Bilgileri kaydet' }).boundingBox();
      assert(save.y + save.height <= metrics.bottomLimit);
    }
  }
  if (compact && ['staff', 'job', 'contact'].includes(key)) {
    assert((await back.boundingBox()).height >= 44 * mode.textScale / 100);
  }
  if (key === 'staff' && compact) assert.equal(await back.getAttribute('aria-label'), 'İşlerime dön');
  if (key === 'center' && mode.name === 'phone-390') {
    assert(metrics.bottom <= metrics.bottomLimit);
    assert.equal(await page.locator('.horizontal-control-scroll').count(), 2);
    const analysis = await page.locator('.intervention-center-report-link').boundingBox();
    const link = await back.boundingBox();
    assert(Math.abs(link.y - analysis.y) < 6);
  }
  if (key === 'job') {
    assert.equal(await back.getAttribute('href'), '/' + center);
    assert.equal(await back.evaluate(el => el.getAttribute('aria-label') ?? el.textContent), 'Müdahale Merkezine dön');
    if (mode.name === 'phone-390') {
      await page.reload();
      await page.locator(target).waitFor();
      assert.equal(await back.getAttribute('href'), '/' + center);
    }
    await back.click();
    await page.waitForFunction(value => document.activeElement?.dataset.returnTarget === value, jobId);
  }
  if (key === 'report') {
    assert.equal(await page.locator('.page-header + .report-sections .report-nav a').count(), 7);
    const active = page.locator('.report-nav a[aria-current=page]');
    assert.equal(await active.innerText(), 'Teslimler');
    assert.match(await page.locator('.report-nav a').first().getAttribute('href'), /from=2026-10-30&to=2026-11-05/);
    if (mode.name === 'phone-390') {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.waitForFunction(() => {
        const nav = document.querySelector('.report-nav');
        const item = nav.querySelector('[aria-current=page]').getBoundingClientRect();
        const bounds = nav.getBoundingClientRect();
        return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
      });
    }
    await active.focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').innerText(), 'Onaylar');
    await page.keyboard.press('Shift+Tab');
    assert(await active.evaluate(el => el === document.activeElement));
    if (mode.name === 'phone-390') {
      const nav = page.locator('.report-nav');
      await page.locator('.route-return-link').focus();
      await nav.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      await page.locator('.report-sections [data-overflow-start=true][data-overflow-end=false]').waitFor();
      const prior = await nav.evaluate(el => el.scrollLeft);
      await page.setViewportSize({ width: 340, height: 800 });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const after = await nav.evaluate(el => ({ left: el.scrollLeft, max: el.scrollWidth - el.clientWidth }));
      assert(Math.abs(after.left - Math.min(prior, after.max)) < 2, 'Manual report scroll was lost');
      assert(await back.evaluate(el => el === document.activeElement));
    }
  }
  await page.close();
  assert.deepEqual(errors, []);
  results.push({ id, ...metrics });
}

try {
  for (const mode of MODES) {
    for (const test of cases) await exercise(mode, test);
  }
  await writeFile(resolve(out, 'measurements.json'), JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser.close();
  await server.close();
}
