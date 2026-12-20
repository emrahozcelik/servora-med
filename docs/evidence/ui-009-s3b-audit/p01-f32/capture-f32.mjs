/**
 * F32 (UI-009 / P-01) full cross-engine (Chromium + WebKit) acceptance harness.
 *
 * Covers:
 *   1. Core 9-screen x 2-engine matrix (forward Tab + reverse Shift+Tab on BOTH
 *      action buttons, :focus-visible, 5-point hit-test, real top-bar & bottom-nav
 *      overlap, mid-editor sticky pin G3b, programmatic scrollIntoView, primary
 *      singularity, DOM order, P-14 WorkflowSteps integrity, document overflow).
 *   2. Real Chromium browser font enlargement via CDP Page.setFontSizes (32px).
 *   3. Manager question fields, dirty state + long blocked-submit hint, save &
 *      409 conflict banner clearance.
 *   4. Sticky/static threshold boundaries on both sides (541 vs 540, 360 vs 359,
 *      720@200% vs 390@200%).
 *   5. Live resize, portrait <-> landscape rotation, sticky bar content growth,
 *      mobile -> desktop cleanup, and route navigation cleanup + Option A parity.
 *   6. Safe-area non-duplication (+34px inset) and AppShell drawer scroll lock.
 *
 * Usage:
 *   F32_OUT=/tmp/f32-after F32_PHASE=after F32_WEB_ROOT="$PWD/web" \
 *     node docs/evidence/ui-009-s3b-audit/p01-f32/capture-f32.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const webRoot = resolve(process.env.F32_WEB_ROOT || resolve(process.cwd(), 'web'));
const outDir = resolve(process.env.F32_OUT || '/tmp/f32-acceptance');
const phase = process.env.F32_PHASE || 'after';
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

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

const sourceSha = resolveGitSha(webRoot);

const CORE_VIEWPORTS = [
  { name: '390x844-100', width: 390, height: 844, textScale: 100, expectPosition: 'sticky' },
  { name: '390x844-200', width: 390, height: 844, textScale: 200, expectPosition: 'static' },
  { name: '390x664-200', width: 390, height: 664, textScale: 200, expectPosition: 'static' },
  { name: '720x844-100', width: 720, height: 844, textScale: 100, expectPosition: 'sticky' },
  { name: '720x844-200', width: 720, height: 844, textScale: 200, expectPosition: 'sticky' },
  { name: '800x844-200', width: 800, height: 844, textScale: 200, expectPosition: 'sticky' },
  { name: '390x540-100', width: 390, height: 540, textScale: 100, expectPosition: 'static' },
  { name: '390x540-200', width: 390, height: 540, textScale: 200, expectPosition: 'static' },
  { name: '320x800-100', width: 320, height: 800, textScale: 100, expectPosition: 'static' },
];

async function measureSnapshot(page) {
  return page.evaluate(() => {
    const rOf = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
    };
    const overlapY = (a, b) => {
      if (!a || !b || a.height === 0 || b.height === 0) return 0;
      return Math.max(0, Math.round((Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) * 100) / 100);
    };
    const topBar = rOf('.mobile-top-bar');
    const bottomNav = rOf('.mobile-bottom-nav');
    const barEl = document.querySelector('.weekly-editor-actions.form-actions');
    const bar = rOf('.weekly-editor-actions.form-actions');
    const barStyle = barEl ? getComputedStyle(barEl) : null;
    const rootStyle = document.documentElement.style;
    const htmlCS = getComputedStyle(document.documentElement);

    const measureEl = (el) => {
      const r = el.getBoundingClientRect();
      const midX = (r.left + r.right) / 2;
      const midY = (r.top + r.bottom) / 2;
      const pts = [
        [midX, midY],
        [midX, r.top + 6],
        [midX, r.bottom - 6],
        [r.left + 6, midY],
        [r.right - 6, midY],
      ];
      const hitPass = pts.every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && el.contains(hit));
      });
      return {
        label: (el.innerText || el.getAttribute('aria-label') || el.id || el.tagName).trim().slice(0, 60),
        disabled: Boolean(el.disabled),
        height: Math.round(r.height * 100) / 100,
        top: Math.round(r.top * 100) / 100,
        bottom: Math.round(r.bottom * 100) / 100,
        underTopBarPx: overlapY(r, topBar),
        underBottomNavPx: overlapY(r, bottomNav),
        hitPass,
        focused: document.activeElement === el,
        focusVisible: el.matches(':focus-visible'),
      };
    };

    const buttons = [...document.querySelectorAll('.weekly-editor-actions button')].map(measureEl);
    const decisionPrimaryDuplicateVisible = [
      ...document.querySelectorAll('[data-job-decision-panel="true"] .review-buttons > .primary-button'),
    ].some((el) => getComputedStyle(el).display !== 'none');
    const p14StepCount = document.querySelectorAll(
      '[data-job-detail-section="lifecycle"] .ant-steps-item, [data-job-detail-section="lifecycle"] li',
    ).length;
    const barPosition = barStyle?.position ?? 'none';
    const stickyHeight = barPosition === 'sticky' ? (bar?.height ?? 0) : 0;
    const usableBandPx = Math.round((window.innerHeight - (topBar?.height ?? 0) - (bottomNav?.height ?? 0) - stickyHeight) * 100) / 100;

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      rootFontPx: Number.parseFloat(htmlCS.fontSize) || 16,
      scrollY: Math.round(window.scrollY),
      scrollPaddingTop: htmlCS.scrollPaddingTop,
      scrollPaddingBottom: htmlCS.scrollPaddingBottom,
      shellTopVar: rootStyle.getPropertyValue('--shell-mobile-top-height').trim(),
      shellBottomVar: rootStyle.getPropertyValue('--shell-mobile-bottom-height').trim(),
      actionsHeightVar: rootStyle.getPropertyValue('--weekly-editor-actions-height').trim(),
      stickyLayoutAttr: barEl?.getAttribute('data-sticky-layout') ?? null,
      dirtyAttr: barEl?.getAttribute('data-dirty') ?? null,
      barPosition,
      topBarHeight: topBar ? Math.round(topBar.height * 100) / 100 : 0,
      bottomNavHeight: bottomNav ? Math.round(bottomNav.height * 100) / 100 : 0,
      barHeight: bar ? Math.round(bar.height * 100) / 100 : 0,
      barOverlapsTopBarPx: overlapY(bar, topBar),
      barOverlapsBottomNavPx: overlapY(bar, bottomNav),
      usableBandPx,
      usableBandPct: Math.round((usableBandPx / Math.max(1, window.innerHeight)) * 1000) / 10,
      docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      decisionPrimaryDuplicateVisible,
      p14StepCount,
      domOrderValid: buttons.length === 2
        && buttons[0].label.includes('Taslağı kaydet')
        && buttons[1].label.includes('Kontrole gönder'),
      buttons,
    };
  });
}

async function openWeeklyPage(browser, baseUrl, { width, height, textScale = 100, cdpFontSize = null, customPatchHandler = null }) {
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
    if (customPatchHandler && req.method() === 'PATCH' && url.pathname.endsWith('/weekly-report')) {
      return customPatchHandler(route, req, api);
    }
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

async function runCoreCase(browser, baseUrl, engineName, spec) {
  const tab = engineName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const shiftTab = engineName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  const { page, pageErrors } = await openWeeklyPage(browser, baseUrl, spec);
  try {
    // 1. Mid-editor scroll -> tests G3b when sticky bar is actively pinned above bottom nav.
    await page.locator('.weekly-report-editor textarea').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(30);
    const midScroll = await measureSnapshot(page);

    // 2. Forward Tab from last textarea -> Taslağı kaydet -> Kontrole gönder.
    const textareas = page.locator('.weekly-report-editor textarea');
    const lastTextarea = textareas.nth((await textareas.count()) - 1);
    await lastTextarea.focus();
    let fwdSave = null;
    let fwdSubmit = null;
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press(tab);
      const snap = await measureSnapshot(page);
      if (!fwdSave && snap.buttons[0]?.focused) fwdSave = snap;
      if (!fwdSubmit && snap.buttons[1]?.focused) {
        fwdSubmit = snap;
        break;
      }
    }

    // 3. Reverse Shift+Tab: step one Tab past Kontrole gönder in natural DOM order,
    //    then Shift+Tab back to Kontrole gönder -> Taslağı kaydet.
    await page.keyboard.press(tab);
    let revSubmit = null;
    let revSave = null;
    for (let step = 0; step < 25; step += 1) {
      await page.keyboard.press(shiftTab);
      const snap = await measureSnapshot(page);
      if (!revSubmit && snap.buttons[1]?.focused) revSubmit = snap;
      if (!revSave && snap.buttons[0]?.focused) {
        revSave = snap;
        break;
      }
    }

    // 4. Programmatic scrollIntoView({ block: 'nearest' }) on Kontrole gönder.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.weekly-editor-actions button').nth(1).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    const progSubmit = await measureSnapshot(page);

    const shotName = `${phase}-${engineName}-${spec.name}.png`;
    const shotPath = resolve(outDir, shotName);
    await page.screenshot({ path: shotPath, animations: 'disabled' });
    const shotMeta = await sha256File(shotPath);

    const isSticky = midScroll.barPosition === 'sticky';
    const g3a = isSticky && (
      (fwdSave?.barOverlapsTopBarPx ?? 0) > 0.5
      || (fwdSubmit?.barOverlapsTopBarPx ?? 0) > 0.5
      || (revSave?.barOverlapsTopBarPx ?? 0) > 0.5
      || (revSubmit?.barOverlapsTopBarPx ?? 0) > 0.5
    );
    const g3bMidScroll = isSticky && midScroll.barOverlapsBottomNavPx > 0.5;
    const g3bProg = (progSubmit.buttons[1]?.underBottomNavPx ?? 0) > 0.5 || !progSubmit.buttons[1]?.hitPass;

    const checkBtn = (snap, idx) => Boolean(
      snap
      && snap.buttons[idx]?.focused
      && snap.buttons[idx]?.focusVisible
      && snap.buttons[idx]?.hitPass
      && snap.buttons[idx]?.underTopBarPx <= 0.5
      && snap.buttons[idx]?.underBottomNavPx <= 0.5,
    );

    const fwdSavePass = checkBtn(fwdSave, 0);
    const fwdSubmitPass = checkBtn(fwdSubmit, 1);
    const revSubmitPass = checkBtn(revSubmit, 1);
    const revSavePass = checkBtn(revSave, 0);

    const positionMatches = !spec.expectPosition || midScroll.barPosition === spec.expectPosition;
    const pass = pageErrors.length === 0
      && !g3a
      && !g3bMidScroll
      && !g3bProg
      && fwdSavePass
      && fwdSubmitPass
      && revSubmitPass
      && revSavePass
      && midScroll.docOverflow === 0
      && !midScroll.decisionPrimaryDuplicateVisible
      && midScroll.domOrderValid
      && midScroll.p14StepCount >= 5
      && (phase === 'before' ? true : positionMatches);

    return {
      phase,
      sourceSha,
      engine: engineName,
      caseName: spec.name,
      viewport: { width: spec.width, height: spec.height },
      textScale: spec.textScale ?? 100,
      cdpFontSize: spec.cdpFontSize ?? null,
      expectPosition: spec.expectPosition ?? null,
      barPosition: midScroll.barPosition,
      stickyLayoutAttr: midScroll.stickyLayoutAttr,
      shellTopVar: midScroll.shellTopVar,
      shellBottomVar: midScroll.shellBottomVar,
      actionsHeightVar: midScroll.actionsHeightVar,
      topBarHeight: midScroll.topBarHeight,
      bottomNavHeight: midScroll.bottomNavHeight,
      barHeight: midScroll.barHeight,
      usableBandPx: midScroll.usableBandPx,
      usableBandPct: midScroll.usableBandPct,
      g3a,
      g3aMaxPx: isSticky
        ? Math.max(
            fwdSave?.barOverlapsTopBarPx ?? 0,
            fwdSubmit?.barOverlapsTopBarPx ?? 0,
            revSave?.barOverlapsTopBarPx ?? 0,
            revSubmit?.barOverlapsTopBarPx ?? 0,
          )
        : 0,
      g3bMidScroll,
      g3bMidScrollPx: midScroll.barOverlapsBottomNavPx,
      g3bProg,
      g3bProgUnderNavPx: progSubmit.buttons[1]?.underBottomNavPx ?? 0,
      progSubmitHitPass: Boolean(progSubmit.buttons[1]?.hitPass),
      fwdSavePass,
      fwdSubmitPass,
      revSubmitPass,
      revSavePass,
      docOverflow: midScroll.docOverflow,
      decisionPrimaryDuplicateVisible: midScroll.decisionPrimaryDuplicateVisible,
      domOrderValid: midScroll.domOrderValid,
      p14StepCount: midScroll.p14StepCount,
      pageErrors,
      screenshot: shotName,
      screenshotSha256: shotMeta.sha256,
      pass,
    };
  } finally {
    await page.close();
  }
}

async function runDynamicScenarios(browser, baseUrl, engineName) {
  const tab = engineName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const shiftTab = engineName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  const scenarios = {};

  // A. Threshold boundaries (both sides: 541 vs 540 height, 360 vs 359 width)
  const boundarySpecs = [
    { name: 'bound-height-541', width: 390, height: 541, expect: 'sticky' },
    { name: 'bound-height-540', width: 390, height: 540, expect: 'static' },
    { name: 'bound-width-360', width: 360, height: 844, expect: 'sticky' },
    { name: 'bound-width-359', width: 359, height: 844, expect: 'static' },
  ];
  scenarios.boundaries = [];
  for (const b of boundarySpecs) {
    const { page } = await openWeeklyPage(browser, baseUrl, b);
    try {
      const snap = await measureSnapshot(page);
      scenarios.boundaries.push({
        name: b.name,
        viewport: `${b.width}x${b.height}`,
        expected: b.expect,
        actual: snap.barPosition,
        stickyLayoutAttr: snap.stickyLayoutAttr,
        pass: phase === 'before' ? true : snap.barPosition === b.expect,
      });
    } finally {
      await page.close();
    }
  }

  // B. Question fields, dirty state + long blocked-submit hint, 409 conflict banner & save behavior
  {
    let failConflictOnce = true;
    const { page, pageErrors } = await openWeeklyPage(browser, baseUrl, {
      width: 390,
      height: 844,
      textScale: 100,
      customPatchHandler: async (route, req, api) => {
        if (failConflictOnce) {
          failConflictOnce = false;
          return route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT', error: 'Rapor başka bir oturumda güncellendi.' } });
        }
        const body = req.postDataJSON();
        const base = api('GET', `/api/job-cards/${WEEKLY_JOB_ID}/weekly-report`, new URLSearchParams(), req).json;
        return route.fulfill({
          status: 200,
          json: {
            ...base,
            version: base.version + 1,
            draft: body.draft,
            answers: body.answers,
          },
        });
      },
    });
    try {
      const beforeEdit = await measureSnapshot(page);
      const firstTextarea = page.locator('.weekly-report-editor textarea').first();
      await firstTextarea.fill('Klinik değerlendirme notu güncellendi — taslak kirli durumu testi.');
      await page.waitForTimeout(50);
      const dirtySnap = await measureSnapshot(page);
      const hintVisible = await page.locator('#weekly-editor-submit-reason').isVisible();
      const submitDisabled = await page.locator('.weekly-editor-actions button').nth(1).isDisabled();

      // Keyboard Tab from last textarea to Taslağı kaydet while dirty hint is visible
      const textareas = page.locator('.weekly-report-editor textarea');
      await textareas.nth((await textareas.count()) - 1).focus();
      let reachedSaveDirty = null;
      for (let i = 0; i < 15; i += 1) {
        await page.keyboard.press(tab);
        const s = await measureSnapshot(page);
        if (s.buttons[0]?.focused) { reachedSaveDirty = s; break; }
      }
      // Shift+Tab back to textarea
      await page.keyboard.press(shiftTab);
      const backToTextarea = await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA');

      // Trigger 409 conflict error banner above the bar -> verify error alert visible & bar still clear
      await page.locator('.weekly-editor-actions button[type="submit"]').click();
      await page.locator('.form-error').first().waitFor({ state: 'visible' });
      const errorSnap = await measureSnapshot(page);
      const shotPath = resolve(outDir, `${phase}-${engineName}-dirty-error-390x844.png`);
      await page.screenshot({ path: shotPath, animations: 'disabled' });

      // Retry save -> succeeds, dirty clears, notice shows
      await page.locator('.weekly-editor-actions button[type="submit"]').click();
      await page.locator('[data-weekly-save-notice="true"]').waitFor({ state: 'visible' });
      const savedSnap = await measureSnapshot(page);

      scenarios.dirtyErrorAndQuestions = {
        beforeBarHeight: beforeEdit.barHeight,
        dirtyBarHeight: dirtySnap.barHeight,
        actionsHeightVarBefore: beforeEdit.actionsHeightVar,
        actionsHeightVarDirty: dirtySnap.actionsHeightVar,
        barHeightGrewWithHint: dirtySnap.barHeight > beforeEdit.barHeight,
        hintVisible,
        submitDisabledWhileDirty: submitDisabled,
        dirtyAttrSet: dirtySnap.dirtyAttr === 'true',
        savedDirtyAttrCleared: savedSnap.dirtyAttr === 'false',
        dirtySaveHitPass: Boolean(reachedSaveDirty?.buttons[0]?.hitPass && reachedSaveDirty?.buttons[0]?.focusVisible),
        dirtyBarNoTopOverlap: (reachedSaveDirty?.barOverlapsTopBarPx ?? 0) <= 0.5,
        dirtyBarNoBottomOverlap: (reachedSaveDirty?.barOverlapsBottomNavPx ?? 0) <= 0.5,
        reverseReturnedToTextarea: backToTextarea,
        errorStateNoBottomOverlap: errorSnap.barOverlapsBottomNavPx <= 0.5,
        pageErrors,
        pass: pageErrors.length === 0
          && hintVisible
          && submitDisabled
          && dirtySnap.dirtyAttr === 'true'
          && savedSnap.dirtyAttr === 'false'
          && Boolean(reachedSaveDirty?.buttons[0]?.hitPass && reachedSaveDirty?.buttons[0]?.focusVisible)
          && (reachedSaveDirty?.barOverlapsTopBarPx ?? 0) <= 0.5
          && (reachedSaveDirty?.barOverlapsBottomNavPx ?? 0) <= 0.5
          && backToTextarea
          && errorSnap.barOverlapsBottomNavPx <= 0.5
          && (phase === 'before' ? true : dirtySnap.actionsHeightVar !== beforeEdit.actionsHeightVar),
      };
    } finally {
      await page.close();
    }
  }

  // C. Live resize, portrait <-> landscape rotation, mobile -> desktop cleanup, route change + Option A parity
  {
    const { page, pageErrors } = await openWeeklyPage(browser, baseUrl, { width: 390, height: 844, textScale: 100 });
    try {
      const portrait1 = await measureSnapshot(page);

      // Rotate to landscape (844x390 -> static)
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(80);
      const landscape = await measureSnapshot(page);

      // Rotate back to portrait (390x844 -> sticky)
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(80);
      const portrait2 = await measureSnapshot(page);

      // Resize to desktop (1280x900 -> all shell & weekly CSS vars cleaned up)
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForTimeout(80);
      const desktop = await measureSnapshot(page);

      // Back to mobile, then navigate to /jobs -> --weekly-editor-actions-height cleaned, Option A scroll-padding preserved
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(80);
      await page.locator('.mobile-bottom-nav a[href="/jobs"]').click();
      await page.locator('.authenticated-shell--mobile').waitFor({ state: 'visible' });
      await page.waitForTimeout(80);
      const jobsRoute = await page.evaluate(() => {
        const rs = document.documentElement.style;
        const cs = getComputedStyle(document.documentElement);
        return {
          pathname: location.pathname,
          shellTopVar: rs.getPropertyValue('--shell-mobile-top-height').trim(),
          shellBottomVar: rs.getPropertyValue('--shell-mobile-bottom-height').trim(),
          actionsHeightVar: rs.getPropertyValue('--weekly-editor-actions-height').trim(),
          scrollPaddingTop: cs.scrollPaddingTop,
          scrollPaddingBottom: cs.scrollPaddingBottom,
        };
      });

      scenarios.liveTransitions = {
        portrait1Sticky: portrait1.barPosition === 'sticky',
        landscapeStatic: landscape.barPosition === 'static',
        landscapeClearedActionsVar: landscape.actionsHeightVar === '',
        portrait2ReturnedSticky: portrait2.barPosition === 'sticky',
        desktopClearedAllVars: desktop.shellTopVar === '' && desktop.shellBottomVar === '' && desktop.actionsHeightVar === '',
        routeNavigatedToJobs: jobsRoute.pathname === '/jobs',
        routeClearedActionsVar: jobsRoute.actionsHeightVar === '',
        routeKeptShellVars: jobsRoute.shellTopVar !== '' && jobsRoute.shellBottomVar !== '',
        optionAScrollPaddingPreservedOnJobs: jobsRoute.scrollPaddingBottom === '104px' && jobsRoute.scrollPaddingTop === '72px',
        jobsRoute,
        pageErrors,
        pass: pageErrors.length === 0
          && portrait1.barPosition === 'sticky'
          && landscape.barPosition === 'static'
          && portrait2.barPosition === 'sticky'
          && (phase === 'before' ? true : (
            landscape.actionsHeightVar === ''
            && desktop.shellTopVar === ''
            && desktop.shellBottomVar === ''
            && desktop.actionsHeightVar === ''
            && jobsRoute.pathname === '/jobs'
            && jobsRoute.actionsHeightVar === ''
            && jobsRoute.shellTopVar !== ''
            && jobsRoute.shellBottomVar !== ''
            && jobsRoute.scrollPaddingBottom === '104px'
            && jobsRoute.scrollPaddingTop === '72px'
          )),
      };
    } finally {
      await page.close();
    }
  }

  // D. Safe-area non-duplication (+34px inset on mobile-bottom-nav) + AppShell drawer scroll lock
  {
    const { page, pageErrors } = await openWeeklyPage(browser, baseUrl, { width: 390, height: 844, textScale: 100 });
    try {
      await page.locator('.weekly-report-editor textarea').first().scrollIntoViewIfNeeded();
      const baseSnap = await measureSnapshot(page);
      await page.addStyleTag({
        content: `.mobile-bottom-nav { padding-bottom: calc(0.35rem + 34px) !important; }`,
      });
      await page.waitForTimeout(80);
      const safeSnap = await measureSnapshot(page);
      const gapMetrics = await page.evaluate(() => {
        const nav = document.querySelector('.mobile-bottom-nav').getBoundingClientRect();
        const bar = document.querySelector('.weekly-editor-actions').getBoundingClientRect();
        return {
          navTop: Math.round(nav.top * 100) / 100,
          navHeight: Math.round(nav.height * 100) / 100,
          barBottom: Math.round(bar.bottom * 100) / 100,
          gapBetweenBarAndNavPx: Math.round((nav.top - bar.bottom) * 100) / 100,
        };
      });

      // Open Menü drawer -> verify scroll lock & focus inside drawer -> Escape closes & restores focus
      const menuBtn = page.locator('[aria-controls="app-navigation-drawer"]');
      await menuBtn.click();
      const drawer = page.locator('#app-navigation-drawer');
      await drawer.waitFor({ state: 'visible' });
      const drawerState = await page.evaluate(() => ({
        bodyOverflow: document.body.style.overflow,
        focusInDrawer: document.querySelector('#app-navigation-drawer')?.contains(document.activeElement) ?? false,
      }));
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      const afterDrawer = await page.evaluate(() => ({
        bodyOverflow: document.body.style.overflow,
        focusReturnedToMenu: document.activeElement === document.querySelector('[aria-controls="app-navigation-drawer"]'),
      }));

      scenarios.safeAreaAndDrawer = {
        baseNavHeight: baseSnap.bottomNavHeight,
        safeNavHeight: safeSnap.bottomNavHeight,
        safeShellBottomVar: safeSnap.shellBottomVar,
        ...gapMetrics,
        noDoubleSafeAreaGap: Math.abs(gapMetrics.gapBetweenBarAndNavPx) <= 1.5,
        noOverlapWithSafeNav: safeSnap.barOverlapsBottomNavPx <= 0.5,
        drawerLockedScroll: drawerState.bodyOverflow === 'hidden',
        drawerFocusedInside: drawerState.focusInDrawer,
        drawerReleasedScroll: afterDrawer.bodyOverflow === '',
        drawerRestoredFocus: afterDrawer.focusReturnedToMenu,
        pageErrors,
        pass: pageErrors.length === 0
          && drawerState.bodyOverflow === 'hidden'
          && drawerState.focusInDrawer
          && afterDrawer.bodyOverflow === ''
          && afterDrawer.focusReturnedToMenu
          && (phase === 'before' ? true : (
            Math.abs(gapMetrics.gapBetweenBarAndNavPx) <= 1.5
            && safeSnap.barOverlapsBottomNavPx <= 0.5
          )),
      };
    } finally {
      await page.close();
    }
  }

  return scenarios;
}

await mkdir(outDir, { recursive: true });
const vite = await preview({
  root: webRoot,
  configFile: false,
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 0 },
});
const address = vite.httpServer.address();
assert(address && typeof address !== 'string');
const baseUrl = `http://127.0.0.1:${address.port}`;

const coreResults = [];
const cdpFontResults = [];
const dynamicByEngine = {};

try {
  for (const engineName of enginesRequested) {
    const engine = engineName === 'webkit' ? webkit : chromium;
    const browser = await engine.launch({ headless: true });
    try {
      for (const spec of CORE_VIEWPORTS) {
        coreResults.push(await runCoreCase(browser, baseUrl, engineName, spec));
      }
      if (engineName === 'chromium') {
        for (const cdpSpec of [
          { name: 'cdp-font32-390x844', width: 390, height: 844, textScale: 100, cdpFontSize: 32, expectPosition: 'static' },
          { name: 'cdp-font32-800x844', width: 800, height: 844, textScale: 100, cdpFontSize: 32, expectPosition: 'sticky' },
        ]) {
          cdpFontResults.push(await runCoreCase(browser, baseUrl, 'chromium', cdpSpec));
        }
      }
      dynamicByEngine[engineName] = await runDynamicScenarios(browser, baseUrl, engineName);
    } finally {
      await browser.close();
    }
  }

  const summary = {
    phase,
    sourceSha,
    coreTotal: coreResults.length,
    corePassed: coreResults.filter((r) => r.pass).length,
    coreFailures: coreResults.filter((r) => !r.pass).map((r) => ({
      engine: r.engine,
      caseName: r.caseName,
      barPosition: r.barPosition,
      g3a: r.g3a,
      g3bMidScroll: r.g3bMidScroll,
      g3bProg: r.g3bProg,
      fwdSavePass: r.fwdSavePass,
      fwdSubmitPass: r.fwdSubmitPass,
      revSubmitPass: r.revSubmitPass,
      revSavePass: r.revSavePass,
    })),
    cdpFontTotal: cdpFontResults.length,
    cdpFontPassed: cdpFontResults.filter((r) => r.pass).length,
    cdpFontFailures: cdpFontResults.filter((r) => !r.pass).map((r) => r.caseName),
    dynamicPassed: Object.entries(dynamicByEngine).every(([, d]) =>
      d.boundaries.every((b) => b.pass)
      && d.dirtyErrorAndQuestions.pass
      && d.liveTransitions.pass
      && d.safeAreaAndDrawer.pass,
    ),
    dynamicSummary: Object.fromEntries(
      Object.entries(dynamicByEngine).map(([eng, d]) => [eng, {
        boundaries: d.boundaries.map((b) => `${b.name}:${b.actual}(${b.pass ? 'ok' : 'FAIL'})`),
        dirtyErrorAndQuestions: d.dirtyErrorAndQuestions.pass,
        liveTransitions: d.liveTransitions.pass,
        safeAreaAndDrawer: d.safeAreaAndDrawer.pass,
      }]),
    ),
  };

  await writeFile(
    resolve(outDir, 'results.json'),
    JSON.stringify({ summary, coreResults, cdpFontResults, dynamicByEngine }, null, 2) + '\n',
  );
  console.log(JSON.stringify(summary, null, 2));
} finally {
  vite.httpServer.close();
}
