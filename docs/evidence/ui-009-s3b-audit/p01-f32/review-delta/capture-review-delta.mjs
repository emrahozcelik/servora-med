/**
 * F32 review findings. Run against a separately built Vite dist.
 * F32_WEB_ROOT=/path/to/web F32_OUT=/path/to/results node capture-review-delta.mjs
 * Set F32_SHA to the exact source commit when using an extracted git archive.
 * A failing source still writes its measurements and exits with status 1.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const webRoot = resolve(process.env.F32_WEB_ROOT || resolve(process.cwd(), 'web'));
const outDir = resolve(process.env.F32_OUT || '/tmp/f32-acceptance');
const enginesRequested = (process.env.F32_ENGINES || 'chromium,webkit')
  .split(',')
  .map((v) => v.trim())
  .filter(Boolean);

const require = createRequire(resolve(webRoot, 'package.json'));
const { chromium, webkit } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const { createApi, FIXED_CLOCK } = await import(resolve(webRoot, 'scripts/ui-009-s3b-fixtures.mjs'));

const WEEKLY_JOB_ID = '50000000-0000-4000-8000-000000000505';

function resolveGitSha(cwd) {
  if (process.env.F32_SHA) return process.env.F32_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

const sourceSha = resolveGitSha(webRoot);
assert.match(sourceSha, /^[a-f0-9]{40}$/, 'Capture requires a full source commit SHA');

async function openWeeklyPage(browser, baseUrl, { width, height, textScale = 100, cdpFontSize = null }) {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: width < 1024,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));

  if (cdpFontSize) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setFontSizes', {
      fontSizes: { standard: cdpFontSize, fixed: cdpFontSize },
    });
  }

  await page.addInitScript((scale) => {
    if (scale === 200) {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = '200%';
      });
    }
    Object.defineProperty(window, 'EventSource', { value: undefined });
  }, textScale);

  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  const api = createApi({ role: 'STAFF', state: 'in-progress', row: 'D2-F32' });
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const value = api(req.method(), url.pathname, url.searchParams, req);
    if (!value?.status) {
      return route.fulfill({ status: 200, json: { items: [], total: 0, limit: 25, offset: 0 } });
    }
    return route.fulfill({ status: value.status, json: value.json });
  });

  await page.goto(`${baseUrl}/jobs/${WEEKLY_JOB_ID}`);
  await page.locator('[data-weekly-report-detail="true"] [data-weekly-editor-actions="true"]').waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(40);
  return { page, pageErrors };
}

const cases = [
  { width: 390, height: 541, textScale: 100 },
  { width: 390, height: 700, textScale: 200 },
  { width: 720, height: 844, textScale: 200 },
  { width: 800, height: 844, textScale: 200 },
];
const frames = (page) => page.evaluate(async () => {
  let previous = NaN;
  let unchanged = 0;
  for (let frame = 0; frame < 60 && unchanged < 3; frame += 1) {
    await new Promise(requestAnimationFrame);
    unchanged = window.scrollY === previous ? unchanged + 1 : 0;
    previous = window.scrollY;
  }
  if (unchanged < 3) throw new Error('Scroll did not settle in 60 animation frames');
});
const focusSample = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const rect = el.getBoundingClientRect();
  const rectOf = (selector) => {
    const node = document.querySelector(selector);
    return node && { rect: node.getBoundingClientRect().toJSON(), position: getComputedStyle(node).position };
  };
  const root = document.documentElement;
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  return {
    id: el.id, tag: el.tagName, label: el.textContent?.trim().slice(0, 50), focusVisible: el.matches(':focus-visible'),
    centerHit: Boolean(hit && el.contains(hit)), hitId: hit?.closest('.mobile-top-bar,.mobile-bottom-nav,.weekly-editor-actions')?.className ?? hit?.id ?? null,
    rect: rect.toJSON(), bar: rectOf('.weekly-editor-actions'), topBar: rectOf('.mobile-top-bar'),
    bottomNav: rectOf('.mobile-bottom-nav'), y: window.scrollY,
    scrollPaddingBottom: getComputedStyle(root).scrollPaddingBottom, scrollMarginBottom: getComputedStyle(el).scrollMarginBottom,
  };
});
async function runEditor(page, engine, spec) {
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  const backwards = engine === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  const areas = await page.locator('.weekly-report-editor textarea').evaluateAll((nodes) => nodes.map((node) => node.id));
  assert.equal(areas.length, 8);
  await page.locator('#' + areas[0]).focus();
  await frames(page);
  const initial = await focusSample(page);
  const steps = [];
  for (let i = 0; i < areas.length + 3; i += 1) {
    await page.keyboard.press(tab);
    await frames(page);
    const sample = await focusSample(page);
    steps.push(sample);
    if (sample.id === 'weekly-supportNeeded') {
      await page.screenshot({ path: resolve(outDir, `${engine}-${spec.width}x${spec.height}-support.png`), animations: 'disabled' });
    }
  }
  const reverse = [];
  for (let i = 0; i < steps.length; i += 1) {
    await page.keyboard.press(backwards);
    await frames(page);
    reverse.push(await focusSample(page));
  }
  assert.deepEqual(steps.slice(0, areas.length - 1).map((s) => s.id), areas.slice(1));
  assert.deepEqual(reverse.filter((s) => areas.includes(s.id)).map((s) => s.id), areas.slice().reverse());
  const forwardFields = steps.filter((step) => areas.includes(step.id));
  const reverseFields = reverse.filter((step) => areas.includes(step.id));
  const isAction = (step) => step.tag === 'BUTTON' && /^(Taslağı kaydet|Kontrole gönder)$/.test(step.label);
  const actions = [steps.filter(isAction), reverse.filter(isAction)];
  const fieldVisible = (sample) => {
    const top = sample.topBar?.rect.bottom ?? 0;
    const bottom = Math.min(sample.bottomNav?.rect.top ?? spec.height,
      sample.bar.position === 'sticky' ? sample.bar.rect.top : spec.height);
    return sample.centerHit && sample.focusVisible && sample.rect.top >= top - 1 && sample.rect.bottom <= bottom + 1;
  };
  const counts = {
    forwardCenterMiss: forwardFields.filter((step) => !step.centerHit).length,
    reverseCenterMiss: reverseFields.filter((step) => !step.centerHit).length,
    fieldVisibilityFailures: [...forwardFields, ...reverseFields].filter((step) => !fieldVisible(step)).length,
    actionsPassed: actions.every((direction) => direction.length === 2
      && direction.every((step) => step.centerHit && step.focusVisible)),
  };
  return { spec, engine, initial, steps, reverse, counts, pass: !counts.fieldVisibilityFailures && counts.actionsPassed };
}

function placement(page, width, height) {
  return page.evaluate(({ width, height }) => {
    const bar = document.querySelector('.weekly-editor-actions');
    const root = document.documentElement;
    return {
      width,
      height,
      desktopShell: document.querySelector('.authenticated-shell').classList.contains('authenticated-shell--desktop'),
      desktopMedia: matchMedia('(min-width: 64rem)').matches,
      rootFontPx: Number.parseFloat(getComputedStyle(root).fontSize),
      inlineFont: root.style.fontSize,
      position: bar ? getComputedStyle(bar).position : 'absent',
      mode: bar?.dataset.stickyLayout ?? null,
      heightPx: bar ? Math.ceil(bar.getBoundingClientRect().height) : null,
      publishedHeight: root.style.getPropertyValue('--weekly-editor-actions-height').trim(),
      mobileTopHeight: root.style.getPropertyValue('--shell-mobile-top-height').trim(),
      mobileBottomHeight: root.style.getPropertyValue('--shell-mobile-bottom-height').trim(),
      scrollPaddingTop: getComputedStyle(root).scrollPaddingTop,
      scrollPaddingBottom: getComputedStyle(root).scrollPaddingBottom,
    };
  }, { width, height });
}

async function runResize(page, engine, defaultFont32) {
  const points = defaultFont32
    ? [[800, 844, 'sticky'], [1024, 900, 'sticky'], [2048, 960, 'desktop'], [720, 844, 'sticky']]
    : [[720, 844, 'sticky'], [1024, 900, 'desktop'], [1440, 960, 'desktop'], [720, 844, 'sticky'], [390, 540, 'static']];
  const steps = [];
  for (const [width, height, expected] of points) {
    await page.setViewportSize({ width, height });
    await frames(page);
    const actual = await placement(page, width, height);
    const desktop = expected === 'desktop';
    const mode = desktop ? 'static' : expected;
    const publishedHeight = mode === 'sticky' ? `${actual.heightPx}px` : '';
    const pass = actual.desktopShell === desktop && actual.desktopMedia === desktop
      && actual.rootFontPx === 32 && actual.inlineFont === (defaultFont32 ? '' : '200%')
      && actual.mode === mode && actual.position === mode && actual.publishedHeight === publishedHeight
      && (desktop ? !actual.mobileTopHeight && !actual.mobileBottomHeight : !!actual.mobileTopHeight && !!actual.mobileBottomHeight);
    steps.push({ expected, ...actual, pass });
    if (width === 1024) {
      await page.screenshot({ path: resolve(outDir, `${engine}-${defaultFont32 ? 'cdp32' : 'css200'}-1024.png`), animations: 'disabled' });
    }
  }
  await page.setViewportSize({ width: 720, height: 844 });
  await frames(page);
  await page.locator('.mobile-bottom-nav').getByRole('link', { name: 'İşler' }).click();
  await page.waitForURL('**/jobs');
  await frames(page);
  const route = await placement(page, 720, 844);
  const routePass = route.position === 'absent' && !route.publishedHeight
    && !!route.mobileTopHeight && !!route.mobileBottomHeight
    && route.scrollPaddingTop === '144px' && route.scrollPaddingBottom === '208px';
  return { engine, fontMode: defaultFont32 ? 'chromium-default-font-32px' : 'css-root-200%', steps, route, routePass,
    pass: steps.every((step) => step.pass) && routePass };
}

await mkdir(outDir, { recursive: true });
const app = await preview({ root: webRoot, configFile: false, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } });
const base = 'http://127.0.0.1:' + app.httpServer.address().port;
try {
  const results = [];
  const browserVersions = {};
  for (const engine of enginesRequested) {
    const browser = await (engine === 'webkit' ? webkit : chromium).launch();
    try {
      browserVersions[engine] = browser.version();
      for (const spec of cases) {
        const { page, pageErrors } = await openWeeklyPage(browser, base, spec);
        try {
          const result = await runEditor(page, engine, spec);
          results.push({ ...result, pageErrors, pass: result.pass && pageErrors.length === 0 });
        } finally {
          await page.close();
        }
      }
      const fontModes = engine === 'chromium' ? [false, true] : [false];
      for (const defaultFont32 of fontModes) {
        const { page, pageErrors } = await openWeeklyPage(browser, base, defaultFont32
          ? { width: 800, height: 844, cdpFontSize: 32 }
          : cases[2]);
        try {
          const result = await runResize(page, engine, defaultFont32);
          results.push({ ...result, pageErrors, pass: result.pass && pageErrors.length === 0 });
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
  const summary = results.map(({ engine, spec, counts, fontMode, steps, pass, routePass }) => ({
    engine, spec, counts, fontMode, pass,
    ...(fontMode && { steps: steps.map(({ width, height, desktopShell, position, mode, publishedHeight, pass }) => (
      { width, height, desktopShell, position, mode, publishedHeight, pass }
    )), routePass }),
  }));
  await writeFile(resolve(outDir, 'findings.json'), JSON.stringify({ sourceSha, browserVersions, summary, results }, null, 2) + '\n');
  console.log(JSON.stringify({ sourceSha, browserVersions, summary }, null, 2));
  if (results.some((result) => !result.pass)) process.exitCode = 1;
} finally {
  app.httpServer.close();
}
