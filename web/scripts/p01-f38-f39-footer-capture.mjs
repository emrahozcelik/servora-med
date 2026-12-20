/**
 * P01 F38/F39 footer order evidence.
 *
 * Mounts the two footers the routed app cannot reach with a deterministic job
 * state — F38 change-request closure drawer (`ManagementChangeRequestPanel`) and
 * F39 assignment-transfer drawer (`AssignmentTransferAction`) — as real React
 * components with production CSS, drives each state through its real controls,
 * and records what it measures:
 *
 *   - DOM order, labels, class names and disabled state of the footer buttons
 *   - visual order (x when one row within 4px, otherwise y then x)
 *   - computed `order` per button and the footer `flex-direction`
 *     (`visualMatchesDom` is recorded, never asserted)
 *   - forward Tab / reverse Shift+Tab walk through the enabled footer buttons
 *     (`:focus-visible`, outline style, focus owner per step)
 *   - width/height and `minTarget44Pass` per enabled button
 *   - a 5-point `document.elementFromPoint` hit test per enabled button
 *   - document and form horizontal overflow
 *
 * A later one-class fix must be observable without changing this tool, so case
 * status depends only on whether the case could be driven and captured. It
 * never depends on the footer order. Exit 2 when `P01_F38_F39_OUT` is missing,
 * exit 1 when any case is BLOCKED, exit 0 otherwise.
 *
 * Every `/api/**` request is answered from a deterministic stub. A request no
 * stub owns is fulfilled with 404 and listed in the case's `unexpectedRequests`.
 *
 * Usage:
 *   P01_F38_F39_OUT=/abs/evidence/dir node scripts/p01-f38-f39-footer-capture.mjs
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(scriptDir, '..');

const FIXED_NOW = new Date('2026-11-26T08:00:00.000Z'); // 11:00 Europe/Istanbul
const FIXED_NOW_ISO = FIXED_NOW.toISOString();
const LOCALE = 'tr-TR';
const TIMEZONE = 'Europe/Istanbul';
const NEXT_STAFF_ID = 'staff-2';

const F38_FORM = 'form.change-request-form';
const F38_FOOTER = 'form.change-request-form .review-buttons';
const F38_RESOLVE_PATH = '/api/job-cards/f38-job-1/change-requests/f38-request-1/resolve';
const F39_FORM = 'form.assignment-transfer-form';
const F39_FOOTER = 'form.assignment-transfer-form .review-buttons';
const F39_PATCH_PATH = '/api/job-cards/f39-job-1';

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844, textScale: 1 },
  { name: '720x844', width: 720, height: 844, textScale: 1 },
  { name: '1440x960', width: 1440, height: 960, textScale: 1 },
  { name: 'text200-390x844', width: 390, height: 844, textScale: 2 },
];

const SURFACES = [
  { surface: 'f38', states: ['open', 'pending', 'error', 'cancel'] },
  { surface: 'f39', states: ['open', 'pending', 'error', 'refresh', 'cancel'] },
];

const outDir = process.env.P01_F38_F39_OUT;
if (!outDir) {
  console.error('P01_F38_F39_OUT is required: set it to the absolute evidence output directory.');
  process.exit(2);
}
const outRoot = resolve(outDir);

const STAFF_PROFILES = [
  staffProfile('staff-1', 'Ayşe Personel'),
  staffProfile('staff-2', 'Mehmet Personel'),
  staffProfile('staff-3', 'Zeynep Personel'),
];

function staffProfile(id, name) {
  return {
    id,
    user: {
      id,
      organizationId: 'org-p01',
      name,
      email: `${id}@example.invalid`,
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
      avatarVersion: null,
      lastLoginAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    title: null,
    phone: null,
    region: null,
    managerUserId: null,
    managerName: null,
    version: 1,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  };
}

const css = readFileSync(resolve(webRoot, 'src/styles.css'), 'utf8');
const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"/>
<link rel="icon" href="data:,"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>${css}</style></head>
<body><div id="p01-footer-fixture-root" class="shell-content"></div>
<script type="module" src="/scripts/p01-f38-f39-footer-fixture.tsx"></script></body></html>`;

async function startServer() {
  const vite = await createViteServer({
    root: webRoot,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
  });
  const server = createServer((request, response) => {
    if ((request.url ?? '/').split('?')[0] === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
      return;
    }
    vite.middlewares(request, response, () => {
      response.writeHead(404);
      response.end();
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  return { server, vite, url: `http://127.0.0.1:${address.port}/` };
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function fileEntry(relativePath) {
  const absolute = resolve(outRoot, relativePath);
  return { path: relativePath, sha256: sha256(absolute), bytes: statSync(absolute).size };
}

function gitOutput(command) {
  try {
    return execSync(command, { cwd: webRoot, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/** Two animation frames after the last React commit: layout is settled. */
async function settle(page) {
  await page.evaluate(() => new Promise((done) => {
    requestAnimationFrame(() => requestAnimationFrame(done));
  }));
}

async function applyTextScale(page, scale) {
  if (scale === 1) return;
  await page.evaluate((value) => {
    document.documentElement.style.fontSize = `${16 * value}px`;
  }, scale);
}

/**
 * page-context helpers. `tabbables` mirrors the drawer's own focus-trap
 * selector (`src/ui/antd/overlay-focus.ts`) so the recorded tab walk starts
 * where the component's own trap says it starts.
 */
const INIT_SCRIPT = () => {
  const FOCUSABLE = 'summary, button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function labelOf(element) {
    if (!element) return null;
    const aria = (element.getAttribute('aria-label') ?? '').trim();
    if (aria) return aria;
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) return text;
    const name = element.getAttribute('name');
    if (name) return name;
    return element.tagName.toLowerCase();
  }
  function describe(element) {
    if (!element) return null;
    const tag = element.tagName;
    return {
      tag,
      label: labelOf(element),
      text: (element.textContent ?? '').replace(/\s+/g, ' ').trim() || null,
      className: typeof element.className === 'string'
        ? element.className
        : String(element.getAttribute('class') ?? ''),
      id: element.id || null,
      name: element.getAttribute('name'),
      type: element.getAttribute('type'),
      disabled: 'disabled' in element ? Boolean(element.disabled) : null,
    };
  }
  function tabbables(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll(FOCUSABLE)).filter((element) => (
      (element.getAttribute('tabindex') === null || element.tabIndex >= 0)
      && !element.matches(':disabled, input[type="hidden"]')
      && !element.closest('[hidden], [inert]')
    ));
  }
  function focusAt(root, index) {
    const element = tabbables(root)[index];
    if (element) element.focus();
    return element ? describe(element) : null;
  }
  function active() {
    const element = document.activeElement;
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      ...describe(element),
      isBody: element === document.body,
      focusVisible: element.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
    };
  }
  window.__P01 = { FOCUSABLE, describe, tabbables, focusAt, active, labelOf };
};

function attachDiagnostics(page, net) {
  page.on('pageerror', (error) => {
    net.pageErrors.push(String(error?.message ?? error));
  });
  page.on('console', (message) => {
    if (message.type() === 'error') net.consoleErrors.push(message.text());
  });
}

function waitForSlotResponse(page) {
  return page.waitForResponse((response) => {
    try {
      return new URL(response.url()).pathname === '/api/job-cards/available-slots';
    } catch {
      return false;
    }
  }, { timeout: 15000 }).catch(() => null);
}

function waitForRepeatSlotResponse(page) {
  return waitForSlotResponse(page);
}

async function installStubs(page, net, { surface, state }) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;
    net.requests.push(`${method} ${path}${url.search}`);

    const respond = (status, body) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (method === 'GET' && path === '/api/staff') return respond(200, STAFF_PROFILES);
    if (method === 'POST' && path === '/api/job-cards/available-slots') return respond(200, { slots: [] });

    if (method === 'POST' && path === F38_RESOLVE_PATH) {
      if (state === 'pending') return holdRoute(route, net, `${method} ${path}`);
      if (state === 'error') return respond(500, { error: 'Sunucu hatası', code: 'INTERNAL_ERROR' });
      return respond(200, {
        jobCardId: 'f38-job-1',
        changeRequestId: 'f38-request-1',
        resolution: 'CORRECTED',
        resolvedAt: '2026-11-20T10:00:00.000Z',
      });
    }

    if (method === 'PATCH' && path === F39_PATCH_PATH) {
      if (state === 'pending') return holdRoute(route, net, `${method} ${path}`);
      if (state === 'refresh') {
        return respond(409, {
          error: 'JobCard başka bir işlem tarafından güncellendi.',
          code: 'VERSION_CONFLICT',
        });
      }
      if (state === 'error') {
        return respond(422, { error: 'Yeni personel bu iş için uygun değil.', code: 'VALIDATION_ERROR' });
      }
      return respond(500, { error: `P01 unscripted ${method} ${path}`, code: 'P01_UNSCRIPTED' });
    }

    net.unexpected.push(`${method} ${path}${url.search}`);
    return respond(404, {
      error: `P01 unexpected request ${method} ${path}`,
      code: 'P01_UNEXPECTED_REQUEST',
    });
  });
}

/**
 * Leave the request unanswered while the case is measured. The handler stays
 * pending until the case releases it, so the drawer keeps its in-flight state.
 */
async function holdRoute(route, net, description) {
  let release;
  const held = new Promise((done) => { release = done; });
  net.holds.push({ description, release });
  await held;
  try {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'P01 released held request', code: 'P01_RELEASED' }),
    });
  } catch {
    // The page/context may already be gone; the case is measured by then.
  }
}

function round(value) {
  return Math.round(value * 10) / 10;
}

async function measureFooter(page, ctx) {
  return page.evaluate(({ formSelector, footerSelector }) => {
    const form = document.querySelector(formSelector);
    const footer = document.querySelector(footerSelector);
    const buttons = footer ? Array.from(footer.querySelectorAll('button')) : [];
    const items = buttons.map((button, index) => {
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const width = Math.round(rect.width * 10) / 10;
      const height = Math.round(rect.height * 10) / 10;
      return {
        index,
        ...window.__P01.describe(button),
        computedOrder: style.order,
        computedDisplay: style.display,
        width,
        height,
        minTarget44Pass: width >= 44 && height >= 44,
        rect: {
          x: Math.round(rect.x * 10) / 10,
          y: Math.round(rect.y * 10) / 10,
          top: Math.round(rect.top * 10) / 10,
          bottom: Math.round(rect.bottom * 10) / 10,
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
        },
      };
    });
    const footerStyle = footer ? getComputedStyle(footer) : null;
    const tops = items.map((item) => item.rect.top);
    const oneRow = tops.length > 0 && Math.max(...tops) - Math.min(...tops) <= 4;
    const visual = items.slice().sort((left, right) => (
      oneRow
        ? left.rect.x - right.rect.x
        : (left.rect.top - right.rect.top) || (left.rect.x - right.rect.x)
    ));
    const domIndices = items.map((item) => item.index);
    const visualIndices = visual.map((item) => item.index);
    return {
      formSelector,
      footerSelector,
      formPresent: Boolean(form),
      footerPresent: Boolean(footer),
      footerFlexDirection: footerStyle?.flexDirection ?? null,
      footerFlexWrap: footerStyle?.flexWrap ?? null,
      footerJustifyContent: footerStyle?.justifyContent ?? null,
      footerText: footer ? (footer.textContent ?? '').replace(/\s+/g, ' ').trim() : null,
      buttons: items,
      enabledCount: items.filter((item) => item.disabled === false).length,
      visualOrder: {
        axis: oneRow ? 'x' : 'y-then-x',
        domIndices,
        visualIndices,
        domLabels: items.map((item) => item.label),
        visualLabels: visual.map((item) => item.label),
      },
      visualMatchesDom: JSON.stringify(domIndices) === JSON.stringify(visualIndices),
    };
  }, ctx);
}

async function measureKeyboard(page, ctx) {
  const setup = await page.evaluate(({ formSelector, footerSelector }) => {
    const form = document.querySelector(formSelector);
    const footer = document.querySelector(footerSelector);
    const dialog = form ? form.closest('[role="dialog"]') : null;
    const list = window.__P01.tabbables(dialog);
    const buttons = footer ? Array.from(footer.querySelectorAll('button')) : [];
    const enabled = buttons.filter((button) => !button.disabled);
    return {
      dialogFound: Boolean(dialog),
      tabbableCount: list.length,
      tabbables: list.map((element) => window.__P01.describe(element)),
      enabledCount: enabled.length,
      enabledLabels: enabled.map((element) => window.__P01.labelOf(element)),
    };
  }, ctx);

  /**
   * Every recorded step names the control that owns focus. A step counts as a
   * footer-order match only when focus is on the footer button the walk expects
   * at that point. Chrome also makes an overflowing scroll container (the
   * quick-schedule chip row) keyboard-focusable without a `tabindex`, so the
   * walk focuses the footer buttons directly instead of assuming every Tab
   * press lands on one of them.
   */
  const readStep = (step, direction, expectedFooterButtonIndex) => page.evaluate(
    ({ formSelector, footerSelector, stepIndex, moveDirection, expectedIndex }) => {
      const form = document.querySelector(formSelector);
      const footer = document.querySelector(footerSelector);
      const dialog = form ? form.closest('[role="dialog"]') : null;
      const enabled = footer
        ? Array.from(footer.querySelectorAll('button')).filter((button) => !button.disabled)
        : [];
      const active = window.__P01.active();
      const footerButtonIndex = enabled.indexOf(document.activeElement);
      return {
        step: stepIndex,
        direction: moveDirection,
        ...active,
        insideDialog: dialog ? dialog.contains(document.activeElement) : false,
        insideFooter: footer ? footer.contains(document.activeElement) : false,
        footerButtonIndex: footerButtonIndex >= 0 ? footerButtonIndex : null,
        expectedFooterButtonIndex: expectedIndex,
        matchesExpectedFooterButton: footerButtonIndex === expectedIndex,
      };
    },
    { ...ctx, stepIndex: step, moveDirection: direction, expectedIndex: expectedFooterButtonIndex },
  );

  const focusFooterButton = (index) => page.evaluate(({ footerSelector, buttonIndex }) => {
    const footer = document.querySelector(footerSelector);
    const enabled = footer
      ? Array.from(footer.querySelectorAll('button')).filter((button) => !button.disabled)
      : [];
    const target = enabled[buttonIndex] ?? null;
    if (target) target.focus();
    return target ? window.__P01.active() : null;
  }, { footerSelector: ctx.footerSelector, buttonIndex: index });

  const forward = [];
  const reverse = [];
  let focusStart = null;
  let focusBeforeFooter = null;
  let afterLastTab = null;
  let beforeFirstReverseTab = null;

  if (setup.enabledCount > 0) {
    focusStart = await focusFooterButton(0);

    // Tab from the first enabled footer button through the rest of the footer.
    for (let step = 1; step < setup.enabledCount; step += 1) {
      await page.keyboard.press('Tab');
      forward.push(await readStep(step, 'forward', step));
    }

    // One more Tab shows where the drawer focus trap leaves the last button.
    await page.keyboard.press('Tab');
    afterLastTab = await page.evaluate(({ formSelector, footerSelector }) => {
      const form = document.querySelector(formSelector);
      const footer = document.querySelector(footerSelector);
      const dialog = form ? form.closest('[role="dialog"]') : null;
      const enabled = footer
        ? Array.from(footer.querySelectorAll('button')).filter((button) => !button.disabled)
        : [];
      const active = window.__P01.active();
      return {
        ...active,
        insideDialog: dialog ? dialog.contains(document.activeElement) : false,
        insideFooter: footer ? footer.contains(document.activeElement) : false,
        footerButtonIndex: enabled.indexOf(document.activeElement) >= 0
          ? enabled.indexOf(document.activeElement)
          : null,
      };
    }, ctx);

    // Shift+Tab from the last enabled footer button back through the footer.
    await focusFooterButton(setup.enabledCount - 1);
    for (let step = setup.enabledCount - 1; step > 0; step -= 1) {
      await page.keyboard.press('Shift+Tab');
      reverse.push(await readStep(step, 'reverse', step - 1));
    }

    // One more Shift+Tab shows the control the footer is reached from.
    await focusFooterButton(0);
    await page.keyboard.press('Shift+Tab');
    focusBeforeFooter = await page.evaluate(({ formSelector, footerSelector }) => {
      const form = document.querySelector(formSelector);
      const footer = document.querySelector(footerSelector);
      const dialog = form ? form.closest('[role="dialog"]') : null;
      const enabled = footer
        ? Array.from(footer.querySelectorAll('button')).filter((button) => !button.disabled)
        : [];
      const active = window.__P01.active();
      return {
        ...active,
        insideDialog: dialog ? dialog.contains(document.activeElement) : false,
        insideFooter: footer ? footer.contains(document.activeElement) : false,
        footerButtonIndex: enabled.indexOf(document.activeElement) >= 0
          ? enabled.indexOf(document.activeElement)
          : null,
      };
    }, ctx);
    await page.keyboard.press('Tab');
    beforeFirstReverseTab = await page.evaluate(({ footerSelector }) => {
      const footer = document.querySelector(footerSelector);
      const enabled = footer
        ? Array.from(footer.querySelectorAll('button')).filter((button) => !button.disabled)
        : [];
      return {
        ...window.__P01.active(),
        footerButtonIndex: enabled.indexOf(document.activeElement) >= 0
          ? enabled.indexOf(document.activeElement)
          : null,
      };
    }, { footerSelector: ctx.footerSelector });
  }

  return {
    dialogFound: setup.dialogFound,
    tabbableCount: setup.tabbableCount,
    tabbables: setup.tabbables,
    enabledCount: setup.enabledCount,
    enabledLabels: setup.enabledLabels,
    focusStart,
    forwardFollowsDom: forward.every((step) => step.matchesExpectedFooterButton),
    forward,
    afterLastTab,
    reverseFollowsDom: reverse.every((step) => step.matchesExpectedFooterButton),
    reverse,
    focusBeforeFooter,
    beforeFirstReverseTab,
  };
}

async function measureHitTest(page, ctx) {
  return page.evaluate(({ footerSelector }) => {
    const footer = document.querySelector(footerSelector);
    const buttons = footer ? Array.from(footer.querySelectorAll('button')) : [];
    return buttons.map((button, index) => {
      if (button.disabled) {
        return {
          index,
          label: window.__P01.labelOf(button),
          disabled: true,
          skipped: 'disabled',
          points: null,
          allPointsHit: null,
        };
      }
      button.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = button.getBoundingClientRect();
      const points = {
        center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        top: { x: rect.left + rect.width / 2, y: rect.top + 2 },
        bottom: { x: rect.left + rect.width / 2, y: rect.bottom - 2 },
        left: { x: rect.left + 2, y: rect.top + rect.height / 2 },
        right: { x: rect.right - 2, y: rect.top + rect.height / 2 },
      };
      const measured = {};
      for (const [name, point] of Object.entries(points)) {
        const hit = document.elementFromPoint(point.x, point.y);
        measured[name] = {
          x: Math.round(point.x * 10) / 10,
          y: Math.round(point.y * 10) / 10,
          hit: Boolean(hit) && (hit === button || button.contains(hit)),
          hitTag: hit ? hit.tagName : null,
          hitClassName: hit && typeof hit.className === 'string' ? hit.className : null,
          hitLabel: hit ? window.__P01.labelOf(hit) : null,
        };
      }
      return {
        index,
        label: window.__P01.labelOf(button),
        disabled: false,
        rect: {
          x: Math.round(rect.x * 10) / 10,
          y: Math.round(rect.y * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        },
        points: measured,
        allPointsHit: Object.values(measured).every((point) => point.hit),
      };
    });
  }, ctx);
}

async function measureOverflow(page, ctx) {
  return page.evaluate(({ formSelector }) => {
    const documentElement = document.documentElement;
    const form = document.querySelector(formSelector);
    const formRect = form?.getBoundingClientRect();
    return {
      document: {
        scrollWidth: documentElement.scrollWidth,
        clientWidth: documentElement.clientWidth,
        overflow: documentElement.scrollWidth - documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
      },
      form: form ? {
        scrollWidth: form.scrollWidth,
        clientWidth: form.clientWidth,
        overflow: form.scrollWidth - form.clientWidth,
        width: formRect ? Math.round(formRect.width * 10) / 10 : null,
      } : null,
    };
  }, ctx);
}

async function screenshotViewport(page, record, written) {
  const relativePath = `${record.surface}/${record.caseId}-viewport.png`;
  await page.screenshot({ path: resolve(outRoot, relativePath), fullPage: false });
  record.screenshots.viewport = relativePath;
  written.push(relativePath);
}

async function screenshotFooter(page, ctx, record, written) {
  const footer = page.locator(ctx.footerSelector);
  if (await footer.count() === 0) return;
  const relativePath = `${record.surface}/${record.caseId}-footer.png`;
  await footer.first().screenshot({ path: resolve(outRoot, relativePath) });
  record.screenshots.footer = relativePath;
  written.push(relativePath);
}

async function measureAll(page, ctx, record) {
  await settle(page);
  record.footer = await measureFooter(page, ctx);
  await settle(page);
  record.keyboard = await measureKeyboard(page, ctx);
  await settle(page);
  record.hitTest = await measureHitTest(page, ctx);
  await settle(page);
  record.overflow = await measureOverflow(page, ctx);
  await settle(page);
}

async function bridgeState(page) {
  return page.evaluate(() => ({ ...window.__P01_FOOTER_EVIDENCE__ }));
}

async function promptText(page, selector) {
  return page.evaluate((target) => {
    const element = document.querySelector(target);
    return element ? (element.textContent ?? '').replace(/\s+/g, ' ').trim() : null;
  }, selector);
}

/** F38 states. Returns after the measured state is reached (cancel: after close). */
async function captureF38(page, state, record, written, net) {
  const ctx = { formSelector: F38_FORM, footerSelector: F38_FOOTER };
  await page.click('[data-change-request-resolve="CORRECTED"]');
  await page.waitForSelector(`[data-servora-form-drawer="true"] ${F38_FORM}`, { state: 'visible' });
  record.drawer = {
    open: true,
    title: await promptText(page, '[data-servora-form-drawer="true"] .form-drawer-header h2'),
    dialogCount: await page.locator('[data-servora-form-drawer="true"] [role="dialog"]').count(),
  };
  await settle(page);

  if (state === 'cancel') {
    await applyTextScale(page, record.viewport.textScale);
    await settle(page);
    await page.click(`[data-servora-form-drawer="true"] ${F38_FOOTER} button:has-text("Vazgeç")`);
    await page.waitForSelector('[data-servora-form-drawer="true"]', { state: 'detached' });
    await settle(page);
    record.overflow = await measureOverflow(page, ctx);
    record.stateEvidence.cancel = {
      clicked: 'Vazgeç',
      drawerClosed: (await page.locator('[data-servora-form-drawer="true"]').count()) === 0,
      activeElementAfterClose: await page.evaluate(() => window.__P01.active()),
      bridge: await bridgeState(page),
    };
    await screenshotViewport(page, record, written);
    return;
  }

  if (state === 'pending' || state === 'error') {
    await page.click(`[data-servora-form-drawer="true"] ${F38_FORM} button[type="submit"]`);
    if (state === 'pending') {
      await page.waitForFunction(() => {
        const submit = document.querySelector('form.change-request-form button[type="submit"]');
        return Boolean(submit) && (submit.textContent ?? '').includes('Kaydediliyor');
      });
    } else {
      await page.waitForFunction(() => {
        const form = document.querySelector('form.change-request-form');
        return Boolean(form) && Array.from(form.querySelectorAll('[role="alert"]'))
          .some((element) => (element.textContent ?? '').includes('Sunucu hatası'));
      });
    }
  }

  await applyTextScale(page, record.viewport.textScale);
  await measureAll(page, ctx, record);
  await screenshotFooter(page, ctx, record, written);
  await screenshotViewport(page, record, written);

  if (state === 'pending') {
    record.stateEvidence.pending = {
      submitted: true,
      primaryLabel: record.footer?.buttons?.find((button) => button.type === 'submit')?.label ?? null,
      heldRequests: net.requests.filter((entry) => entry.includes('resolve')),
      drawerStillOpen: (await page.locator('[data-servora-form-drawer="true"]').count()) === 1,
    };
  }
  if (state === 'error') {
    record.stateEvidence.error = {
      errorText: await promptText(page, `[data-servora-form-drawer="true"] ${F38_FORM} [role="alert"]`),
      errorInsideDrawer: await page.locator(`[data-servora-form-drawer="true"] ${F38_FORM} [role="alert"]`).count() > 0,
      drawerStillOpen: (await page.locator('[data-servora-form-drawer="true"]').count()) === 1,
    };
  }
  if (state === 'open') {
    record.stateEvidence.open = {
      closureTrigger: 'Gerekli düzeltmeyi yaptım',
      drawerTitle: record.drawer.title,
    };
  }
}

/** F39 states. Returns after the case evidence is complete. */
async function captureF39(page, state, record, written, net) {
  const ctx = { formSelector: F39_FORM, footerSelector: F39_FOOTER };
  await page.click('[data-assignment-offer-action="transfer-and-reschedule"]');
  await page.waitForSelector(`[data-servora-form-drawer="true"] ${F39_FORM}`, { state: 'visible' });
  await page.waitForFunction(() => {
    const select = document.querySelector('form.assignment-transfer-form select[name="assignedTo"]');
    return Boolean(select) && select.options.length > 1;
  });
  record.drawer = {
    open: true,
    title: await promptText(page, '[data-servora-form-drawer="true"] .form-drawer-header h2'),
    dialogCount: await page.locator('[data-servora-form-drawer="true"] [role="dialog"]').count(),
  };
  record.stateEvidence.staffOptions = await page.evaluate(() => {
    const select = document.querySelector('form.assignment-transfer-form select[name="assignedTo"]');
    return select
      ? Array.from(select.options).map((option) => ({ value: option.value, label: option.textContent }))
      : null;
  });
  await settle(page);

  if (state === 'cancel') {
    await applyTextScale(page, record.viewport.textScale);
    await settle(page);
    await page.click(`[data-servora-form-drawer="true"] ${F39_FOOTER} button:has-text("Vazgeç")`);
    await page.waitForSelector('[data-servora-form-drawer="true"]', { state: 'detached' });
    await settle(page);
    record.overflow = await measureOverflow(page, ctx);
    record.stateEvidence.cancel = {
      clicked: 'Vazgeç',
      drawerClosed: (await page.locator('[data-servora-form-drawer="true"]').count()) === 0,
      activeElementAfterClose: await page.evaluate(() => window.__P01.active()),
      bridge: await bridgeState(page),
    };
    await screenshotViewport(page, record, written);
    return;
  }

  let submitted = false;
  if (state === 'pending' || state === 'error' || state === 'refresh') {
    const firstSlotSearch = waitForSlotResponse(page);
    await page.selectOption(`[data-servora-form-drawer="true"] ${F39_FORM} select[name="assignedTo"]`, NEXT_STAFF_ID);
    await firstSlotSearch;
    await page.waitForFunction((staffId) => {
      const select = document.querySelector('form.assignment-transfer-form select[name="assignedTo"]');
      return Boolean(select) && select.value === staffId;
    }, NEXT_STAFF_ID);

    const chip = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('form.assignment-transfer-form .schedule-quick-chip'));
      const preferred = chips.find((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim() === 'Yarın 14:00');
      const chosen = preferred ?? chips[1] ?? chips[0] ?? null;
      if (!chosen) return null;
      chosen.setAttribute('data-p01-time-chip', 'true');
      return {
        label: (chosen.textContent ?? '').replace(/\s+/g, ' ').trim(),
        index: chips.indexOf(chosen),
        total: chips.length,
        ariaPressed: chosen.getAttribute('aria-pressed'),
      };
    });
    if (!chip) throw new Error('no quick-schedule preset chip to change the planned time');
    const secondSlotSearch = waitForSlotResponse(page);
    await page.click('[data-p01-time-chip="true"]');
    await secondSlotSearch;
    await settle(page);
    record.stateEvidence.timeChange = {
      method: 'schedule-quick-preset',
      ...chip,
      value: await page.evaluate(() => {
        const input = document.querySelector('form.assignment-transfer-form input[name="scheduledAt"]');
        return input ? input.value : null;
      }),
    };

    await page.click(`[data-servora-form-drawer="true"] ${F39_FORM} button[type="submit"]`);
    submitted = true;
    if (state === 'pending') {
      await page.waitForFunction(() => {
        const submit = document.querySelector('form.assignment-transfer-form button[type="submit"]');
        return Boolean(submit) && (submit.textContent ?? '').includes('Kaydediliyor');
      });
    } else if (state === 'error') {
      await page.waitForFunction(() => {
        const error = document.querySelector('[data-assignment-transfer-error="submit"]');
        return Boolean(error) && (error.textContent ?? '').includes('Yeni personel bu iş için uygun değil.');
      });
    } else {
      await page.waitForFunction(() => {
        const footer = document.querySelector('form.assignment-transfer-form .review-buttons');
        return Boolean(footer) && (footer.textContent ?? '').includes('En güncel bilgileri yükle');
      });
    }
  }

  await applyTextScale(page, record.viewport.textScale);
  await measureAll(page, ctx, record);
  await screenshotFooter(page, ctx, record, written);
  await screenshotViewport(page, record, written);

  if (submitted) {
    record.stateEvidence.submit = {
      submitted: true,
      transferCalls: (await bridgeState(page)).transferCalls,
      lastPatchInput: (await bridgeState(page)).lastPatchInput,
      transferRequests: net.requests.filter((entry) => entry.startsWith('PATCH')),
    };
  }
  if (state === 'pending') {
    record.stateEvidence.pending = {
      submitted: true,
      primaryLabel: record.footer?.buttons?.find((button) => button.type === 'submit')?.label ?? null,
      drawerStillOpen: (await page.locator('[data-servora-form-drawer="true"]').count()) === 1,
      transferRequests: net.requests.filter((entry) => entry.startsWith('PATCH')),
    };
  }
  if (state === 'error') {
    record.stateEvidence.error = {
      errorText: await promptText(page, `[data-servora-form-drawer="true"] ${F39_FORM} [data-assignment-transfer-error="submit"]`),
      drawerStillOpen: (await page.locator('[data-servora-form-drawer="true"]').count()) === 1,
      footerPrimaryLabel: record.footer?.buttons?.at(-1)?.label ?? null,
    };
  }
  if (state === 'refresh') {
    const staleText = await promptText(page, `[data-servora-form-drawer="true"] ${F39_FORM} [data-assignment-transfer-error="submit"]`);
    await page.click(`[data-servora-form-drawer="true"] ${F39_FOOTER} button:has-text("En güncel bilgileri yükle")`);
    await page.waitForFunction(() => window.__P01_FOOTER_EVIDENCE__.refreshCalls > 0);
    await page.waitForSelector('[data-servora-form-drawer="true"]', { state: 'detached' });
    await settle(page);
    record.stateEvidence.refresh = {
      staleText,
      footerPrimaryLabelBeforeClick: record.footer?.buttons?.at(-1)?.label ?? null,
      clicked: 'En güncel bilgileri yükle',
      refreshCalls: (await bridgeState(page)).refreshCalls,
      drawerClosedAfterRefresh: (await page.locator('[data-servora-form-drawer="true"]').count()) === 0,
      activeElementAfterRefresh: await page.evaluate(() => window.__P01.active()),
      bridge: await bridgeState(page),
    };
  }
  if (state === 'open') {
    record.stateEvidence.open = {
      trigger: 'Personeli ve zamanı birlikte değiştir',
      drawerTitle: record.drawer.title,
      preparedTime: await page.evaluate(() => {
        const input = document.querySelector('form.assignment-transfer-form input[name="scheduledAt"]');
        return input ? input.value : null;
      }),
    };
  }
}

async function runCase(browser, baseUrl, { surface, state, viewport }) {
  const caseId = `${surface}-${state}-${viewport.name}`;
  const caseDir = resolve(outRoot, surface);
  mkdirSync(caseDir, { recursive: true });

  const record = {
    caseId,
    surface,
    state,
    viewport: {
      name: viewport.name,
      width: viewport.width,
      height: viewport.height,
      textScale: viewport.textScale,
      htmlFontSizePx: 16 * viewport.textScale,
    },
    status: 'CAPTURED',
    blockedReason: null,
    run: {
      fixedTime: FIXED_NOW_ISO,
      locale: LOCALE,
      timezone: TIMEZONE,
      chromium: browser.version(),
      reducedMotion: 'reduce',
      url: baseUrl,
    },
    requests: [],
    unexpectedRequests: [],
    pageErrors: [],
    consoleErrors: [],
    drawer: null,
    footer: null,
    keyboard: null,
    hitTest: null,
    overflow: null,
    stateEvidence: {},
    screenshots: { viewport: null, footer: null },
  };
  const written = [];
  const net = { requests: [], unexpected: [], holds: [], pageErrors: [], consoleErrors: [] };
  let context = null;

  try {
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      locale: LOCALE,
      timezoneId: TIMEZONE,
      reducedMotion: 'reduce',
    });
    await context.addInitScript(INIT_SCRIPT);
    const page = await context.newPage();
    await page.clock.setFixedTime(FIXED_NOW);
    attachDiagnostics(page, net);
    await installStubs(page, net, { surface, state });

    await page.goto(`${baseUrl}?surface=${surface}&state=${state}`, { waitUntil: 'load' });
    await page.waitForSelector(`[data-p01-surface="${surface}"]`);
    await page.waitForFunction(() => Boolean(window.__P01_FOOTER_EVIDENCE__));
    await page.evaluate(() => document.fonts.ready);
    await settle(page);

    if (surface === 'f38') await captureF38(page, state, record, written, net);
    else await captureF39(page, state, record, written, net);

    await settle(page);
  } catch (error) {
    record.status = 'BLOCKED';
    record.blockedReason = String(error?.stack ?? error?.message ?? error).split('\n').slice(0, 4).join(' | ');
  } finally {
    record.requests = [...net.requests];
    record.unexpectedRequests = [...net.unexpected];
    record.pageErrors = [...net.pageErrors];
    record.consoleErrors = [...net.consoleErrors];
    for (const hold of net.holds) {
      try { hold.release(); } catch { /* already released */ }
    }
    if (context) await context.close().catch(() => {});
  }

  const relativeJson = `${surface}/${caseId}.json`;
  writeFileSync(resolve(outRoot, relativeJson), `${JSON.stringify(record, null, 2)}\n`);
  written.push(relativeJson);

  return {
    entry: {
      caseId,
      surface,
      state,
      viewport: viewport.name,
      status: record.status,
      blockedReason: record.blockedReason,
      unexpectedRequests: record.unexpectedRequests,
      files: written.map((relativePath) => fileEntry(relativePath)),
    },
    visualMatchesDom: record.footer?.visualMatchesDom ?? null,
  };
}

async function main() {
  mkdirSync(outRoot, { recursive: true });
  const { server, vite, url } = await startServer();
  const browser = await chromium.launch({ headless: true });
  const results = [];
  let failed = false;
  try {
    for (const { surface, states } of SURFACES) {
      for (const state of states) {
        for (const viewport of VIEWPORTS) {
          const result = await runCase(browser, url, { surface, state, viewport });
          results.push(result);
          const label = `${result.entry.caseId}`;
          console.log(`${result.entry.status.padEnd(9)} ${label}${result.entry.status === 'BLOCKED' ? ` :: ${result.entry.blockedReason}` : ''}`);
        }
      }
    }
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
    await vite.close();
  }

  const entries = results.map((result) => result.entry);
  const manifest = {
    run: {
      gitHead: gitOutput('git rev-parse HEAD'),
      gitDirty: (gitOutput('git status --porcelain') ?? '').length > 0,
      gitStatusPorcelain: (gitOutput('git status --porcelain') ?? '').split('\n').filter(Boolean).slice(0, 50),
      node: process.version,
      playwright: JSON.parse(readFileSync(resolve(webRoot, 'node_modules/playwright/package.json'), 'utf8')).version,
      chromium: browser.version(),
      fixedTime: FIXED_NOW_ISO,
      locale: LOCALE,
      timezone: TIMEZONE,
      reducedMotion: 'reduce',
      outDir: outRoot,
      command: 'P01_F38_F39_OUT=<out> node scripts/p01-f38-f39-footer-capture.mjs',
      scriptSha256: {
        'web/scripts/p01-f38-f39-footer-fixture.tsx': sha256(resolve(webRoot, 'scripts/p01-f38-f39-footer-fixture.tsx')),
        'web/scripts/p01-f38-f39-footer-capture.mjs': sha256(resolve(webRoot, 'scripts/p01-f38-f39-footer-capture.mjs')),
      },
    },
    cases: entries,
    summary: {
      cases: entries.length,
      captured: entries.filter((entry) => entry.status === 'CAPTURED').length,
      blocked: entries.filter((entry) => entry.status === 'BLOCKED').length,
      visualMatchesDomTrue: results.filter((result) => result.visualMatchesDom === true).length,
      visualMatchesDomFalse: results.filter((result) => result.visualMatchesDom === false).length,
    },
  };
  writeFileSync(resolve(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(JSON.stringify({
    outDir: outRoot,
    summary: manifest.summary,
    gitDirty: manifest.run.gitDirty,
    chromium: manifest.run.chromium,
  }, null, 2));

  if (manifest.summary.blocked > 0) failed = true;
  if (failed) process.exitCode = 1;
}

await main();
