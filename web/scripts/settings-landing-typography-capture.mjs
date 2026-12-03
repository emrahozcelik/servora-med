import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// UI-003 rendered evidence for the Settings landing card typography.
// Run from the repository root. Real App/AppShell, production CSS, the owned
// Ant provider and synthetic data; every /api request is mocked and any
// unexpected request fails the run. SETTINGS_PHASE=after asserts the fix.
const repo = process.cwd();
const root = resolve(repo, 'web');
const out = resolve(process.env.SETTINGS_CAPTURE_DIR || '/tmp/servora-settings-landing-typography');
const after = process.env.SETTINGS_PHASE === 'after';
mkdirSync(out, { recursive: true });
const require = createRequire(resolve(root, 'package.json'));
const { chromium } = require('playwright');
const { createServer: createViteServer } = await import(pathToFileURL(require.resolve('vite')));

const now = '2026-12-03T07:00:00.000Z';
const user = {
  id: '22222222-2222-4222-8222-222222222222',
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Deniz Örnek', email: 'deniz@example.test', role: 'ADMIN',
  mustChangePassword: false, isActive: true, version: 1,
  // Backup capability on: the landing shows every Admin card.
  capabilities: { overviewDashboard: false, calendar: false, messaging: false, backup: true },
  support: { displayLabel: 'Örnek destek', email: null, helpUrl: null },
};
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from '/src/App';
import { ServoraAntProvider } from '/src/ui/antd/ServoraAntProvider';
import '/src/styles.css';
Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
createRoot(document.getElementById('root')).render(<ServoraAntProvider><BrowserRouter><App initialUser={${JSON.stringify(user)}} /></BrowserRouter></ServoraAntProvider>);
`;
const virtual = resolve(root, '__settings-landing-typography.tsx');
let vite;
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
  if (!path.includes('.') && !path.startsWith('/@')) {
    res.setHeader('Content-Type', 'text/html;charset=utf-8');
    res.end(await vite.transformIndexHtml(req.url, '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__settings-landing-typography.tsx"></script></body></html>'));
  } else vite.middlewares(req, res);
});
vite = await createViteServer({ root, configFile: false, appType: 'custom', logLevel: 'error', plugins: [{ name: 'settings-landing-typography', enforce: 'pre', resolveId(id) { if (id === '/__settings-landing-typography.tsx') return virtual; }, load(id) { if (id === virtual) return entry; } }], server: { host: '127.0.0.1', middlewareMode: true, hmr: false, ws: { server, host: '127.0.0.1' } } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const captures = [];

async function captureCase(width, text) {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 844 : 960 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce', hasTouch: width < 768 });
  page.setDefaultTimeout(12000);
  await page.clock.setFixedTime(new Date(now));
  const errors = [], unexpected = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', async route => {
    const req = route.request(), p = new URL(req.url()).pathname, method = req.method();
    if (method === 'GET' && p === '/api/notifications/unread-count') return route.fulfill({ json: { unreadCount: 0 } });
    if (method === 'GET' && p === '/api/web-push/status') return route.fulfill({ json: { enabled: false, vapidPublicKey: null, renewalRequired: false, subscription: null } });
    unexpected.push(`${method} ${p}`);
    return route.fulfill({ status: 500, json: { error: { code: 'UNEXPECTED_FIXTURE_REQUEST', message: 'Unexpected fixture request' } } });
  });
  await page.goto(new URL('/settings', url).href);
  await page.locator('.settings-card-grid .settings-card-link').first().waitFor();
  if (text === 200) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.evaluate(() => {
    const px = value => Number.parseFloat(value);
    const cards = [...document.querySelectorAll('.settings-card-grid .settings-card-link')].map(link => {
      const titleBox = link.querySelector('.servora-operational-card__title');
      const heading = titleBox.querySelector('h2');
      const titleEl = heading ?? titleBox;
      const description = link.querySelector('small');
      const t = getComputedStyle(titleEl), d = getComputedStyle(description);
      const tr = titleEl.getBoundingClientRect(), dr = description.getBoundingClientRect(), lr = link.getBoundingClientRect();
      return {
        title: titleEl.textContent, headingLevel: heading ? 2 : null,
        titleFontPx: px(t.fontSize), titleWeight: Number(t.fontWeight), titleColor: t.color,
        descriptionFontPx: px(d.fontSize), descriptionWeight: Number(d.fontWeight),
        titleAboveDescription: tr.bottom <= dr.top + 0.5,
        titleClipped: titleEl.scrollWidth > titleEl.clientWidth + 1,
        link: { x: Math.round(lr.x), y: Math.round(lr.y), width: Math.round(lr.width), height: Math.round(lr.height) },
      };
    });
    const navLabels = [...document.querySelectorAll('.mobile-bottom-nav-label')].filter(el => el.getClientRects().length).map(el => {
      const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
      return { text: el.textContent, lines: Math.round(el.getBoundingClientRect().height / lineHeight) };
    });
    return {
      rootFontPx: px(getComputedStyle(document.documentElement).fontSize),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      gridColumns: getComputedStyle(document.querySelector('.settings-card-grid')).gridTemplateColumns.split(' ').length,
      h1: [...document.querySelectorAll('main h1')].map(el => el.textContent),
      alerts: [...document.querySelectorAll('[role="alert"]')].filter(el => el.getClientRects().length).map(el => el.textContent),
      cards, navLabels,
    };
  });
  const file = `settings-landing-${width}-text-${text}`;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: resolve(out, `${file}-viewport.png`) });
  await page.screenshot({ path: resolve(out, `${file}-full.png`), fullPage: true });
  await page.close();
  assert.deepEqual(errors, [], `${file}: page errors`);
  assert.deepEqual(unexpected, [], `${file}: unexpected requests`);
  assert.deepEqual(metrics.alerts, [], `${file}: alerts`);
  assert.equal(metrics.overflow, false, `${file}: horizontal overflow`);
  if (after) {
    for (const card of metrics.cards) {
      assert.equal(card.headingLevel, 2, `${file}: ${card.title} heading level`);
      assert.ok(card.titleFontPx > card.descriptionFontPx, `${file}: ${card.title} title larger than description`);
      assert.ok(card.titleWeight > card.descriptionWeight, `${file}: ${card.title} title heavier than description`);
      assert.ok(card.descriptionWeight <= 400, `${file}: ${card.title} description not bold`);
      assert.ok(card.titleAboveDescription, `${file}: ${card.title} title above description`);
      assert.equal(card.titleClipped, false, `${file}: ${card.title} title clipped`);
      assert.equal(card.titleFontPx, metrics.rootFontPx, `${file}: ${card.title} title scales with root text size`);
    }
  }
  captures.push({ file, width, text, ...metrics });
  const sample = metrics.cards[0];
  console.log(`${file}: cols=${metrics.gridColumns} title=${sample.titleFontPx}px/${sample.titleWeight} desc=${sample.descriptionFontPx}px/${sample.descriptionWeight} overflow=${metrics.overflow}`);
}

try {
  for (const width of [320, 390, 768, 1440]) {
    for (const text of [100, 200]) await captureCase(width, text);
  }
  const browserVersion = browser.version();
  writeFileSync(resolve(out, 'measurements.json'), `${JSON.stringify({ phase: after ? 'after' : 'before', now, browser: `chromium ${browserVersion}`, locale: 'tr-TR', timezone: 'Europe/Istanbul', role: 'ADMIN (backup capability)', textMethod: "html { font-size: 200%; }", captures }, null, 2)}\n`);
  console.log(`captures: ${out}`);
} finally {
  await browser.close();
  await vite.close();
  server.close();
}
