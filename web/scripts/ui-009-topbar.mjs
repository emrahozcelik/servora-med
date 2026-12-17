// Run from web/ after npm run build. Only synthetic API responses are allowed.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';

const widths = [390, 720, 1023, 1024, 1050, 1090, 1120, 1152, 1200, 1280, 1344, 1440];
const paths = ['jobs', 'staff', 'reports/customers', 'customers'];
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const failures = [];
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const path of paths) {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 }, locale: 'tr-TR',
          timezoneId: 'Europe/Istanbul', serviceWorkers: 'block',
        });
        const api = createApi({ role: 'MANAGER', state: 'populated', row: path === 'jobs' ? 'R13' : 'R37' });
        page.on('pageerror', error => failures.push(error.message));
        await page.clock.setFixedTime(new Date(FIXED_CLOCK));
        await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
        await page.route('**/*', route => {
          const request = route.request();
          if (!request.url().startsWith(base)) return route.abort();
          const url = new URL(request.url());
          if (!url.pathname.startsWith('/api/')) return route.continue();
          if (request.method() !== 'GET') return route.abort();
          const response = api('GET', url.pathname, url.searchParams, request);
          return route.fulfill({ status: response?.status ?? 404, json: response?.json ?? {} });
        });
        await page.goto(base + path);
        await page.locator('main h1').filter({ hasNotText: 'Sayfa yükleniyor' }).first().waitFor({ state: 'attached', timeout: 6000 });
        if (path === 'reports/customers') await page.locator('.report-customer-chip').first().waitFor();
        if (path === 'customers') await page.locator('.customer-list-card, .customer-row, .servora-empty-state').first().waitFor();
        console.log(engine.name(), path, await page.locator('main h1').first().textContent());
        for (const width of widths) {
          await page.setViewportSize({ width, height: 844 });
          await page.locator(width < 1024 ? '.mobile-top-bar' : '.shell-user-menu-trigger').waitFor();
          for (const scale of [100, 200]) {
            const id = [engine.name(), path, width, scale].join(' ');
            const issues = await page.evaluate(async scale => {
              const root = document.documentElement;
              root.style.fontSize = scale + '%';
              await document.fonts.ready;
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              const issues = [];
              if (root.scrollWidth > innerWidth) issues.push('overflow ' + (root.scrollWidth - innerWidth));
              const bar = document.querySelector('.desktop-shell-topbar');
              if (!bar) return issues;
              const bounds = bar.getBoundingClientRect();
              const rootPx = parseFloat(getComputedStyle(root).fontSize);
              const buttons = bar.querySelectorAll('button');
              if (buttons.length !== 4) issues.push('missing action');
              for (const button of buttons) {
                const rect = button.getBoundingClientRect();
                if (rect.width < 44 || rect.height < 44 || rect.left < bounds.left || rect.right > bounds.right ||
                    rect.top < bounds.top || rect.bottom > bounds.bottom) issues.push(button.className);
                if (button.scrollWidth > button.clientWidth + 1) {
                  issues.push('clip ' + button.className + ' ' + button.scrollWidth + '/' + button.clientWidth);
                }
                if (button.classList.contains('new-job-menu-trigger') && rect.height > rootPx * 3.1) {
                  issues.push('wrap ' + button.className + ' ' + Math.round(rect.height));
                }
              }
              for (const icon of bar.querySelectorAll('.shell-user-menu-chevron, .desktop-shell-search-icon')) {
                const rect = icon.getBoundingClientRect();
                const button = icon.closest('button').getBoundingClientRect();
                if (rect.left < button.left || rect.right > button.right) issues.push(icon.getAttribute('class'));
              }
              return issues;
            }, scale);
            if (issues.length) failures.push([id, ...issues]);
            if (path === 'jobs' && width === 1024 && scale === 200) {
              const buttons = page.locator('.desktop-shell-topbar button');
              // Use macOS WebKit's full keyboard navigation shortcut for buttons.
              await page.locator('.shell-sidebar a').last().focus();
              for (let index = 0; index < 4; index++) {
                await page.keyboard.press(engine === webkit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
                const button = buttons.nth(index);
                assert(await button.evaluate(el => el.matches(':focus-visible')),
                  id + ' focus ' + index + ' got ' + await page.evaluate(() => document.activeElement.className));
                await page.keyboard.press('Enter');
                await page.waitForFunction(i => document.querySelectorAll('.desktop-shell-topbar button')[i]
                  .getAttribute('aria-expanded') === 'true', index, { timeout: 3000 });
                if (index === 0) await page.locator('#command-palette-search:focus').waitFor({ timeout: 3000 });
                await page.keyboard.press('Escape');
                await page.locator('.desktop-shell-topbar button[aria-expanded="true"]').waitFor({ state: 'hidden', timeout: 3000 });
                await page.waitForFunction(i => document.querySelectorAll('.desktop-shell-topbar button')[i]
                  === document.activeElement, index, { timeout: 3000 });
              }
            }
            if (process.env.TOPBAR_OUT && path === 'jobs' && [1024, 1200, 1440].includes(width)) {
              await page.locator('.desktop-shell-topbar').screenshot({
                path: process.env.TOPBAR_OUT + '/' + [engine.name(), width, scale].join('-') + '.png',
              });
            }
          }
        }
        await page.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.close();
}
assert.deepEqual(failures, []);
console.log(`All ${2 * paths.length * widths.length * 2} topbar measurements passed.`);
