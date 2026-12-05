/**
 * UI-009 S3-B rendered-UI capture harness.
 *
 * Records deterministic screenshots, DOM/layout/keyboard/text probes and
 * manifest.json for matrix rows (R13, R14, ...). Never judges PASS/FAIL.
 *
 * Usage (from repo root or web/):
 *   node web/scripts/ui-009-s3b-audit.mjs --rows R13,R14
 *   S3B_ROWS=R13,R14 S3B_OUT=.ui-evidence/ui-009-s3b node scripts/ui-009-s3b-audit.mjs
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildUser, createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';
import { collectSubMinimumText, MIN_READABLE_TEXT_PX } from './min-text-size.mjs';

const webRoot = existsSync(resolve(process.cwd(), 'src/App.tsx'))
  ? process.cwd()
  : resolve(process.cwd(), 'web');

const outDir = resolve(webRoot, process.env.S3B_OUT || '.ui-evidence/ui-009-s3b');
mkdirSync(outDir, { recursive: true });

function parseRequestedRows() {
  const args = process.argv.slice(2);
  let raw = process.env.S3B_ROWS || '';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--rows' && args[i + 1]) {
      raw = args[i + 1];
      break;
    }
    if (args[i].startsWith('--rows=')) {
      raw = args[i].slice('--rows='.length);
      break;
    }
  }
  const tokens = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : ['R13', 'R14'];
}

const requestedRows = parseRequestedRows();

const BASE_VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1440, height: 960 },
];

const R22_JOB_IDS = {
  PRODUCT_DELIVERY: '50000000-0000-4000-8000-000000000501',
  GENERAL_TASK: '50000000-0000-4000-8000-000000000502',
  SALES_MEETING: '50000000-0000-4000-8000-000000000503',
  SALE: '50000000-0000-4000-8000-000000000504',
  WEEKLY_REPORT: '50000000-0000-4000-8000-000000000505',
};

const R22_BASE_STATES = [
  { state: 'in-progress', apiState: 'in-progress' },
  { state: 'waiting-approval', apiState: 'waiting-approval' },
  { state: 'revision-requested', apiState: 'revision-requested' },
];

const ROWS = [
  {
    rowBase: 'R13',
    route: '/jobs',
    roleRows: [['R13-A', 'ADMIN'], ['R13-M', 'MANAGER'], ['R13-S', 'STAFF']],
    readySelector: '[data-job-results-state="ready"] .structured-job-list',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      { state: 'empty', apiState: 'empty', readySelector: '[data-job-results-state="empty"]' },
      { state: 'loading', apiState: 'loading', readySelector: '[data-job-results-state="loading"]', skipAriaBusy: true },
      { state: 'error', apiState: 'error', readySelector: '[data-job-results-state="error"]' },
      { state: 'filter-active', apiState: 'populated', path: '/jobs?type=PRODUCT_DELIVERY' },
      { state: 'board', apiState: 'populated', path: '/jobs?view=board', readySelector: '[data-job-board="true"]' },
    ],
  },
  {
    rowBase: 'R14',
    route: '/jobs/interventions',
    roleRows: [['R14-A', 'ADMIN'], ['R14-M', 'MANAGER']],
    readySelector: '[data-intervention-phase="active"][data-intervention-state="ready"] [data-intervention-card]',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      {
        state: 'populated-tracking',
        apiState: 'populated',
        path: '/jobs/interventions?view=tracking',
        readySelector: '[data-intervention-phase="tracking"][data-intervention-state="ready"] [data-tracking-job]',
      },
      {
        state: 'populated-history',
        apiState: 'populated',
        path: '/jobs/interventions?view=history',
        readySelector: '[data-intervention-phase="history"][data-intervention-state="ready"] [data-history-episode]',
      },
      { state: 'empty', apiState: 'empty', readySelector: '[data-intervention-phase="active"][data-intervention-state="empty"]' },
      { state: 'loading', apiState: 'loading', readySelector: '[data-intervention-phase="active"][data-intervention-state="loading"]', skipAriaBusy: true },
      { state: 'error', apiState: 'error', readySelector: '[data-intervention-phase="active"][data-intervention-state="error"]' },
    ],
  },
  {
    rowBase: 'R14-X',
    route: '/jobs/interventions',
    roleRows: [['R14-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  {
    rowBase: 'R22.1',
    route: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    roleRows: [['R22.1-A', 'ADMIN'], ['R22.1-M', 'MANAGER'], ['R22.1-S', 'STAFF']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: R22_BASE_STATES,
  },
  {
    rowBase: 'R22.2',
    route: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    roleRows: [['R22.2-A', 'ADMIN'], ['R22.2-M', 'MANAGER'], ['R22.2-S', 'STAFF']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: [
      ...R22_BASE_STATES,
      { state: 'completed', apiState: 'completed' },
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
    ],
  },
  {
    rowBase: 'R22.3',
    route: `/jobs/${R22_JOB_IDS.SALES_MEETING}`,
    roleRows: [['R22.3-A', 'ADMIN'], ['R22.3-M', 'MANAGER'], ['R22.3-S', 'STAFF']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: R22_BASE_STATES,
  },
  {
    rowBase: 'R22.4',
    route: `/jobs/${R22_JOB_IDS.SALE}`,
    roleRows: [['R22.4-A', 'ADMIN'], ['R22.4-M', 'MANAGER'], ['R22.4-S', 'STAFF']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: R22_BASE_STATES,
  },
  {
    rowBase: 'R22.5',
    route: `/jobs/${R22_JOB_IDS.WEEKLY_REPORT}`,
    roleRows: [['R22.5-A', 'ADMIN'], ['R22.5-M', 'MANAGER'], ['R22.5-S', 'STAFF']],
    readySelector: '[data-weekly-report-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: R22_BASE_STATES,
  },
];

function expandRow(rowDef) {
  const cases = [];
  for (const [rowId, role] of rowDef.roleRows) {
    rowDef.states.forEach((stateDef, idx) => {
      const route = stateDef.path ?? rowDef.route;
      const readySelector = stateDef.readySelector ?? rowDef.readySelector;
      const skipAriaBusy = Boolean(stateDef.skipAriaBusy);
      const capabilities = stateDef.capabilities;
      const isPrimaryHighState = rowDef.high && idx === 0;

      for (const vp of BASE_VIEWPORTS) {
        cases.push({
          caseId: `${rowId}-${stateDef.state}-${vp.width}x${vp.height}`,
          row: rowId,
          route,
          role,
          state: stateDef.state,
          apiState: stateDef.apiState,
          viewport: vp,
          readySelector,
          skipAriaBusy,
          ...(capabilities ? { capabilities } : {}),
          runKeyboard: isPrimaryHighState,
        });
      }
      if (isPrimaryHighState) {
        cases.push({
          caseId: `${rowId}-${stateDef.state}-320x800`,
          row: rowId,
          route,
          role,
          state: stateDef.state,
          apiState: stateDef.apiState,
          viewport: { width: 320, height: 800 },
          readySelector,
          skipAriaBusy,
          ...(capabilities ? { capabilities } : {}),
          runKeyboard: false,
        });
        cases.push({
          caseId: `${rowId}-${stateDef.state}-text200-390x844`,
          row: rowId,
          route,
          role,
          state: `${stateDef.state}-text200`,
          apiState: stateDef.apiState,
          viewport: { width: 390, height: 844 },
          textScale: 200,
          readySelector,
          skipAriaBusy,
          ...(capabilities ? { capabilities } : {}),
          runKeyboard: false,
        });
      }
    });
  }
  return cases;
}

const allCases = ROWS.flatMap(expandRow);
const selectedCases = allCases.filter((c) => requestedRows.some(
  (token) => c.row === token || c.row.startsWith(`${token}-`) || c.row.startsWith(`${token}.`),
));

if (selectedCases.length === 0) {
  console.error(`No cases matched --rows=${requestedRows.join(',')}`);
  process.exit(1);
}

const require = createRequire(resolve(webRoot, 'package.json'));
const { chromium } = require('playwright');
const { createServer: createViteServer } = await import(pathToFileURL(require.resolve('vite')));

const virtualEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from '/src/App';
import { ServoraAntProvider } from '/src/ui/antd/ServoraAntProvider';
import '/src/styles.css';

const user = window.__S3B_USER__;
Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
createRoot(document.getElementById('root')).render(
  <ServoraAntProvider><BrowserRouter><App initialUser={user} /></BrowserRouter></ServoraAntProvider>,
);
`;

const virtualPath = resolve(webRoot, '__ui-009-s3b-entry.tsx');
const vite = await createViteServer({
  root: webRoot,
  configFile: false,
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'ui-009-s3b-entry',
      enforce: 'pre',
      resolveId(id) {
        if (id === '/__ui-009-s3b-entry.tsx') return virtualPath;
      },
      load(id) {
        if (id === virtualPath) return virtualEntry;
      },
    },
  ],
  server: { host: '127.0.0.1', middlewareMode: true, hmr: false, ws: { host: '127.0.0.1' } },
});

const server = createServer(async (request, response) => {
  const reqPath = (request.url ?? '/').split('?')[0];
  if (reqPath.startsWith('/api/')) {
    response.writeHead(404);
    response.end();
    return;
  }
  if (!reqPath.includes('.') && !reqPath.startsWith('/@')) {
    response.setHeader('Content-Type', 'text/html;charset=utf-8');
    const html = await vite.transformIndexHtml(
      request.url,
      '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__ui-009-s3b-entry.tsx"></script></body></html>',
    );
    response.end(html);
    return;
  }
  vite.middlewares(request, response);
});

await new Promise((done) => server.listen(0, '127.0.0.1', done));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

async function settle(page, { skipAriaBusy = false } = {}) {
  await page.waitForLoadState('load');
  if (!skipAriaBusy) {
    await page.waitForFunction(
      () => ![...document.querySelectorAll('[aria-busy="true"]')].some((el) => el.getClientRects().length),
    );
  }
  await page.evaluate(() => document.fonts.ready);
}

async function runDomProbes(page) {
  return page.evaluate(() => {
    const isVisible = (el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0;
    };

    const selectorHint = (el) => {
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
        : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };

    const controlLabel = (el) => (
      el.getAttribute('aria-label')
      || el.innerText?.trim()
      || el.getAttribute('title')
      || ''
    ).replace(/\s+/g, ' ').slice(0, 80);

    // a) actionGroups
    const groupPattern = /(-actions|-buttons|-footer|-toolbar)\b/;
    const actionGroups = [];
    for (const el of document.querySelectorAll('*')) {
      const cls = typeof el.className === 'string' ? el.className : '';
      if (!cls || !groupPattern.test(cls) || !isVisible(el)) continue;
      const controls = [...el.querySelectorAll('button, a')].filter(isVisible);
      if (controls.length < 2) continue;
      const domOrder = controls.map((ctrl, idx) => {
        const r = ctrl.getBoundingClientRect();
        return {
          domIndex: idx,
          label: controlLabel(ctrl),
          tag: ctrl.tagName.toLowerCase(),
          classes: typeof ctrl.className === 'string' ? ctrl.className.trim() : '',
          disabled: Boolean(ctrl.disabled || ctrl.getAttribute('aria-disabled') === 'true'),
          top: Math.round(r.top * 100) / 100,
          left: Math.round(r.left * 100) / 100,
        };
      });
      const visualOrder = [...domOrder]
        .sort((a, b) => (Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left))
        .map((c) => c.domIndex);
      const differs = visualOrder.some((domIdx, i) => domIdx !== i);
      actionGroups.push({
        classes: cls.trim(),
        domOrder: domOrder.map(({ domIndex, label, tag, classes, disabled }) => ({
          domIndex, label, tag, classes, disabled,
        })),
        visualOrder,
        differs,
      });
    }

    // c) targets < 44x44
    const targets = [];
    const interactiveSel = 'a, button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [tabindex]';
    for (const el of document.querySelectorAll(interactiveSel)) {
      if (!isVisible(el)) continue;
      if (el.getAttribute('tabindex') === '-1') continue;
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width * 100) / 100;
      const h = Math.round(r.height * 100) / 100;
      if (w < 44 || h < 44) {
        targets.push({
          name: controlLabel(el) || selectorHint(el),
          tag: el.tagName.toLowerCase(),
          width: w,
          height: h,
        });
      }
    }

    // d) overflow
    const docScrollWidth = document.documentElement.scrollWidth;
    const docClientWidth = document.documentElement.clientWidth;
    const horizontalScrollers = [];
    for (const el of document.querySelectorAll('*')) {
      if (!isVisible(el)) continue;
      const style = getComputedStyle(el);
      if (style.overflowX !== 'auto' && style.overflowX !== 'scroll') continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        horizontalScrollers.push({
          selectorHint: selectorHint(el),
          scrollLeft: Math.round(el.scrollLeft),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        });
      }
    }

    return {
      actionGroups,
      targets,
      overflow: {
        documentScrollWidth: docScrollWidth,
        documentClientWidth: docClientWidth,
        hasDocumentOverflow: docScrollWidth > docClientWidth,
        horizontalScrollers,
      },
    };
  });
}

async function runKeyboardProbe(page) {
  await page.evaluate(() => {
    window.__s3bSeen = new WeakSet();
    document.body.focus();
  });
  const steps = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) {
        return { done: true, reason: 'body' };
      }
      if (window.__s3bSeen.has(el)) {
        return { done: true, reason: 'cycled' };
      }
      window.__s3bSeen.add(el);
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const inViewport = r.width > 0 && r.height > 0
        && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
      const name = (el.getAttribute('aria-label') || el.innerText || '')
        .trim().replace(/\s+/g, ' ').slice(0, 60);
      return {
        done: false,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || null,
        accessibleName: name,
        rect: {
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
        },
        inViewport,
        focusIndicator: {
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          boxShadow: style.boxShadow === 'none' ? 'none' : 'present',
        },
      };
    });
    if (info.done) break;
    const { done: _done, ...step } = info;
    steps.push(step);
  }
  return steps;
}

const manifest = [];

for (const caseDef of selectedCases) {
  const { caseId, row, route, role, state, apiState, viewport, textScale, readySelector, skipAriaBusy, runKeyboard } = caseDef;
  const rowDir = resolve(outDir, row);
  mkdirSync(rowDir, { recursive: true });
  const prefix = `${role.toLowerCase()}-${state}-${viewport.width}x${viewport.height}`;
  const viewportPath = resolve(rowDir, `${prefix}-viewport.png`);
  const fullPath = resolve(rowDir, `${prefix}-full.png`);
  const probePath = resolve(rowDir, `${prefix}-probe.json`);
  const failurePath = resolve(rowDir, `${prefix}-failure.png`);

  const pageErrors = [];
  const unexpectedRequests = [];
  const heldResolvers = [];
  let page = null;

  try {
    page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
      reducedMotion: 'reduce',
      hasTouch: viewport.width < 768,
    });
    page.setDefaultTimeout(15000);
    await page.clock.setFixedTime(new Date(FIXED_CLOCK));

    const user = buildUser(role, caseDef.capabilities || {});
    await page.addInitScript(({ u, scale }) => {
      window.__S3B_USER__ = u;
      if (scale) {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = `${scale}%`;
        });
      }
    }, { u: user, scale: textScale || 0 });

    page.on('pageerror', (err) => {
      if (err.message.endsWith('WebSocket closed without opened.')) return;
      pageErrors.push(err.message);
      console.error(`[pageerror ${caseId}]`, err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.error(`[console.error ${caseId}]`, msg.text());
      }
    });

    const apiHandler = createApi({ role, state: apiState, row });
    await page.route('**/api/**', async (routeObj) => {
      const req = routeObj.request();
      const urlObj = new URL(req.url());
      const result = apiHandler(req.method(), urlObj.pathname, urlObj.searchParams);
      if (result === null) {
        unexpectedRequests.push(`${req.method()} ${urlObj.pathname}`);
        await routeObj.fulfill({
          status: 500,
          json: { error: { code: 'UNEXPECTED_FIXTURE_REQUEST', message: 'Unexpected fixture request' } },
        }).catch(() => {});
        return;
      }
      if (result.hold) {
        await new Promise((resolveHold) => {
          heldResolvers.push(resolveHold);
        });
        await routeObj.abort().catch(() => {});
        return;
      }
      await routeObj.fulfill({ status: result.status, json: result.json }).catch(() => {});
    });

    const targetUrl = new URL(route, baseUrl);
    await page.goto(targetUrl.href);
    await page.locator('.servora-ant-app').waitFor();

    if (readySelector) {
      await page.locator(readySelector).first().waitFor();
    }
    await settle(page, { skipAriaBusy });
    await page.evaluate(() => window.scrollTo(0, 0));

    await page.screenshot({ path: viewportPath, animations: 'disabled' });
    await page.screenshot({ path: fullPath, fullPage: true, animations: 'disabled' });

    const domProbes = await runDomProbes(page);
    const minText = await page.evaluate(collectSubMinimumText, { min: MIN_READABLE_TEXT_PX });
    const keyboard = runKeyboard ? await runKeyboardProbe(page) : null;

    writeFileSync(
      probePath,
      JSON.stringify(
        {
          caseId,
          row,
          route,
          role,
          state,
          viewport: `${viewport.width}x${viewport.height}`,
          textScale: textScale || 100,
          ...domProbes,
          minText,
          keyboard,
        },
        null,
        2,
      ),
    );

    const files = [
      `${row}/${prefix}-viewport.png`,
      `${row}/${prefix}-full.png`,
      `${row}/${prefix}-probe.json`,
    ];

    let status = 'CAPTURED';
    let blockedReason = null;
    if (pageErrors.length > 0 || unexpectedRequests.length > 0) {
      status = 'BLOCKED';
      const reasons = [];
      if (pageErrors.length > 0) reasons.push(`pageErrors: ${pageErrors.join('; ')}`);
      if (unexpectedRequests.length > 0) reasons.push(`unexpectedRequests: ${unexpectedRequests.join('; ')}`);
      blockedReason = reasons.join(' | ');
      await page.screenshot({ path: failurePath, fullPage: true, animations: 'disabled' }).catch(() => {});
      files.push(`${row}/${prefix}-failure.png`);
    }

    manifest.push({
      caseId,
      row,
      route,
      role,
      state,
      viewport: `${viewport.width}x${viewport.height}`,
      files,
      pageErrors,
      unexpectedRequests,
      status,
      blockedReason,
    });
  } catch (err) {
    const mainText = page
      ? await page.locator('main').innerText().catch(() => '')
      : '';
    if (page) {
      await page.screenshot({ path: failurePath, fullPage: true, animations: 'disabled' }).catch(() => {});
    }
    const reason = `${err.message}${mainText ? ` | main: ${mainText.slice(0, 300)}` : ''}`;
    manifest.push({
      caseId,
      row,
      route,
      role,
      state,
      viewport: `${viewport.width}x${viewport.height}`,
      files: page ? [`${row}/${prefix}-failure.png`] : [],
      pageErrors,
      unexpectedRequests,
      status: 'BLOCKED',
      blockedReason: reason,
    });
  } finally {
    for (const release of heldResolvers) release();
    if (page) await page.close().catch(() => {});
  }
}

await browser.close();
await vite.close();
await new Promise((done) => server.close(done));

writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

const capturedCount = manifest.filter((m) => m.status === 'CAPTURED').length;
const blockedCount = manifest.filter((m) => m.status === 'BLOCKED').length;
console.log(`S3-B capture complete: ${capturedCount} CAPTURED, ${blockedCount} BLOCKED (out: ${outDir})`);
if (blockedCount > 0) {
  for (const item of manifest.filter((m) => m.status === 'BLOCKED')) {
    console.error(`BLOCKED ${item.caseId}: ${item.blockedReason}`);
  }
  process.exit(1);
}
