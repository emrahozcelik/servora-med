/**
 * P-01 Option A scope loader (evidence only, no product code).
 *
 * Built from capture-short-viewport.mjs (the p01-d2-scroll D2 loader plus eight
 * 540 px cases). It adds, without editing the frozen harness:
 *   - OPTA_ENGINE=webkit: launches Playwright WebKit instead of Chromium and
 *     uses Alt+Tab / Alt+Shift+Tab (Safari's "every item" traversal; plain Tab
 *     skips buttons by default) for the keyboard path. CDP
 *     font sizing is Chromium-only, so browserFontSize (fs32) cases are skipped
 *     under WebKit and reported NOT_APPLICABLE.
 *   - OPTA-F40-DRAWER: the harness F40-A-r22 ManagerRecoveryDrawer cases with
 *     the D2 measurement on the drawer footer (drawer-internal scrolling).
 *   - OPTA-R29-ANCHOR: the harness R29-A view-metric case opened with the
 *     #rapor-ayrintilari hash, recording where the focused details heading lands.
 *
 * Original D2 loader description follows.
 *
 * Extends the frozen web/scripts/ui-009-s3b-audit.mjs harness through a
 * node:module registerHooks loader. The harness file is never edited; this
 * loader replaces three load-time markers:
 *
 *   1. `const allCases = ROWS.flatMap(expandRow);` -> D2 case list.
 *   2. `await page.goto(targetUrl.href);`         -> CDP Page.setFontSizes.
 *   3. `    const filePaths = [`                  -> D2 measurement block.
 *
 * Each case measures every visible action button in three reach paths:
 *   (a) KEYBOARD    from the first form field, Tab until the button is focused
 *                   (then Shift+Tab back); position is recorded on arrival.
 *   (b) PROGRAMMATIC scrollTo(0,0) then element.scrollIntoView({block:'nearest'}).
 *   (c) USER SCROLL mouse wheel to the maximum scroll position.
 *
 * Per button it records: rect, overlap with .mobile-bottom-nav, overlap with
 * .mobile-top-bar, (F32) sticky .weekly-editor-actions rect/overlaps, a 5-point
 * elementFromPoint hit test, focused and :focus-visible. Per screen it records
 * the scroll container and the computed scroll-padding of html.
 *
 * Run (from web/):
 *   S3B_OUT=<abs out> node --import <abs loader> scripts/ui-009-s3b-audit.mjs \
 *     --rows D2-F13,D2-F22,D2-R07,D2-F32,D2-F05
 */
import { registerHooks } from 'node:module';

import { AUDIT_ENTITY_IDS } from '../../../../web/scripts/ui-009-s3b-fixtures.mjs';

// Harness-local constants (kept in sync with ui-009-s3b-audit.mjs).
const R22_WEEKLY_REPORT_ID = '50000000-0000-4000-8000-000000000505';
const WEEKLY_DETAIL_READY = '[data-weekly-report-detail="true"] [data-job-detail-section="lifecycle"]';

// ---------------------------------------------------------------------------
// Page-side helpers. Each helper takes ONE argument object (Playwright passes a
// single serialized arg); d2MeasureElement is passed to elementHandle.evaluate,
// which supplies (element, opts).
// ---------------------------------------------------------------------------

function d2MeasureElement(element, opts) {
  const stickySelector = opts && opts.stickySelector ? opts.stickySelector : null;
  const r = element.getBoundingClientRect();
  const points = [
    ['center', (r.left + r.right) / 2, (r.top + r.bottom) / 2],
    ['top', (r.left + r.right) / 2, Math.min(r.bottom - 1, r.top + 6)],
    ['bottom', (r.left + r.right) / 2, Math.max(r.top + 1, r.bottom - 6)],
    ['left', Math.min(r.right - 1, r.left + 6), (r.top + r.bottom) / 2],
    ['right', Math.max(r.left + 1, r.right - 6), (r.top + r.bottom) / 2],
  ];
  const hitPoints = points.map(([name, px, py]) => {
    const hit = document.elementFromPoint(px, py);
    const hitDesc = hit
      ? hit.tagName.toLowerCase() + (typeof hit.className === 'string' && hit.className.trim()
        ? '.' + hit.className.trim().split(/\s+/).slice(0, 2).join('.')
        : '')
      : null;
    return {
      point: name,
      x: px,
      y: py,
      hitsTarget: hit === element || (hit !== null && element.contains(hit)),
      hit: hitDesc,
    };
  });
  const nav = document.querySelector('.mobile-bottom-nav');
  const topBar = document.querySelector('.mobile-top-bar');
  const sticky = stickySelector ? document.querySelector(stickySelector) : null;
  const inModal = element.closest('[role="dialog"]') !== null;
  const navRect = !inModal && nav ? nav.getBoundingClientRect() : null;
  const topRect = !inModal && topBar ? topBar.getBoundingClientRect() : null;
  const stickyRect = !inModal && sticky ? sticky.getBoundingClientRect() : null;
  const overlaps = (a, b) => Boolean(
    a && b && b.width > 0 && b.height > 0
    && a.left < b.right && a.right > b.left
    && a.top < b.bottom && a.bottom > b.top,
  );
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const cs = getComputedStyle(element);
  return {
    label: (element.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    type: element.getAttribute('type') || '',
    disabled: Boolean(element.disabled),
    rect: {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      docX: r.left + window.scrollX,
      docY: r.top + window.scrollY,
    },
    inViewport: r.width > 0 && r.height > 0
      && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw,
    fullyInViewport: r.top >= 0 && r.left >= 0 && r.bottom <= vh && r.right <= vw,
    underMobileBottomNav: overlaps(r, navRect),
    underMobileTopBar: overlaps(r, topRect),
    overlapsStickyActionsBar: overlaps(r, stickyRect),
    insideStickyActionsBar: Boolean(stickySelector && element.closest(stickySelector)),
    hitTestPass: hitPoints.every((p) => p.hitsTarget),
    hitPoints,
    focused: document.activeElement === element,
    focusVisible: element.matches(':focus-visible'),
    outlineStyle: cs.outlineStyle,
    scrollY: window.scrollY,
  };
}

// Every page-side helper below is fully self-contained: Playwright serializes
// only the function passed to page.evaluate/elementHandle.evaluate, so no
// helper may reference another module-scope function.
function d2ScreenInfo(arg) {
  const footerSelector = arg.footerSelector;
  const stickySelector = arg.stickySelector || null;
  const html = document.documentElement;
  const cs = getComputedStyle(html);
  const describe = (el) => {
    const cls = typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
      : '';
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls;
  };
  const footer = document.querySelector(footerSelector);
  let scroller = null;
  let node = footer ? footer.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll')
      && node.scrollHeight > node.clientHeight + 1) {
      scroller = node;
      break;
    }
    node = node.parentElement;
  }
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, visible: r.width > 0 && r.height > 0 };
  };
  const overlaps = (a, b) => Boolean(
    a && b && a.visible && b.visible
    && a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y,
  );
  const nav = rectOf(document.querySelector('.mobile-bottom-nav'));
  const topBar = rectOf(document.querySelector('.mobile-top-bar'));
  const sticky = rectOf(stickySelector ? document.querySelector(stickySelector) : null);
  return {
    document: {
      scrollY: window.scrollY,
      scrollHeight: html.scrollHeight,
      clientHeight: html.clientHeight,
      maxScrollY: Math.max(0, html.scrollHeight - html.clientHeight),
    },
    scrollPadding: {
      top: cs.scrollPaddingTop,
      right: cs.scrollPaddingRight,
      bottom: cs.scrollPaddingBottom,
      left: cs.scrollPaddingLeft,
      behavior: cs.scrollBehavior,
    },
    scroller: scroller
      ? {
          type: 'element',
          selectorHint: describe(scroller),
          overflowY: getComputedStyle(scroller).overflowY,
          scrollTop: scroller.scrollTop,
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          maxScrollTop: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
          rect: rectOf(scroller),
        }
      : {
          type: 'document',
          selectorHint: 'document.documentElement',
          overflowY: getComputedStyle(html).overflowY,
          scrollTop: window.scrollY,
          scrollHeight: html.scrollHeight,
          clientHeight: html.clientHeight,
          maxScrollTop: Math.max(0, html.scrollHeight - html.clientHeight),
          rect: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight, visible: true },
        },
    nav: nav,
    topBar: topBar,
    stickyBar: sticky,
    stickyOverlapsTopBar: overlaps(sticky, topBar),
    stickyOverlapsNav: overlaps(sticky, nav),
    htmlRootFontSize: cs.fontSize,
  };
}

function d2SetScroll(arg) {
  const footerSelector = arg.footerSelector;
  const preset = arg.preset || 'top';
  const html = document.documentElement;
  const footer = document.querySelector(footerSelector);
  let scroller = null;
  let node = footer ? footer.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll')
      && node.scrollHeight > node.clientHeight + 1) {
      scroller = node;
      break;
    }
    node = node.parentElement;
  }
  const max = scroller
    ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    : Math.max(0, html.scrollHeight - html.clientHeight);
  const y = preset === 'middle' ? Math.round(max / 2) : preset === 'bottom' ? max : 0;
  if (scroller) scroller.scrollTop = y;
  else window.scrollTo(0, y);
  return {
    preset,
    requested: y,
    max,
    actual: scroller ? scroller.scrollTop : window.scrollY,
    scrollerType: scroller ? 'element' : 'document',
  };
}

function d2ResetScroll(arg) {
  const footerSelector = arg.footerSelector;
  const html = document.documentElement;
  const footer = document.querySelector(footerSelector);
  let scroller = null;
  let node = footer ? footer.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll')
      && node.scrollHeight > node.clientHeight + 1) {
      scroller = node;
      break;
    }
    node = node.parentElement;
  }
  if (scroller) scroller.scrollTop = 0;
  else window.scrollTo(0, 0);
  return {
    preset: 'top',
    requested: 0,
    actual: scroller ? scroller.scrollTop : window.scrollY,
    scrollerType: scroller ? 'element' : 'document',
  };
}

function d2ScrollTop(arg) {
  const footer = document.querySelector(arg.footerSelector);
  let scroller = null;
  let node = footer ? footer.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll')
      && node.scrollHeight > node.clientHeight + 1) {
      scroller = node;
      break;
    }
    node = node.parentElement;
  }
  return scroller ? scroller.scrollTop : window.scrollY;
}

function d2ScrollState(arg) {
  const html = document.documentElement;
  const footer = document.querySelector(arg.footerSelector);
  let scroller = null;
  let node = footer ? footer.parentElement : null;
  while (node && node !== document.body && node !== document.documentElement) {
    const s = getComputedStyle(node);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll')
      && node.scrollHeight > node.clientHeight + 1) {
      scroller = node;
      break;
    }
    node = node.parentElement;
  }
  return {
    windowY: window.scrollY,
    scrollerType: scroller ? 'element' : 'document',
    scrollTop: scroller ? scroller.scrollTop : window.scrollY,
    maxScrollTop: scroller
      ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      : Math.max(0, html.scrollHeight - html.clientHeight),
    atMax: (scroller ? scroller.scrollTop : window.scrollY)
      >= (scroller
        ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        : Math.max(0, html.scrollHeight - html.clientHeight)) - 1,
  };
}

function d2StickyState(arg) {
  const stickySelector = arg.stickySelector;
  const el = stickySelector ? document.querySelector(stickySelector) : null;
  if (!el) return null;
  const rectOf = (node) => {
    if (!node) return null;
    const r = node.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, visible: r.width > 0 && r.height > 0 };
  };
  const overlaps = (a, b) => Boolean(
    a && b && a.visible && b.visible
    && a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y,
  );
  const r = rectOf(el);
  const top = rectOf(document.querySelector('.mobile-top-bar'));
  const nav = rectOf(document.querySelector('.mobile-bottom-nav'));
  const cs = getComputedStyle(el);
  return {
    selector: stickySelector,
    rect: r,
    top: r ? r.y : null,
    bottom: r ? r.y + r.height : null,
    position: cs.position,
    bottomCss: cs.bottom,
    zIndex: cs.zIndex,
    overlapsTopBar: overlaps(r, top),
    overlapsNav: overlaps(r, nav),
    topBarRect: top,
    navRect: nav,
  };
}

function d2ActiveInfo(arg) {
  const el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) {
    return { done: true, reason: 'body' };
  }
  const footer = arg.footerSelector ? document.querySelector(arg.footerSelector) : null;
  const name = (el.getAttribute('aria-label') || el.innerText || '')
    .trim().replace(/\s+/g, ' ').slice(0, 80);
  return {
    done: false,
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    name: name,
    inFooter: Boolean(footer && footer.contains(el) && el.tagName === 'BUTTON'),
  };
}

function d2FocusFirstField(arg) {
  const selector = arg.selector;
  const el = document.querySelector(selector);
  if (!el) return { found: false, selector };
  el.focus({ preventScroll: true });
  const r = el.getBoundingClientRect();
  const label = (el.getAttribute('aria-label')
    || (el.labels && el.labels[0] ? el.labels[0].innerText : '')
    || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  return {
    found: true,
    selector,
    mode: 'field',
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    label,
    focused: document.activeElement === el,
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    scrollY: window.scrollY,
  };
}

function d2FocusFirstTabbable(arg) {
  const rootSelector = arg.rootSelector || 'main';
  const root = document.querySelector(rootSelector) || document.body;
  const nodes = root.querySelectorAll('a[href], button, input, select, textarea, [tabindex]');
  for (const el of nodes) {
    if (el.disabled) continue;
    if (el.getAttribute('tabindex') === '-1') continue;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    el.focus({ preventScroll: true });
    const label = (el.getAttribute('aria-label') || el.innerText || '')
      .trim().replace(/\s+/g, ' ').slice(0, 80);
    return {
      found: true,
      selector: rootSelector,
      mode: 'first-tabbable',
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      label,
      focused: document.activeElement === el,
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      scrollY: window.scrollY,
    };
  }
  return { found: false, selector: rootSelector };
}

// ---------------------------------------------------------------------------
// Case matrix.
// ---------------------------------------------------------------------------

const D2_VP_320 = { width: 320, height: 800 };
const D2_VP_390 = { width: 390, height: 844 };
const D2_VP_720 = { width: 720, height: 844 };
const D2_VP_800 = { width: 800, height: 844 };

function makeD2Case(spec) {
  return {
    kind: spec.open ? 'surface' : 'route',
    caseId: spec.row + '-' + spec.role.toLowerCase() + '-' + spec.state + '-'
      + spec.viewport.width + 'x' + spec.viewport.height,
    row: spec.row,
    route: spec.route,
    role: spec.role,
    state: spec.state,
    apiState: spec.apiState || 'populated',
    viewport: spec.viewport,
    ...(spec.textScale ? { textScale: spec.textScale } : {}),
    ...(spec.browserFontSize ? { browserFontSize: spec.browserFontSize } : {}),
    readySelector: spec.readySelector,
    surfaceSelector: spec.surfaceSelector,
    footerSelector: spec.footerSelector,
    isModal: Boolean(spec.isModal),
    ...(spec.open ? { open: spec.open } : {}),
    runKeyboard: false,
    d2: spec.d2 || {},
  };
}

const D2_CASES = [];

// 1. F13 / R42 ContactDetailView.
const f13Base = {
  row: 'D2-F13',
  role: 'ADMIN',
  route: '/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1 + '/contacts/' + AUDIT_ENTITY_IDS.CONTACT_2,
  readySelector: 'main.customer-detail form.record-form input#contact-name',
  surfaceSelector: 'main.customer-detail form.record-form',
  footerSelector: 'main.customer-detail form.record-form .form-actions',
  d2: { firstFieldSelector: '#contact-name' },
};
D2_CASES.push(
  makeD2Case({ ...f13Base, viewport: D2_VP_320, state: 'open' }),
  makeD2Case({ ...f13Base, viewport: D2_VP_390, state: 'open' }),
  makeD2Case({ ...f13Base, viewport: D2_VP_720, state: 'open' }),
  makeD2Case({ ...f13Base, viewport: D2_VP_390, textScale: 200, state: 'open-text200' }),
  makeD2Case({ ...f13Base, viewport: D2_VP_720, textScale: 200, state: 'open-text200' }),
  // Source: canManage = user.role !== 'STAFF' (AppRouter.tsx:318) gates the whole
  // form, so the footer is not role-invariant. Capture MANAGER to confirm the
  // same geometry and record STAFF as not applicable instead of guessing.
  makeD2Case({ ...f13Base, role: 'MANAGER', viewport: D2_VP_390, state: 'open' }),
  makeD2Case({
    ...f13Base,
    role: 'STAFF',
    viewport: D2_VP_390,
    state: 'open-staff-no-form',
    readySelector: 'main.customer-detail dl.record-facts',
    d2: {
      skipReason: 'STAFF has canManage=false (AppRouter.tsx:318), so ContactDetailView renders the read-only dl.record-facts instead of form.record-form/.form-actions (ContactManagement.tsx:116-123); there is no action button to measure.',
    },
  }),
);

// 2. F22 / R41 ContactCreateForm with initial scroll top/middle/bottom.
const f22Base = {
  row: 'D2-F22',
  role: 'ADMIN',
  route: '/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1,
  readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
  surfaceSelector: 'section.inline-record-form',
  footerSelector: 'section.inline-record-form .form-actions',
  open: async (page) => {
    await page.locator('section.contact-section').getByRole('button', { name: 'İlgili kişi ekle' }).click();
    await page.locator('section.inline-record-form #new-contact-name').waitFor();
  },
};
for (const vp of [D2_VP_320, D2_VP_390, D2_VP_720]) {
  for (const preset of ['top', 'middle', 'bottom']) {
    D2_CASES.push(makeD2Case({
      ...f22Base,
      viewport: vp,
      state: 'open-' + preset,
      d2: { firstFieldSelector: '#new-contact-name', scrollPreset: preset },
    }));
  }
}
for (const vp of [D2_VP_390, D2_VP_720]) {
  for (const preset of ['top', 'middle', 'bottom']) {
    D2_CASES.push(makeD2Case({
      ...f22Base,
      viewport: vp,
      textScale: 200,
      state: 'open-text200-' + preset,
      d2: { firstFieldSelector: '#new-contact-name', scrollPreset: preset },
    }));
  }
}

// 3. R07 /settings/profile photo actions (empty-avatar fixture: one button).
const r07Base = {
  row: 'D2-R07',
  role: 'ADMIN',
  route: '/settings/profile',
  readySelector: 'main.settings-workspace .profile-photo-region .profile-photo-actions',
  surfaceSelector: 'main.settings-workspace .profile-photo-region',
  footerSelector: 'main.settings-workspace .profile-photo-region .profile-photo-actions',
  // No form field exists in this region; the practical keyboard entry is the
  // first tabbable control of the settings workspace, then Tab into the region.
  d2: { firstFieldSelector: null, startRootSelector: 'main.settings-workspace' },
};
D2_CASES.push(
  makeD2Case({ ...r07Base, viewport: D2_VP_320, state: 'open' }),
  makeD2Case({ ...r07Base, viewport: D2_VP_390, state: 'open' }),
  makeD2Case({ ...r07Base, viewport: D2_VP_720, state: 'open' }),
  makeD2Case({ ...r07Base, viewport: D2_VP_390, textScale: 200, state: 'open-text200' }),
  makeD2Case({ ...r07Base, viewport: D2_VP_720, textScale: 200, state: 'open-text200' }),
);

// 4. F32 / R22.5 weekly report editor, 200% text + 32px browser font + 100% control.
const f32Base = {
  row: 'D2-F32',
  role: 'STAFF',
  route: '/jobs/' + R22_WEEKLY_REPORT_ID,
  apiState: 'in-progress-empty-weekly',
  readySelector: WEEKLY_DETAIL_READY,
  surfaceSelector: 'section.weekly-report-editor',
  footerSelector: 'section.weekly-report-editor .weekly-editor-actions.form-actions',
  open: async (page) => {
    await page.locator('section.weekly-report-editor .weekly-editor-actions.form-actions').waitFor();
  },
  d2: {
    firstFieldSelector: 'section.weekly-report-editor form textarea',
    stickySelector: '.weekly-editor-actions',
  },
};
D2_CASES.push(
  makeD2Case({ ...f32Base, viewport: D2_VP_390, textScale: 200, state: 'open-text200' }),
  makeD2Case({ ...f32Base, viewport: D2_VP_720, textScale: 200, state: 'open-text200' }),
  makeD2Case({ ...f32Base, viewport: D2_VP_800, browserFontSize: 32, state: 'open-fs32' }),
  makeD2Case({ ...f32Base, viewport: D2_VP_390, state: 'open' }),
  makeD2Case({ ...f32Base, viewport: D2_VP_720, state: 'open' }),
  makeD2Case({ ...f32Base, viewport: D2_VP_800, state: 'open' }),
);

// 5. FD-1: F05 /jobs/new-task STAFF 720x844.
D2_CASES.push(makeD2Case({
  row: 'D2-F05',
  role: 'STAFF',
  route: '/jobs/new-task',
  readySelector: 'form.task-form.job-create-form .form-actions',
  surfaceSelector: 'form.task-form.job-create-form',
  footerSelector: 'form.task-form.job-create-form .form-actions',
  viewport: D2_VP_720,
  state: 'open',
  d2: { firstFieldSelector: '#task-title' },
}));

// Option A short-viewport risk check (max-height 540px): combined
// scroll-padding top + bottom must still leave a usable focus band.
for (const vp of [{ width: 390, height: 540 }, { width: 720, height: 540 }]) {
  for (const textScale of [0, 200]) {
    const state = textScale ? 'open-text200' : 'open';
    D2_CASES.push(
      makeD2Case({ ...f13Base, row: 'D2-SHORT-F13', viewport: vp, ...(textScale ? { textScale } : {}), state }),
      makeD2Case({
        row: 'D2-SHORT-F05', role: 'STAFF', route: '/jobs/new-task',
        readySelector: 'form.task-form.job-create-form .form-actions',
        surfaceSelector: 'form.task-form.job-create-form',
        footerSelector: 'form.task-form.job-create-form .form-actions',
        viewport: vp, ...(textScale ? { textScale } : {}), state,
        d2: { firstFieldSelector: '#task-title' },
      }),
    );
  }
}

// ---------------------------------------------------------------------------
// Load-time harness extensions.
// ---------------------------------------------------------------------------

registerHooks({
  load(url, context, nextLoad) {
    const module = nextLoad(url, context);
    if (!url.endsWith('/web/scripts/ui-009-s3b-audit.mjs')) return module;

    let source = Buffer.from(module.source).toString();
    function replace(marker, replacement) {
      if (source.split(marker).length !== 2) {
        throw new Error('Unexpected marker count for: ' + marker);
      }
      source = source.replace(marker, replacement);
    }

    replace(
      'const allCases = ROWS.flatMap(expandRow);',
      `const D2_VP_320 = ${JSON.stringify(D2_VP_320)};
const D2_VP_390 = ${JSON.stringify(D2_VP_390)};
const D2_VP_720 = ${JSON.stringify(D2_VP_720)};
const D2_VP_800 = ${JSON.stringify(D2_VP_800)};

const d2MeasureElement = ${d2MeasureElement.toString()};
const d2ScreenInfo = ${d2ScreenInfo.toString()};
const d2SetScroll = ${d2SetScroll.toString()};
const d2ResetScroll = ${d2ResetScroll.toString()};
const d2ScrollTop = ${d2ScrollTop.toString()};
const d2ScrollState = ${d2ScrollState.toString()};
const d2StickyState = ${d2StickyState.toString()};
const d2ActiveInfo = ${d2ActiveInfo.toString()};
const d2FocusFirstField = ${d2FocusFirstField.toString()};
const d2FocusFirstTabbable = ${d2FocusFirstTabbable.toString()};
const makeD2Case = ${makeD2Case.toString()};
const D2_CASES = ${JSON.stringify(
  D2_CASES.map((c) => {
    const { open, ...rest } = c;
    return rest;
  }),
)};

// open() callbacks cannot be serialized into source; reattach by caseId.
const D2_OPEN_BY_ID = {
  ${D2_CASES.filter((c) => c.open).map((c) => `${JSON.stringify(c.caseId)}: ${c.open.toString()}`).join(',\n  ')}
};
for (const c of D2_CASES) {
  if (D2_OPEN_BY_ID[c.caseId]) c.open = D2_OPEN_BY_ID[c.caseId];
}

const OPTA_HARNESS = ROWS.flatMap(expandRow);
const OPTA_DRAWER = OPTA_HARNESS
  .filter((c) => /^F40-A-r22-(open|open-decision-reschedule)-(390x844|320x800|text200-390x844)$/.test(c.caseId))
  .map((c) => ({
    ...c,
    caseId: 'OPTA-' + c.caseId,
    row: 'OPTA-F40-DRAWER',
    footerSelector: '[data-servora-form-drawer="true"] [role="dialog"] .manager-recovery-footer',
    runKeyboard: false,
    d2: { firstFieldSelector: '[data-servora-form-drawer="true"] [role="dialog"] input[name="manager-recovery-decision"]:checked, [data-servora-form-drawer="true"] [role="dialog"] input[name="manager-recovery-decision"]' },
  }));
const OPTA_ANCHOR = OPTA_HARNESS
  .filter((c) => /^R29-A-view-metric-/.test(c.caseId))
  .map((c) => ({
    ...c,
    caseId: 'OPTA-' + c.caseId,
    row: 'OPTA-R29-ANCHOR',
    route: '/reports/interventions?metric=REASONS#rapor-ayrintilari',
    runKeyboard: false,
    anchorProbe: true,
  }));
for (const c of D2_CASES) {
  if (process.env.OPTA_ENGINE === 'webkit' && c.browserFontSize) {
    c.notApplicableReason = 'CDP Page.setFontSizes is Chromium-only; browser font size cases are not reproducible in WebKit.';
  }
}
const allCases = [...D2_CASES, ...OPTA_DRAWER, ...OPTA_ANCHOR];`,
    );

    replace(
      '    await page.goto(targetUrl.href);',
      `    const cdpSession = process.env.OPTA_ENGINE === 'webkit' ? { send: async () => ({}) } : await page.context().newCDPSession(page);
    await cdpSession.send('Page.enable');
    await cdpSession.send('Page.setFontSizes', { fontSizes: { standard: caseDef.browserFontSize || 16, fixed: caseDef.browserFontSize || 16 } });
    if (caseDef.anchorProbe) {
      // Record where each focus lands at the moment the app moves focus (the
      // harness's later full-page screenshot resets the scroll position).
      await page.addInitScript(() => {
        window.__optaFocusLog = [];
        document.addEventListener('focusin', (event) => {
          const el = event.target;
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const r = el.getBoundingClientRect();
            const tb = document.querySelector('.mobile-top-bar');
            const nb = document.querySelector('.mobile-bottom-nav');
            const t = tb ? tb.getBoundingClientRect() : null;
            const n = nb ? nb.getBoundingClientRect() : null;
            window.__optaFocusLog.push({
              target: el.tagName ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') : String(el),
              rect: { y: r.y, height: r.height, bottom: r.bottom },
              scrollY: window.scrollY,
              topBarBottom: t ? t.bottom : null,
              navTop: n ? n.top : null,
              underTopBar: Boolean(t && r.top < t.bottom),
              underBottomNav: Boolean(n && r.bottom > n.top),
              inViewport: r.bottom > 0 && r.top < window.innerHeight,
            });
          }));
        }, true);
      });
    }
    await page.goto(targetUrl.href);
    await cdpSession.send('Page.setFontSizes', { fontSizes: { standard: caseDef.browserFontSize || 16, fixed: caseDef.browserFontSize || 16 } });`,
    );

    replace("hmr: false, ws: { host: '127.0.0.1' }", "hmr: false, ws: false");
    replace(
      'const browser = await chromium.launch();',
      "const browser = await (process.env.OPTA_ENGINE === 'webkit' ? require('playwright').webkit : chromium).launch();",
    );

    // Leave the anchor's native focus scroll in place. The generic page
    // screenshot otherwise resets scroll to zero before this probe can read it.
    replace(
      "      } else {\n        await page.evaluate(() => window.scrollTo(0, 0));\n      }",
      "      } else if (!caseDef.anchorProbe) {\n        await page.evaluate(() => window.scrollTo(0, 0));\n      }",
    );
    replace(
      "    await page.screenshot({ path: viewportPath, animations: 'disabled' });",
      `    let anchor = null;
    if (caseDef.anchorProbe) {
      await page.waitForFunction(() => document.activeElement?.id === 'intervention-report-detail-heading');
      anchor = await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const el = document.activeElement;
        const r = el ? el.getBoundingClientRect() : null;
        const topBar = document.querySelector('.mobile-top-bar');
        const nav = document.querySelector('.mobile-bottom-nav');
        const tb = topBar ? topBar.getBoundingClientRect() : null;
        const nb = nav ? nav.getBoundingClientRect() : null;
        return {
          hash: location.hash,
          active: el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') : null,
          activeText: el ? (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 80) : null,
          rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom } : null,
          topBarBottom: tb ? tb.bottom : null,
          navTop: nb ? nb.top : null,
          viewportHeight: window.innerHeight,
          scrollY: window.scrollY,
          htmlScrollPaddingTop: getComputedStyle(document.documentElement).scrollPaddingTop,
          htmlScrollPaddingBottom: getComputedStyle(document.documentElement).scrollPaddingBottom,
          underTopBar: Boolean(r && tb && r.top < tb.bottom),
          underBottomNav: Boolean(r && nb && r.bottom > nb.top),
          inViewport: Boolean(r && r.bottom > 0 && r.top < window.innerHeight),
          note: 'Measured after native anchor focus and before generic audit screenshots.',
          focusLog: window.__optaFocusLog || [],
        };
      });
    }
    await page.screenshot({ path: viewportPath, animations: 'disabled' });`,
    );

    replace(
      '    const filePaths = [',
      `    const extraFiles = [];
    if (anchor) {
      const anchorRel = row + '/' + prefix + '-anchor.json';
      mkdirSync(resolve(outDir, row), { recursive: true });
      writeFileSync(resolve(outDir, anchorRel), JSON.stringify(anchor, null, 2) + '\\n');
      extraFiles.push(anchorRel);
    }
    if (caseDef.d2) {
      const d2 = caseDef.d2;
      // A fullPage screenshot resets the CDP default font size (verified: 32px
      // -> 16px after page.screenshot({fullPage:true})). Re-apply before
      // measuring so browserFontSize cases measure the intended 32px root.
      if (caseDef.browserFontSize && caseDef.browserFontSize !== 16) {
        await cdpSession.send('Page.setFontSizes', {
          fontSizes: { standard: caseDef.browserFontSize, fixed: caseDef.browserFontSize },
        });
      }
      // Optional evidence-only probe: D2_PROBE_CSS=<file> injects a candidate
      // stylesheet after load (no product file changes) to size a shared fix.
      if (process.env.D2_PROBE_CSS) {
        await page.addStyleTag({ content: readFileSync(process.env.D2_PROBE_CSS, 'utf8') });
        await page.waitForTimeout(50);
      }
      const d2Dir = resolve(outDir, row);
      mkdirSync(d2Dir, { recursive: true });
      const d2File = row + '/' + prefix + '-d2.json';
      const d2Shots = [];
      const shot = async (label) => {
        const rel = row + '/' + prefix + '-d2-' + label + '.png';
        await page.screenshot({ path: resolve(outDir, rel), animations: 'disabled' }).catch(() => {});
        if (existsSync(resolve(outDir, rel))) d2Shots.push(rel);
        return rel;
      };
      const d2Result = {
        caseId: caseId,
        row: row,
        role: role,
        state: state,
        route: route,
        viewport: viewport.width + 'x' + viewport.height,
        textScale: textScale || 100,
        browserFontSize: caseDef.browserFontSize || 16,
        captureStatus: 'CAPTURED',
        d2Config: {
          firstFieldSelector: d2.firstFieldSelector || null,
          startMode: d2.firstFieldSelector ? 'field' : 'first-tabbable',
          startRootSelector: d2.startRootSelector || null,
          scrollPreset: d2.scrollPreset || 'top',
          stickySelector: d2.stickySelector || null,
        },
        screen: null,
        paths: {},
        notes: [],
      };

      if (d2.skipReason) {
        d2Result.captureStatus = 'NOT_APPLICABLE';
        d2Result.skipReason = d2.skipReason;
      } else {
        const footer = page.locator(caseDef.footerSelector).first();
        await footer.waitFor();
        d2Result.screen = await page.evaluate(d2ScreenInfo, {
          footerSelector: caseDef.footerSelector,
          stickySelector: d2.stickySelector || null,
        });

        // (a) KEYBOARD: set the initial scroll, focus the first field without
        // scrolling, then let the browser's own focus scrolling do the work.
        try {
          const preset = d2.scrollPreset || 'top';
          const setScroll = await page.evaluate(d2SetScroll, {
            footerSelector: caseDef.footerSelector,
            preset: preset,
          });
          const start = d2.firstFieldSelector
            ? await page.evaluate(d2FocusFirstField, { selector: d2.firstFieldSelector })
            : await page.evaluate(d2FocusFirstTabbable, { rootSelector: d2.startRootSelector || 'main' });
          const forward = [];
          const reverse = [];
          let reached = false;
          let forwardStop = 'limit';
          for (let i = 0; i < 120; i += 1) {
            await page.keyboard.press(process.env.OPTA_ENGINE === 'webkit' ? 'Alt+Tab' : 'Tab');
            const info = await page.evaluate(d2ActiveInfo, { footerSelector: caseDef.footerSelector });
            if (info.done) { forwardStop = info.reason; break; }
            if (info.inFooter) {
              reached = true;
              const handle = await page.evaluateHandle(() => document.activeElement);
              const measured = await handle.evaluate(d2MeasureElement, {
                stickySelector: d2.stickySelector || null,
              });
              const sticky = d2.stickySelector
                ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector })
                : null;
              forward.push({ step: i + 1, activeName: info.name, ...measured, stickyBar: sticky });
              await shot('a-fwd-' + forward.length);
            } else if (reached) {
              forwardStop = 'left-footer';
              break;
            }
          }
          if (reached) {
            await page.keyboard.press(process.env.OPTA_ENGINE === 'webkit' ? 'Alt+Tab' : 'Tab');
            let reverseStop = 'limit';
            for (let i = 0; i < 120; i += 1) {
              await page.keyboard.press(process.env.OPTA_ENGINE === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab');
              const info = await page.evaluate(d2ActiveInfo, { footerSelector: caseDef.footerSelector });
              if (info.done) { reverseStop = info.reason; break; }
              if (info.inFooter) {
                const handle = await page.evaluateHandle(() => document.activeElement);
                const measured = await handle.evaluate(d2MeasureElement, {
                  stickySelector: d2.stickySelector || null,
                });
                const sticky = d2.stickySelector
                  ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector })
                  : null;
                reverse.push({ step: i + 1, activeName: info.name, ...measured, stickyBar: sticky });
                await shot('a-rev-' + reverse.length);
              } else if (reverse.length > 0) {
                reverseStop = 'left-footer';
                break;
              }
            }
            d2Result.paths.a = {
              preset: preset,
              setScroll: setScroll,
              start: start,
              reached: reached,
              forwardStop: forwardStop,
              forward: forward,
              reverseStop: reverseStop,
              reverse: reverse,
              stickyBar: d2.stickySelector ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector }) : null,
            };
          } else {
            d2Result.paths.a = {
              preset: preset,
              setScroll: setScroll,
              start: start,
              reached: false,
              forwardStop: forwardStop,
              forward: [],
              reverse: [],
              stickyBar: d2.stickySelector ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector }) : null,
            };
          }
        } catch (err) {
          d2Result.paths.a = { error: String((err && err.message) || err) };
        }

        // (b) PROGRAMMATIC: scrollTo(0,0) then element.scrollIntoView({block:'nearest'}).
        try {
          if (process.env.OPTA_PROGRAMMATIC_FOCUS === 'neutral') {
            // Isolate this path from WebKit's later re-reveal of a text input
            // left focused by the preceding keyboard path.
            await page.evaluate(async () => {
              if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
              await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            });
          }
          const buttons = footer.locator('button:visible');
          const count = await buttons.count();
          const list = [];
          for (let i = 0; i < count; i += 1) {
            await page.evaluate(d2ResetScroll, { footerSelector: caseDef.footerSelector });
            await buttons.nth(i).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
            const measured = await buttons.nth(i).evaluate(d2MeasureElement, {
              stickySelector: d2.stickySelector || null,
            });
            const sticky = d2.stickySelector
              ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector })
              : null;
            list.push({ index: i, ...measured, stickyBar: sticky });
            await shot('b-' + (i + 1));
          }
          d2Result.paths.b = {
            buttonCount: count,
            buttons: list,
            endScroll: await page.evaluate(d2ScrollState, { footerSelector: caseDef.footerSelector }),
          };
        } catch (err) {
          d2Result.paths.b = { error: String((err && err.message) || err) };
        }

        // (c) USER SCROLL: mouse wheel to the maximum scroll position.
        try {
          const buttons = footer.locator('button:visible');
          const count = await buttons.count();
          await page.evaluate(d2ResetScroll, { footerSelector: caseDef.footerSelector });
          const info = await page.evaluate(d2ScreenInfo, {
            footerSelector: caseDef.footerSelector,
            stickySelector: d2.stickySelector || null,
          });
          const rect = info.scroller.rect;
          const mx = Math.min(Math.max(rect.x + rect.width / 2, 1), viewport.width - 1);
          const my = Math.min(Math.max(rect.y + rect.height / 2, 1), viewport.height - 1);
          await page.mouse.move(mx, my);
          const wheelSteps = [];
          let last = -1;
          for (let i = 0; i < 80; i += 1) {
            const top = await page.evaluate(d2ScrollTop, { footerSelector: caseDef.footerSelector });
            wheelSteps.push(top);
            if (top === last) break;
            last = top;
            await page.mouse.wheel(0, 1200);
            await page.waitForTimeout(60);
          }
          const endScroll = await page.evaluate(d2ScrollState, { footerSelector: caseDef.footerSelector });
          const list = [];
          for (let i = 0; i < count; i += 1) {
            const measured = await buttons.nth(i).evaluate(d2MeasureElement, {
              stickySelector: d2.stickySelector || null,
            });
            list.push({ index: i, ...measured });
          }
          d2Result.paths.c = {
            mouse: { x: mx, y: my },
            wheelSteps: wheelSteps,
            endScroll: endScroll,
            buttons: list,
            stickyBar: d2.stickySelector ? await page.evaluate(d2StickyState, { stickySelector: d2.stickySelector }) : null,
          };
          await shot('c');
        } catch (err) {
          d2Result.paths.c = { error: String((err && err.message) || err) };
        }
      }

      writeFileSync(resolve(outDir, d2File), JSON.stringify(d2Result, null, 2) + '\\n');
      extraFiles.push(d2File, ...d2Shots);
    }

    const filePaths = [
      ...extraFiles,`,
    );

    return { ...module, source };
  },
});
