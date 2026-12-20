/**
 * F32 (G3a / G3b) live reproduction and design-candidate comparison probe.
 * Runs read-only against the built Option A + D3-G + main bundle in Chromium and WebKit.
 * Modifies ZERO product files.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const worktree = '/Users/emrah/.codex/worktrees/d3-g-compact-height/servora-med';
const webRoot = resolve(worktree, 'web');
const outDir = '/tmp/f32-design-probe';

const require = createRequire(resolve(webRoot, 'package.json'));
const { chromium, webkit } = require('playwright');
const { preview } = await import(require.resolve('vite'));
const { createApi, FIXED_CLOCK } = await import(resolve(webRoot, 'scripts/ui-009-s3b-fixtures.mjs'));

const WEEKLY_JOB_ID = '50000000-0000-4000-8000-000000000505';
const VIEWPORTS = [
  { name: '390x844-100', width: 390, height: 844, textScale: 100 },
  { name: '390x844-200', width: 390, height: 844, textScale: 200 },
  { name: '390x664-200', width: 390, height: 664, textScale: 200 },
  { name: '720x844-100', width: 720, height: 844, textScale: 100 },
  { name: '720x844-200', width: 720, height: 844, textScale: 200 },
  { name: '800x844-200', width: 800, height: 844, textScale: 200 },
  { name: '390x540-100', width: 390, height: 540, textScale: 100 },
  { name: '390x540-200', width: 390, height: 540, textScale: 200 },
  { name: '320x800-100', width: 320, height: 800, textScale: 100 },
];

const MODES = ['baseline', 'design-a-shell-geometry', 'design-b-static-mobile', 'design-c-hybrid'];

async function injectDesignProbe(page, mode) {
  if (mode === 'baseline') return;
  if (mode === 'design-b-static-mobile') {
    await page.addStyleTag({
      content: `
        @media (max-width: 63.9375rem) {
          html:has(.authenticated-shell--mobile .weekly-editor-actions) {
            scroll-padding-bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
          }
          .authenticated-shell--mobile .weekly-report-editor textarea,
          .authenticated-shell--mobile .weekly-report-editor input,
          .authenticated-shell--mobile .weekly-report-editor button {
            scroll-margin-bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
          }
          .authenticated-shell--mobile .weekly-editor-actions.form-actions {
            position: static;
            bottom: auto;
            margin: 1.25rem 0 0;
            padding: 0.75rem 0 0;
            border-radius: 0;
            box-shadow: none;
            background: transparent;
          }
        }
      `,
    });
    return;
  }

  // Design A (real AppShell geometry, sticky always) or Design C (real AppShell geometry + budget-based static handoff)
  const enableStaticHandoff = mode === 'design-c-hybrid';
  await page.evaluate((handoff) => {
    const root = document.documentElement;
    const sync = () => {
      const top = document.querySelector('.mobile-top-bar');
      const bottom = document.querySelector('.mobile-bottom-nav');
      const bar = document.querySelector('.weekly-editor-actions.form-actions');
      const topH = top ? Math.ceil(top.getBoundingClientRect().height) : 0;
      const bottomH = bottom ? Math.ceil(bottom.getBoundingClientRect().height) : 0;
      const barH = bar ? Math.ceil(bar.getBoundingClientRect().height) : 0;
      root.style.setProperty('--shell-mobile-top-height', `${topH}px`);
      root.style.setProperty('--shell-mobile-bottom-height', `${bottomH}px`);
      root.style.setProperty('--weekly-actions-height', `${barH}px`);
      if (handoff && bar) {
        const usable = window.innerHeight - topH - bottomH - barH;
        const chromeRatio = (topH + bottomH + barH) / Math.max(1, window.innerHeight);
        const shouldStatic = window.innerHeight <= 540 || window.innerWidth <= 359
          || usable < 240 || chromeRatio > 0.55;
        bar.setAttribute('data-f32-static', shouldStatic ? 'true' : 'false');
      }
    };
    sync();
    window.__f32Sync = sync;
    const ro = new ResizeObserver(sync);
    for (const sel of ['.mobile-top-bar', '.mobile-bottom-nav', '.weekly-editor-actions.form-actions']) {
      const el = document.querySelector(sel);
      if (el) ro.observe(el);
    }
  }, enableStaticHandoff);

  await page.addStyleTag({
    content: `
      @media (max-width: 63.9375rem) {
        html:has(.authenticated-shell--mobile) {
          scroll-padding-top: calc(var(--shell-mobile-top-height, 4.5rem) + 0.5rem);
          scroll-padding-bottom: calc(var(--shell-mobile-bottom-height, 6.5rem) + 0.5rem);
        }
        html:has(.authenticated-shell--mobile .weekly-editor-actions) {
          scroll-padding-bottom: calc(var(--shell-mobile-bottom-height, 6.5rem) + 0.5rem);
        }
        html:has(.authenticated-shell--mobile .weekly-editor-actions:not([data-f32-static="true"])) {
          scroll-padding-bottom: min(
            calc(var(--shell-mobile-bottom-height, 3.75rem) + var(--weekly-actions-height, 5rem) + 0.5rem),
            max(calc(var(--shell-mobile-bottom-height, 3.75rem) + 0.5rem), calc(100dvh - var(--shell-mobile-top-height, 4.5rem) - 9rem))
          );
        }
        /* Editor fields clear the sticky bar when sticky, or the bottom nav when static. */
        .authenticated-shell--mobile .weekly-report-editor textarea,
        .authenticated-shell--mobile .weekly-report-editor input {
          scroll-margin-bottom: min(
            calc(var(--shell-mobile-bottom-height, 3.75rem) + var(--weekly-actions-height, 5rem) + 0.5rem),
            max(calc(var(--shell-mobile-bottom-height, 3.75rem) + 0.5rem), calc(100dvh - var(--shell-mobile-top-height, 4.5rem) - 9rem))
          );
        }
        /* Action buttons inside the bar only need to clear the bottom nav (not their own bar!). */
        .authenticated-shell--mobile .weekly-report-editor button {
          scroll-margin-bottom: calc(var(--shell-mobile-bottom-height, 6.5rem) + 0.5rem);
        }
        .authenticated-shell--mobile .weekly-editor-actions.form-actions {
          bottom: var(--shell-mobile-bottom-height, calc(3.75rem + env(safe-area-inset-bottom, 0px)));
          z-index: 9;
        }
        .authenticated-shell--mobile .weekly-editor-actions.form-actions[data-f32-static="true"] {
          position: static;
          bottom: auto;
          z-index: auto;
          margin: 1.25rem 0 0;
          padding: 0.75rem 0 0;
          border-radius: 0;
          box-shadow: none;
          background: transparent;
        }
        .authenticated-shell--mobile:has(.weekly-editor-actions[data-f32-static="true"]) .weekly-report-editor textarea,
        .authenticated-shell--mobile:has(.weekly-editor-actions[data-f32-static="true"]) .weekly-report-editor input {
          scroll-margin-bottom: calc(var(--shell-mobile-bottom-height, 6.5rem) + 0.5rem);
        }
      }
    `,
  });
  await page.evaluate(() => window.__f32Sync?.());
}

async function measureState(page) {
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
    const htmlStyle = getComputedStyle(document.documentElement);

    const buttons = [...document.querySelectorAll('.weekly-editor-actions button')].map((btn) => {
      const r = btn.getBoundingClientRect();
      const midX = (r.left + r.right) / 2;
      const midY = (r.top + r.bottom) / 2;
      const pts = [[midX, midY], [midX, r.top + 6], [midX, r.bottom - 6], [r.left + 6, midY], [r.right - 6, midY]];
      const hitPass = pts.every(([x, y]) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(el && btn.contains(el));
      });
      return {
        label: btn.innerText.trim(),
        height: Math.round(r.height * 100) / 100,
        top: Math.round(r.top * 100) / 100,
        bottom: Math.round(r.bottom * 100) / 100,
        underBottomNavPx: overlapY(r, bottomNav),
        underTopBarPx: overlapY(r, topBar),
        hitPass,
        focused: document.activeElement === btn,
        focusVisible: btn.matches(':focus-visible'),
      };
    });

    const decisionPrimaryVisible = [...document.querySelectorAll('[data-job-decision-panel="true"] .review-buttons > .primary-button')]
      .some((el) => getComputedStyle(el).display !== 'none');
    const p14Steps = document.querySelectorAll('[data-job-detail-section="lifecycle"] .ant-steps-item, [data-job-detail-section="lifecycle"] [role="listitem"], [data-job-detail-section="lifecycle"] li').length;
    const docOverflow = Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth);

    const barPosition = barStyle?.position ?? 'none';
    const stickyHeight = barPosition === 'sticky' ? (bar?.height ?? 0) : 0;
    const usableBandPx = Math.round((window.innerHeight - (topBar?.height ?? 0) - (bottomNav?.height ?? 0) - stickyHeight) * 100) / 100;

    return {
      innerHeight: window.innerHeight,
      scrollY: Math.round(window.scrollY),
      scrollPaddingBottom: htmlStyle.scrollPaddingBottom,
      topBarHeight: topBar ? Math.round(topBar.height * 100) / 100 : 0,
      bottomNavHeight: bottomNav ? Math.round(bottomNav.height * 100) / 100 : 0,
      barHeight: bar ? Math.round(bar.height * 100) / 100 : 0,
      barPosition,
      barOverlapsTopBarPx: overlapY(bar, topBar),
      barOverlapsBottomNavPx: overlapY(bar, bottomNav),
      usableBandPx,
      usableBandPct: Math.round((usableBandPx / window.innerHeight) * 1000) / 10,
      docOverflow,
      decisionPrimaryDuplicateVisible: decisionPrimaryVisible,
      p14StepCount: p14Steps,
      buttons,
    };
  });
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

const report = [];

try {
  for (const engineName of ['chromium', 'webkit']) {
    const engine = engineName === 'webkit' ? webkit : chromium;
    const browser = await engine.launch({ headless: true });
    const tabKey = engineName === 'webkit' ? 'Alt+Tab' : 'Tab';
    try {
      for (const mode of MODES) {
        for (const vp of VIEWPORTS) {
          const page = await browser.newPage({
            viewport: { width: vp.width, height: vp.height },
            hasTouch: true,
            locale: 'tr-TR',
            timezoneId: 'Europe/Istanbul',
            reducedMotion: 'reduce',
            serviceWorkers: 'block',
          });
          page.setDefaultTimeout(15000);
          await page.clock.setFixedTime(new Date(FIXED_CLOCK));
          await page.addInitScript((scale) => {
            if (scale === 200) {
              document.addEventListener('DOMContentLoaded', () => {
                document.documentElement.style.fontSize = '200%';
              });
            }
            Object.defineProperty(window, 'EventSource', { value: undefined });
          }, vp.textScale);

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

          try {
            await page.goto(`${baseUrl}/jobs/${WEEKLY_JOB_ID}`);
            await page.locator('[data-weekly-report-detail="true"] [data-weekly-editor-actions="true"]').waitFor({ state: 'visible' });
            await page.evaluate(() => document.fonts.ready);
            await injectDesignProbe(page, mode);
            await page.waitForTimeout(50);

            // 1. Initial state (top of page -> tests G3b on sticky bar immediately!)
            const initial = await measureState(page);

            // 2. Keyboard path: focus first textarea in weekly editor, Tab to both footer buttons
            const firstField = page.locator('.weekly-report-editor textarea').first();
            await firstField.focus();
            let kbdSave = null;
            let kbdSubmit = null;
            for (let step = 0; step < 30; step += 1) {
              await page.keyboard.press(tabKey);
              const snap = await measureState(page);
              if (!kbdSave && snap.buttons[0]?.focused) kbdSave = snap;
              if (!kbdSubmit && snap.buttons[1]?.focused) {
                kbdSubmit = snap;
                break;
              }
            }

            // 3. Programmatic scrollIntoView({ block: 'nearest' }) on Kontrole gönder
            await page.evaluate(() => window.scrollTo(0, 0));
            const submitBtn = page.locator('.weekly-editor-actions button').nth(1);
            await submitBtn.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
            const progSubmit = await measureState(page);

            const g3aSticky = initial.barPosition === 'sticky'
              && ((kbdSave?.barOverlapsTopBarPx ?? 0) > 0.5 || (kbdSubmit?.barOverlapsTopBarPx ?? 0) > 0.5);
            const focusedBtnUnderTop = Boolean(
              (kbdSave?.buttons[0]?.underTopBarPx ?? 0) > 0.5 || (kbdSubmit?.buttons[1]?.underTopBarPx ?? 0) > 0.5,
            );
            const g3bInitial = initial.barPosition === 'sticky' && initial.barOverlapsBottomNavPx > 0.5;
            const g3bProg = (progSubmit.buttons[1]?.underBottomNavPx ?? 0) > 0.5 || !progSubmit.buttons[1]?.hitPass;
            const kbdHitFail = Boolean(
              (kbdSave && !kbdSave.buttons[0]?.hitPass) || (kbdSubmit && !kbdSubmit.buttons[1]?.hitPass),
            );

            report.push({
              engine: engineName,
              mode,
              viewport: vp.name,
              barPosition: initial.barPosition,
              topBarH: initial.topBarHeight,
              bottomNavH: initial.bottomNavHeight,
              barH: initial.barHeight,
              usableBandPx: initial.usableBandPx,
              usableBandPct: initial.usableBandPct,
              g3a: g3aSticky,
              g3aMaxPx: initial.barPosition === 'sticky'
                ? Math.max(kbdSave?.barOverlapsTopBarPx ?? 0, kbdSubmit?.barOverlapsTopBarPx ?? 0)
                : 0,
              focusedBtnUnderTop,
              g3bInitial,
              g3bInitialPx: initial.barOverlapsBottomNavPx,
              g3bProg,
              g3bProgUnderNavPx: progSubmit.buttons[1]?.underBottomNavPx ?? 0,
              progSubmitHitPass: progSubmit.buttons[1]?.hitPass ?? false,
              kbdSaveReached: Boolean(kbdSave),
              kbdSubmitReached: Boolean(kbdSubmit),
              kbdHitFail,
              docOverflow: initial.docOverflow,
              decisionPrimaryDuplicateVisible: initial.decisionPrimaryDuplicateVisible,
              p14StepCount: initial.p14StepCount,
            });
          } finally {
            await page.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }

  await writeFile(resolve(outDir, 'f32-comparison.json'), JSON.stringify(report, null, 2) + '\n');
  for (const mode of MODES) {
    const rows = report.filter((r) => r.mode === mode);
    console.log(`\n=== ${mode} ===`);
    for (const r of rows) {
      console.log(
        r.engine.padEnd(9),
        r.viewport.padEnd(12),
        r.barPosition.padEnd(7),
        `top=${r.topBarH} nav=${r.bottomNavH} bar=${r.barH} usable=${r.usableBandPx}px(${r.usableBandPct}%)`,
        `G3a=${r.g3a ? `FAIL(${r.g3aMaxPx}px)` : 'ok'}`,
        `G3bInit=${r.g3bInitial ? `FAIL(${r.g3bInitialPx}px)` : 'ok'}`,
        `G3bProg=${r.g3bProg ? `FAIL(nav=${r.g3bProgUnderNavPx}px,hit=${r.progSubmitHitPass})` : 'ok'}`,
        `kbdHit=${r.kbdHitFail ? 'FAIL' : 'ok'}`,
        `dupPrim=${r.decisionPrimaryDuplicateVisible}`,
      );
    }
  }
} finally {
  vite.httpServer.close();
}
