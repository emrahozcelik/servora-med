/**
 * UI-009 P-01 Final E supplemental capture loader.
 *
 * Extends the frozen S3-B harness (web/scripts/ui-009-s3b-audit.mjs) without
 * editing it. The harness is loaded through a `node:module` registerHooks load
 * hook that string-replaces three markers in the harness source at load time:
 *
 *   1. `const allCases = ROWS.flatMap(expandRow);`
 *      -> Final E case matrix (forms + list states) and its row expansion.
 *   2. `    const user = buildUser(role, caseDef.capabilities || {});`
 *      -> also injects `mustChangePassword` for the F16 password screen.
 *   3. `    const filePaths = [`
 *      -> inserts per-case action-group measurement and writes `<prefix>-e.json`.
 *
 * Run from `web/`:
 *   S3B_OUT=<abs out> node --import <abs path to this file> scripts/ui-009-s3b-audit.mjs \
 *     --rows R02,R15,R16,R17,R18,R19,R23,R36,R37,R40,R43
 *
 * This file never judges PASS/FAIL. It records CAPTURED observations.
 */

import { registerHooks } from 'node:module';

const E_VIEWPORTS = [
  { width: 320, height: 800, textScale: 0 },
  { width: 390, height: 844, textScale: 0 },
  { width: 720, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

/** List rows are captured at the two widths the P-01 E brief asks for. */
const E_LIST_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
];

function makeECases(specs) {
  const cases = [];
  for (const spec of specs) {
    for (const vp of spec.viewports) {
      if (spec.notApplicableReason) {
        cases.push({
          caseId: `${spec.row}-${spec.state}-${vp.width}x${vp.height}`,
          row: spec.row,
          route: spec.route,
          role: spec.role,
          state: spec.state,
          apiState: spec.apiState ?? 'populated',
          viewport: { width: vp.width, height: vp.height },
          notApplicableReason: spec.notApplicableReason,
        });
        continue;
      }
      const state = vp.textScale ? `${spec.state}-text200` : spec.state;
      const suffix = vp.textScale
        ? `-text200-${vp.width}x${vp.height}`
        : `-${vp.width}x${vp.height}`;
      cases.push({
        kind: 'route',
        caseId: `${spec.row}-${spec.state}${suffix}`,
        row: spec.row,
        route: spec.route,
        role: spec.role,
        state,
        apiState: spec.apiState ?? 'populated',
        viewport: { width: vp.width, height: vp.height },
        ...(vp.textScale ? { textScale: vp.textScale } : {}),
        readySelector: spec.readySelector,
        footerSelector: spec.footerSelector ?? null,
        measureMode: spec.measureMode ?? 'footer',
        panelSelectors: spec.panelSelectors ?? null,
        rowSelector: spec.rowSelector ?? null,
        paginationSelector: spec.paginationSelector ?? null,
        skipAriaBusy: Boolean(spec.skipAriaBusy),
        ...(spec.act ? { act: spec.act } : {}),
        ...(spec.waitSelector ? { waitSelector: spec.waitSelector } : {}),
        ...(spec.caseHandler ? { caseHandler: spec.caseHandler } : {}),
        ...(spec.mustChangePassword ? { mustChangePassword: true } : {}),
        ...(spec.roleGate ? { roleGate: spec.roleGate } : {}),
        runKeyboard: false,
      });
    }
  }
  return cases;
}

/**
 * Per-case measurement. Runs in Node after the harness has taken its own
 * screenshots and written its probe JSON. It never throws by design; the
 * injected caller also wraps it in try/catch so a measurement bug cannot turn
 * a real capture into a BLOCKED case.
 *
 * Browser-side evaluation callbacks are self-contained (Playwright serializes
 * them); they must not close over Node-side variables.
 */
async function captureEMetrics(page, caseDef, ctx) {
  const { caseId, row, role, state, viewport, textScale } = ctx;
  const result = {
    caseId,
    row,
    role,
    state,
    viewport: `${viewport.width}x${viewport.height}`,
    textScale: textScale || 100,
    captureStatus: 'CAPTURED',
    measureMode: caseDef.measureMode || 'footer',
    docOverflow: null,
    header: null,
    footer: null,
    panels: [],
    rowActions: null,
    pagination: null,
    keyboard: null,
    notes: [],
  };

  if (caseDef.roleGate) result.notes.push(caseDef.roleGate);

  const measureElement = async (locator) => locator.evaluate((element) => {
    const r = element.getBoundingClientRect();
    const pad = 6;
    const pts = [
      ['center', r.left + r.width / 2, r.top + r.height / 2],
      ['top', r.left + r.width / 2, r.top + Math.min(pad, r.height / 2)],
      ['bottom', r.left + r.width / 2, r.bottom - Math.min(pad, r.height / 2)],
      ['left', r.left + Math.min(pad, r.width / 2), r.top + r.height / 2],
      ['right', r.right - Math.min(pad, r.width / 2), r.top + r.height / 2],
    ];
    const hitPoints = pts.map(([name, px, py]) => {
      const hit = document.elementFromPoint(px, py);
      const hitsTarget = hit === element || (hit !== null && element.contains(hit));
      return { point: name, x: px, y: py, hitsTarget };
    });
    const nav = document.querySelector('.mobile-bottom-nav');
    const topBar = document.querySelector('.mobile-top-bar') || document.querySelector('.desktop-shell-topbar');
    const inModal = element.closest('[role="dialog"]') !== null;
    const navRect = !inModal && nav ? nav.getBoundingClientRect() : null;
    const topRect = !inModal && topBar ? topBar.getBoundingClientRect() : null;
    const overlaps = (a, b) => Boolean(
      a && b && b.width > 0 && b.height > 0
      && a.left < b.right && a.right > b.left
      && a.top < b.bottom && a.bottom > b.top
    );
    const classes = typeof element.className === 'string' ? element.className.trim() : '';
    return {
      label: (element.innerText || element.getAttribute('aria-label') || '')
        .trim().replace(/\s+/g, ' '),
      tag: element.tagName.toLowerCase(),
      type: element.getAttribute('type') || '',
      classes,
      role: element.getAttribute('role') || null,
      href: element.getAttribute('href') || null,
      primary: /\bprimary-button\b/.test(classes),
      secondary: /\bsecondary-button\b/.test(classes),
      disabled: Boolean(element.disabled || element.getAttribute('aria-disabled') === 'true'),
      width: r.width,
      height: r.height,
      docX: r.left + window.scrollX,
      docY: r.top + window.scrollY,
      minTarget44: r.width >= 44 && r.height >= 44,
      navOverlap: overlaps(r, navRect),
      topBarOverlap: overlaps(r, topRect),
      focused: document.activeElement === element,
      focusVisible: element.matches(':focus-visible'),
      outline: getComputedStyle(element).outlineStyle,
      hitTest: hitPoints.every((p) => p.hitsTarget),
      hitPoints,
    };
  });

  const centerControl = async (locator) => {
    // Center the control first: scrollIntoViewIfNeeded() leaves an element
    // that already touches the viewport edge where it is, which can put it
    // under the fixed mobile bottom nav and fake a nav overlap.
    await locator.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
    }).catch(() => {});
    await locator.scrollIntoViewIfNeeded().catch(() => {});
  };

  const measureGroup = async (locator) => {
    const controls = locator.locator('button:visible, a[href]:visible');
    const count = await controls.count();
    const items = [];
    for (let i = 0; i < count; i += 1) {
      await centerControl(controls.nth(i));
      items.push(await measureElement(controls.nth(i)));
    }
    const sorted = [...items].sort((a, b) => (
      Math.abs(a.docY - b.docY) <= 12 ? a.docX - b.docX : a.docY - b.docY
    ));
    return {
      count: items.length,
      controls: items,
      domOrder: items.map((b) => b.label),
      visualOrder: sorted.map((b) => b.label),
      visualMatchesDom: items.length > 0
        && JSON.stringify(items.map((b) => b.label)) === JSON.stringify(sorted.map((b) => b.label)),
      allTargets44: items.length > 0 && items.every((b) => b.minTarget44),
      allHitTests: items.length > 0 && items.every((b) => b.hitTest),
      anyNavOverlap: items.some((b) => b.navOverlap),
      anyTopBarOverlap: items.some((b) => b.topBarOverlap),
      primaryCount: items.filter((b) => b.primary).length,
      secondaryCount: items.filter((b) => b.secondary).length,
      disabledCount: items.filter((b) => b.disabled).length,
    };
  };

  const runGroupKeyboard = async (locator) => {
    const enabled = locator.locator('button:visible:not([disabled]), a[href]:visible:not([aria-disabled="true"])');
    const enabledCount = await enabled.count();
    const forward = [];
    const reverse = [];
    if (enabledCount >= 2) {
      await enabled.nth(0).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await centerControl(enabled.nth(0));
      forward.push(await measureElement(enabled.nth(0)));
      for (let i = 1; i < enabledCount; i += 1) {
        await page.keyboard.press('Tab');
        await centerControl(enabled.nth(i));
        forward.push(await measureElement(enabled.nth(i)));
      }
      for (let i = enabledCount - 2; i >= 0; i -= 1) {
        await page.keyboard.press('Shift+Tab');
        await centerControl(enabled.nth(i));
        reverse.push(await measureElement(enabled.nth(i)));
      }
    } else if (enabledCount === 1) {
      await enabled.nth(0).focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await centerControl(enabled.nth(0));
      forward.push(await measureElement(enabled.nth(0)));
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await centerControl(enabled.nth(0));
      reverse.push(await measureElement(enabled.nth(0)));
    }
    const enabledLabels = [];
    for (let i = 0; i < enabledCount; i += 1) {
      const text = await enabled.nth(i).innerText().catch(() => '');
      enabledLabels.push(String(text || '').trim().replace(/\s+/g, ' '));
    }
    const expectedReverse = enabledCount >= 2
      ? enabledLabels.slice(0, -1).reverse()
      : enabledLabels;
    return {
      enabledCount,
      forward,
      reverse,
      forwardMatchesEnabledOrder: enabledCount > 0
        && forward.length === enabledCount
        && forward.every((b, i) => b.focused && b.focusVisible
          && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest),
      reverseMatchesEnabledOrder: enabledCount > 0
        && reverse.length === expectedReverse.length
        && reverse.every((b, i) => b.focused && b.label === expectedReverse[i]
          && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest),
    };
  };

  const emptyGroup = {
    count: 0,
    controls: [],
    domOrder: [],
    visualOrder: [],
    visualMatchesDom: false,
    allTargets44: false,
    allHitTests: false,
    anyNavOverlap: false,
    anyTopBarOverlap: false,
    primaryCount: 0,
    secondaryCount: 0,
    disabledCount: 0,
  };

  result.docOverflow = await page.evaluate(() => (
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ));

  // Page header: present on route screens, absent in the password-change branch
  // and in UserListScreen's loading/error branches.
  const header = page.locator('main .page-header').first();
  if (await header.count() > 0) {
    const title = await header.locator('.page-header-title').first().innerText().catch(() => '');
    const actions = header.locator('.page-header-actions').first();
    const actionsPresent = await actions.count() > 0 && await actions.isVisible().catch(() => false);
    const group = actionsPresent ? await measureGroup(actions) : emptyGroup;
    result.header = {
      present: true,
      title: String(title || '').trim(),
      actionsPresent,
      group,
      keyboard: group.count > 0 ? await runGroupKeyboard(actions) : null,
    };
  } else {
    result.header = { present: false, title: null, actionsPresent: false, group: null, keyboard: null };
  }

  // Form action group (footer) or password-form controls.
  if (caseDef.footerSelector) {
    const footer = page.locator(caseDef.footerSelector).first();
    const present = await footer.count() > 0 && await footer.isVisible().catch(() => false);
    if (present) {
      const styleInfo = await footer.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          flexDirection: cs.flexDirection || 'none',
          surfaceOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
        };
      });
      const group = await measureGroup(footer);
      result.footer = {
        selector: caseDef.footerSelector,
        present: true,
        formActionsPresent: true,
        expectedFlexDirection: viewport.width <= 720 ? 'column' : 'row',
        computedFlexDirection: styleInfo.flexDirection,
        surfaceOverflow: styleInfo.surfaceOverflow,
        group,
        keyboard: await runGroupKeyboard(footer),
      };
    } else {
      result.footer = {
        selector: caseDef.footerSelector,
        present: false,
        formActionsPresent: false,
        group: null,
        keyboard: null,
      };
      result.notes.push(`footer selector not found: ${caseDef.footerSelector}`);
    }
  } else if (caseDef.measureMode === 'password') {
    const form = page.locator('main.login-panel form').first();
    const present = await form.count() > 0 && await form.isVisible().catch(() => false);
    const formActionsCount = await page.evaluate(() => (
      document.querySelectorAll('main.login-panel form .form-actions').length
    ));
    if (present) {
      const group = await measureGroup(form);
      result.footer = {
        selector: 'main.login-panel form',
        present: true,
        formActionsPresent: formActionsCount > 0,
        formActionsCount,
        group,
        keyboard: await runGroupKeyboard(form),
      };
    } else {
      result.footer = {
        selector: 'main.login-panel form',
        present: false,
        formActionsPresent: formActionsCount > 0,
        formActionsCount,
        group: null,
        keyboard: null,
      };
    }
  } else {
    result.footer = { selector: null, present: false, formActionsPresent: false, group: null, keyboard: null };
  }

  // Empty / error / loading panels requested by list rows.
  for (const sel of caseDef.panelSelectors || []) {
    const loc = page.locator(sel).first();
    if (await loc.count() === 0) continue;
    if (!(await loc.isVisible().catch(() => false))) continue;
    const className = await loc.evaluate((el) => (
      typeof el.className === 'string' ? el.className.trim() : ''
    ));
    const text = await loc.innerText().catch(() => '');
    const group = await measureGroup(loc);
    result.panels.push({
      selector: sel,
      className,
      text: String(text || '').trim().replace(/\s+/g, ' ').slice(0, 300),
      group,
      keyboard: group.count > 0 ? await runGroupKeyboard(loc) : null,
    });
  }

  // Duplicate-candidate row actions (R37 only).
  if (caseDef.rowSelector) {
    const rows = page.locator(caseDef.rowSelector);
    const rowCount = await rows.count();
    const rowsData = [];
    const max = Math.min(rowCount, 12);
    for (let i = 0; i < max; i += 1) {
      const item = rows.nth(i);
      const controls = item.locator('button:visible, a[href]:visible');
      const controlCount = await controls.count();
      const list = [];
      for (let j = 0; j < controlCount; j += 1) {
        list.push(await controls.nth(j).evaluate((el) => {
          const classes = typeof el.className === 'string' ? el.className.trim() : '';
          return {
            label: (el.innerText || el.getAttribute('aria-label') || '')
              .trim().replace(/\s+/g, ' '),
            tag: el.tagName.toLowerCase(),
            classes,
            href: el.getAttribute('href') || null,
            primary: /\bprimary-button\b/.test(classes),
            secondary: /\bsecondary-button\b/.test(classes),
            disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
          };
        }));
      }
      rowsData.push({ index: i, controls: list });
    }
    result.rowActions = { selector: caseDef.rowSelector, rowCount, rows: rowsData };
  }

  if (caseDef.paginationSelector) {
    const pagination = page.locator(caseDef.paginationSelector).first();
    if (await pagination.count() > 0 && await pagination.isVisible().catch(() => false)) {
      result.pagination = {
        selector: caseDef.paginationSelector,
        present: true,
        group: await measureGroup(pagination),
      };
    } else {
      result.pagination = { selector: caseDef.paginationSelector, present: false, group: null };
    }
  }

  return result;
}

const E_CASE_HELPERS = `
const E_LIST_PANELS = [
  '[data-servora-result-state="true"]',
  '[data-servora-empty-state="true"]',
  '[data-servora-loading-skeleton="true"]',
  'section.customer-loading',
  'main.product-workspace .product-results[aria-busy="true"]',
];

const eFormSpec = (row, role, route, readySelector, footerSelector, extra = {}) => ({
  row,
  role,
  route,
  state: 'open',
  viewports: E_VIEWPORTS,
  readySelector,
  footerSelector,
  measureMode: 'footer',
  ...extra,
});

const eListSpec = (row, role, state, route, readySelector, extra = {}) => ({
  row,
  role,
  state,
  route,
  apiState: extra.apiState ?? (state === 'empty' ? 'empty' : state === 'loading' ? 'loading' : state === 'error' ? 'error' : 'populated'),
  viewports: E_LIST_VIEWPORTS,
  readySelector,
  measureMode: 'list',
  panelSelectors: E_LIST_PANELS,
  skipAriaBusy: state === 'loading',
  ...extra,
});

const eEmptyPageHandler = (path, defaultLimit) => (method, pathname, searchParams) => {
  if (method !== 'GET' || pathname !== path) return undefined;
  const limit = Number(searchParams.get('limit') ?? defaultLimit);
  const offset = Number(searchParams.get('offset') ?? 0);
  return { status: 200, json: { items: [], total: 0, limit, offset } };
};

const eErrorHandler = (path, message) => makeMutationHandler('GET', path, {
  status: 503,
  json: { code: 'SERVICE_UNAVAILABLE', error: message },
});

const eHoldHandler = (path) => makeMutationHandler('GET', path, { hold: true });

const E_CUSTOMER_SCHEDULE = {
  level: 'CLEAR',
  safeMessage: null,
  conflicts: [],
  recentVisit: null,
  suggestedAlternativeAt: null,
};

const E_FOLLOWUP_HANDLER = combineHandlers(
  makeMutationHandler('POST', '/api/job-cards/customer-schedule/evaluate', {
    status: 200,
    json: E_CUSTOMER_SCHEDULE,
  }),
  makeMutationHandler('POST', '/api/job-cards/available-slots', {
    status: 200,
    json: { slots: [] },
  }),
  makeMutationHandler('GET', '/api/job-cards/' + R22_JOB_IDS.SALES_MEETING + '/follow-up-suggestion', {
    status: 200,
    json: {
      scheduledAt: '2026-11-12T10:00:00.000Z',
      type: 'SALES_MEETING',
      assignedTo: USER_IDS.STAFF,
      followUpInstructions: 'Takip görüşmesi planla.',
      evaluation: E_CUSTOMER_SCHEDULE,
    },
  }),
);

const E_WEEKLY_REFERENCE = makeMutationHandler('GET', '/api/job-cards/weekly-reports/reference', {
  status: 200,
  json: {
    timezone: 'Europe/Istanbul',
    today: '2026-11-05',
    periodStart: '2026-11-02',
    periodEnd: '2026-11-07',
    dueDate: '2026-11-09',
  },
});

const E_EMPTY_DUPLICATE_PAGE = (method, pathname, searchParams) => {
  if (method !== 'GET' || pathname !== '/api/customers/duplicate-candidates') return undefined;
  return {
    status: 200,
    json: {
      scope: {
        includesInactive: true,
        anchorCustomerId: searchParams.get('anchorCustomerId') || null,
      },
      asOf: '2026-11-05T06:00:00.000Z',
      matchingRuleVersion: 'crm-duplicate-v1',
      coverage: 'COMPLETE_SOURCE',
      rawPairCount: '0',
      largestNameGroupSize: 0,
      largestPhoneGroupSize: 0,
      items: [],
      page: { nextCursor: null, exhausted: true, evaluatedPairs: 0, returnedItems: 0 },
    },
  };
};

const E_NEXT_DUPLICATE_PAGE = (method, pathname, searchParams) => {
  if (method !== 'GET' || pathname !== '/api/customers/duplicate-candidates') return undefined;
  const review = {
    id: null,
    version: 0,
    reviewStatus: 'PENDING_REVIEW',
    effectiveStatus: 'PENDING_REVIEW',
    freshness: 'NOT_APPLICABLE',
    freshnessReason: null,
    currentDecision: null,
    lastDecision: null,
  };
  const item = (aId, bId, aName, bName) => ({
    pair: { customerAId: aId, customerBId: bId },
    customerA: { id: aId, name: aName, status: 'active', city: 'İstanbul', district: 'Kadıköy' },
    customerB: { id: bId, name: bName, status: 'active', city: 'İstanbul', district: 'Ataşehir' },
    matchingCodes: ['SAME_NAME_AND_PHONE'],
    warnings: [],
    comparisonStatus: 'READY',
    review: { ...review },
  });
  return {
    status: 200,
    json: {
      scope: {
        includesInactive: true,
        anchorCustomerId: searchParams.get('anchorCustomerId') || null,
      },
      asOf: '2026-11-05T06:00:00.000Z',
      matchingRuleVersion: 'crm-duplicate-v1',
      coverage: 'COMPLETE_SOURCE',
      rawPairCount: '2',
      largestNameGroupSize: 2,
      largestPhoneGroupSize: 2,
      items: [
        item(
          AUDIT_ENTITY_IDS.CUSTOMER_1,
          AUDIT_ENTITY_IDS.CUSTOMER_2,
          'Anadolu Ağız ve Diş Sağlığı Polikliniği',
          'Anadolu Ağız ve Diş Polikliniği Şube',
        ),
        item(
          AUDIT_ENTITY_IDS.CUSTOMER_2,
          AUDIT_ENTITY_IDS.CUSTOMER_3,
          'Ege İmplant ve Protez Merkezi',
          'Ege İmplant Kliniği',
        ),
      ],
      page: { nextCursor: 'cursor-2', exhausted: false, evaluatedPairs: 2, returnedItems: 2 },
    },
  };
};
`;

const E_SPECS = `
const eSpecs = [
  // ── F07 FollowUpCreatePage (/jobs/new-follow-up) ──────────────────────────
  eFormSpec(
    'R19-A',
    'ADMIN',
    '/jobs/new-follow-up?source=' + R22_JOB_IDS.SALES_MEETING,
    'form.task-form.follow-up-form .form-actions',
    'form.task-form.follow-up-form .form-actions',
    { apiState: 'completed', caseHandler: E_FOLLOWUP_HANDLER },
  ),
  eFormSpec(
    'R19-M',
    'MANAGER',
    '/jobs/new-follow-up?source=' + R22_JOB_IDS.SALES_MEETING,
    'form.task-form.follow-up-form .form-actions',
    'form.task-form.follow-up-form .form-actions',
    { apiState: 'completed', caseHandler: E_FOLLOWUP_HANDLER },
  ),
  {
    row: 'R19-S',
    role: 'STAFF',
    state: 'role-gated',
    route: '/jobs/new-follow-up?source=' + R22_JOB_IDS.SALES_MEETING,
    apiState: 'completed',
    viewports: E_VIEWPORTS,
    readySelector: 'main.workspace [data-servora-result-state="true"][data-result-status="403"]',
    measureMode: 'list',
    panelSelectors: E_LIST_PANELS,
    roleGate: 'STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView).',
  },

  // ── F04 DeliveryCreateView (/jobs/new-delivery) ───────────────────────────
  eFormSpec(
    'R15-A',
    'ADMIN',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R15-M',
    'MANAGER',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R15-S',
    'STAFF',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
  ),

  // ── F09 CustomerCreateForm (/customers/new) ───────────────────────────────
  eFormSpec(
    'R40-A',
    'ADMIN',
    '/customers/new',
    'main.customer-create form.customer-form .form-actions',
    'main.customer-create form.customer-form .form-actions',
  ),
  eFormSpec(
    'R40-M',
    'MANAGER',
    '/customers/new',
    'main.customer-create form.customer-form .form-actions',
    'main.customer-create form.customer-form .form-actions',
  ),
  eFormSpec(
    'R40-S',
    'STAFF',
    '/customers/new',
    'main.customer-create form.customer-form .form-actions',
    'main.customer-create form.customer-form .form-actions',
  ),

  // ── Missing role variants of captured create forms ────────────────────────
  eFormSpec(
    'R16-A',
    'ADMIN',
    '/jobs/new-task',
    'form.task-form.job-create-form .form-actions button[type="submit"]:not([disabled])',
    'form.task-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R16-M',
    'MANAGER',
    '/jobs/new-task',
    'form.task-form.job-create-form .form-actions button[type="submit"]:not([disabled])',
    'form.task-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R17-A',
    'ADMIN',
    '/jobs/new-meeting',
    'form.task-form.job-create-form .form-actions',
    'form.task-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R17-M',
    'MANAGER',
    '/jobs/new-meeting',
    'form.task-form.job-create-form .form-actions',
    'form.task-form.job-create-form .form-actions',
  ),
  eFormSpec(
    'R18-A',
    'ADMIN',
    '/jobs/new-weekly-report',
    'form.task-form .form-actions button[type="submit"]:not([disabled])',
    'form.task-form .form-actions',
    { caseHandler: E_WEEKLY_REFERENCE },
  ),
  eFormSpec(
    'R18-S',
    'STAFF',
    '/jobs/new-weekly-report',
    'form.task-form .form-actions button[type="submit"]:not([disabled])',
    'form.task-form .form-actions',
    { caseHandler: E_WEEKLY_REFERENCE },
  ),

  // ── F16 PasswordChangeScreen ──────────────────────────────────────────────
  {
    row: 'F16',
    role: 'ADMIN',
    state: 'open',
    route: '/jobs',
    viewports: E_VIEWPORTS,
    readySelector: 'main.login-panel section.login-form-wrap form',
    measureMode: 'password',
    mustChangePassword: true,
  },

  // ── R02 /calendar ─────────────────────────────────────────────────────────
  eListSpec('R02-A', 'ADMIN', 'populated', '/calendar', 'main.calendar-workspace .calendar-layout .calendar-list'),
  eListSpec('R02-A', 'ADMIN', 'empty', '/calendar', 'main.calendar-workspace [data-servora-empty-state="true"]', {
    caseHandler: makeMutationHandler('GET', '/api/calendar', { status: 200, json: { items: [] } }),
  }),
  eListSpec('R02-A', 'ADMIN', 'loading', '/calendar', 'main.calendar-workspace [data-servora-loading-skeleton="true"]', {
    caseHandler: eHoldHandler('/api/calendar'),
  }),
  eListSpec('R02-A', 'ADMIN', 'error', '/calendar', 'main.calendar-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/calendar', 'Takvim yüklenemedi.'),
  }),
  eListSpec('R02-A', 'ADMIN', 'filter-active', '/calendar', 'main.calendar-workspace .calendar-layout .calendar-list', {
    act: async (page) => {
      await page.locator('#calendar-personnel-filter').selectOption(USER_IDS.STAFF);
    },
    waitSelector: 'main.calendar-workspace .calendar-layout .calendar-list',
  }),

  eListSpec('R02-M', 'MANAGER', 'populated', '/calendar', 'main.calendar-workspace .calendar-layout .calendar-list'),
  eListSpec('R02-M', 'MANAGER', 'empty', '/calendar', 'main.calendar-workspace [data-servora-empty-state="true"]', {
    caseHandler: makeMutationHandler('GET', '/api/calendar', { status: 200, json: { items: [] } }),
  }),
  eListSpec('R02-M', 'MANAGER', 'loading', '/calendar', 'main.calendar-workspace [data-servora-loading-skeleton="true"]', {
    caseHandler: eHoldHandler('/api/calendar'),
  }),
  eListSpec('R02-M', 'MANAGER', 'error', '/calendar', 'main.calendar-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/calendar', 'Takvim yüklenemedi.'),
  }),
  eListSpec('R02-M', 'MANAGER', 'filter-active', '/calendar', 'main.calendar-workspace .calendar-layout .calendar-list', {
    act: async (page) => {
      await page.locator('#calendar-personnel-filter').selectOption(USER_IDS.STAFF);
    },
    waitSelector: 'main.calendar-workspace .calendar-layout .calendar-list',
  }),

  eListSpec('R02-S', 'STAFF', 'populated', '/calendar', 'main.calendar-workspace .calendar-layout .calendar-list'),
  eListSpec('R02-S', 'STAFF', 'empty', '/calendar', 'main.calendar-workspace [data-servora-empty-state="true"]', {
    caseHandler: makeMutationHandler('GET', '/api/calendar', { status: 200, json: { items: [] } }),
  }),
  eListSpec('R02-S', 'STAFF', 'loading', '/calendar', 'main.calendar-workspace [data-servora-loading-skeleton="true"]', {
    caseHandler: eHoldHandler('/api/calendar'),
  }),
  eListSpec('R02-S', 'STAFF', 'error', '/calendar', 'main.calendar-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/calendar', 'Takvim yüklenemedi.'),
  }),
  {
    row: 'R02-S',
    role: 'STAFF',
    state: 'filter-active',
    route: '/calendar',
    apiState: 'populated',
    viewports: E_LIST_VIEWPORTS,
    notApplicableReason: 'CalendarPage renders the personnel filter only for non-STAFF users (web/src/calendar/CalendarPage.tsx:860-869); STAFF has no list filter.',
  },

  // ── R23 /users ────────────────────────────────────────────────────────────
  eListSpec('R23-A', 'ADMIN', 'populated', '/users', 'main.workspace .people-list .people-list-card'),
  eListSpec('R23-A', 'ADMIN', 'empty', '/users', 'main.workspace [data-servora-empty-state="true"]', {
    caseHandler: makeMutationHandler('GET', '/api/users', { status: 200, json: [] }),
  }),
  eListSpec('R23-A', 'ADMIN', 'loading', '/users', 'main.workspace[aria-busy="true"] h1', {
    caseHandler: eHoldHandler('/api/users'),
  }),
  eListSpec('R23-A', 'ADMIN', 'error', '/users', 'main.workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/users', 'Kullanıcılar yüklenemedi.'),
  }),
  eListSpec('R23-A', 'ADMIN', 'filter-active', '/users', 'main.workspace .people-list .people-list-card', {
    act: async (page) => {
      await page.locator('.people-filters button').filter({ hasText: 'Pasif' }).first().click();
    },
    waitSelector: 'main.workspace .people-list .people-list-card',
  }),

  // ── R36 /customers ────────────────────────────────────────────────────────
  eListSpec('R36-A', 'ADMIN', 'populated', '/customers', 'main.customer-workspace .customer-list .customer-list-card'),
  eListSpec('R36-A', 'ADMIN', 'empty', '/customers', 'main.customer-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/customers', 20),
  }),
  eListSpec('R36-A', 'ADMIN', 'loading', '/customers', 'main.customer-workspace section.customer-loading[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/customers'),
  }),
  eListSpec('R36-A', 'ADMIN', 'error', '/customers', 'main.customer-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/customers', 'Müşteriler yüklenemedi.'),
  }),
  eListSpec('R36-A', 'ADMIN', 'filter-active', '/customers?q=zzzz', 'main.customer-workspace [data-servora-empty-state="true"]'),

  eListSpec('R36-M', 'MANAGER', 'populated', '/customers', 'main.customer-workspace .customer-list .customer-list-card'),
  eListSpec('R36-M', 'MANAGER', 'empty', '/customers', 'main.customer-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/customers', 20),
  }),
  eListSpec('R36-M', 'MANAGER', 'loading', '/customers', 'main.customer-workspace section.customer-loading[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/customers'),
  }),
  eListSpec('R36-M', 'MANAGER', 'error', '/customers', 'main.customer-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/customers', 'Müşteriler yüklenemedi.'),
  }),
  eListSpec('R36-M', 'MANAGER', 'filter-active', '/customers?q=zzzz', 'main.customer-workspace [data-servora-empty-state="true"]'),

  eListSpec('R36-S', 'STAFF', 'populated', '/customers', 'main.customer-workspace .customer-list .customer-list-card'),
  eListSpec('R36-S', 'STAFF', 'empty', '/customers', 'main.customer-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/customers', 20),
  }),
  eListSpec('R36-S', 'STAFF', 'loading', '/customers', 'main.customer-workspace section.customer-loading[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/customers'),
  }),
  eListSpec('R36-S', 'STAFF', 'error', '/customers', 'main.customer-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/customers', 'Müşteriler yüklenemedi.'),
  }),
  eListSpec('R36-S', 'STAFF', 'filter-active', '/customers?q=zzzz', 'main.customer-workspace [data-servora-empty-state="true"]'),

  // ── R37 /customers/duplicate-candidates ───────────────────────────────────
  eListSpec('R37-A', 'ADMIN', 'populated', '/customers/duplicate-candidates', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-A', 'ADMIN', 'empty', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-empty-state="true"]', {
    caseHandler: E_EMPTY_DUPLICATE_PAGE,
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-A', 'ADMIN', 'loading', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-loading-skeleton="true"]', {
    caseHandler: eHoldHandler('/api/customers/duplicate-candidates'),
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-A', 'ADMIN', 'error', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/customers/duplicate-candidates', 'Aday listesi yüklenemedi.'),
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-A', 'ADMIN', 'filter-active', '/customers/duplicate-candidates?view=ALL', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-A', 'ADMIN', 'next-page', '/customers/duplicate-candidates', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    caseHandler: E_NEXT_DUPLICATE_PAGE,
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),

  eListSpec('R37-M', 'MANAGER', 'populated', '/customers/duplicate-candidates', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-M', 'MANAGER', 'empty', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-empty-state="true"]', {
    caseHandler: E_EMPTY_DUPLICATE_PAGE,
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-M', 'MANAGER', 'loading', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-loading-skeleton="true"]', {
    caseHandler: eHoldHandler('/api/customers/duplicate-candidates'),
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-M', 'MANAGER', 'error', '/customers/duplicate-candidates', 'main.duplicate-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/customers/duplicate-candidates', 'Aday listesi yüklenemedi.'),
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-M', 'MANAGER', 'filter-active', '/customers/duplicate-candidates?view=ALL', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),
  eListSpec('R37-M', 'MANAGER', 'next-page', '/customers/duplicate-candidates', 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate', {
    caseHandler: E_NEXT_DUPLICATE_PAGE,
    rowSelector: '.duplicate-candidate',
    paginationSelector: '.duplicate-pagination',
  }),

  // ── R43 /products ─────────────────────────────────────────────────────────
  eListSpec('R43-A', 'ADMIN', 'populated', '/products', 'main.product-workspace .product-list .product-list-card'),
  eListSpec('R43-A', 'ADMIN', 'empty', '/products', 'main.product-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/products', 25),
  }),
  eListSpec('R43-A', 'ADMIN', 'loading', '/products', 'main.product-workspace .product-results[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/products'),
  }),
  eListSpec('R43-A', 'ADMIN', 'error', '/products', 'main.product-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/products', 'Ürünler yüklenemedi.'),
  }),
  eListSpec('R43-A', 'ADMIN', 'filter-active', '/products?q=zzzz', 'main.product-workspace [data-servora-empty-state="true"]'),

  eListSpec('R43-M', 'MANAGER', 'populated', '/products', 'main.product-workspace .product-list .product-list-card'),
  eListSpec('R43-M', 'MANAGER', 'empty', '/products', 'main.product-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/products', 25),
  }),
  eListSpec('R43-M', 'MANAGER', 'loading', '/products', 'main.product-workspace .product-results[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/products'),
  }),
  eListSpec('R43-M', 'MANAGER', 'error', '/products', 'main.product-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/products', 'Ürünler yüklenemedi.'),
  }),
  eListSpec('R43-M', 'MANAGER', 'filter-active', '/products?q=zzzz', 'main.product-workspace [data-servora-empty-state="true"]'),

  eListSpec('R43-S', 'STAFF', 'populated', '/products', 'main.product-workspace .product-list .product-list-card'),
  eListSpec('R43-S', 'STAFF', 'empty', '/products', 'main.product-workspace [data-servora-empty-state="true"]', {
    caseHandler: eEmptyPageHandler('/api/products', 25),
  }),
  eListSpec('R43-S', 'STAFF', 'loading', '/products', 'main.product-workspace .product-results[aria-busy="true"]', {
    caseHandler: eHoldHandler('/api/products'),
  }),
  eListSpec('R43-S', 'STAFF', 'error', '/products', 'main.product-workspace [data-servora-result-state="true"][data-result-status="error"]', {
    caseHandler: eErrorHandler('/api/products', 'Ürünler yüklenemedi.'),
  }),
  eListSpec('R43-S', 'STAFF', 'filter-active', '/products?q=zzzz', 'main.product-workspace [data-servora-empty-state="true"]'),
];
`;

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
      `const E_VIEWPORTS = ${JSON.stringify(E_VIEWPORTS)};
const E_LIST_VIEWPORTS = ${JSON.stringify(E_LIST_VIEWPORTS)};
const MAKE_E_CASES = ${makeECases.toString()};
${E_CASE_HELPERS}
${E_SPECS}
const allCases = MAKE_E_CASES(eSpecs);`,
    );

    replace(
      '    const user = buildUser(role, caseDef.capabilities || {});',
      '    const user = { ...buildUser(role, caseDef.capabilities || {}), ...(caseDef.mustChangePassword ? { mustChangePassword: true } : {}) };',
    );

    replace(
      '    const filePaths = [',
      `    const CAPTURE_E_METRICS = ${captureEMetrics.toString()};
    let eMetrics;
    try {
      eMetrics = await CAPTURE_E_METRICS(page, caseDef, { caseId, row, role, state, viewport, textScale });
    } catch (error) {
      eMetrics = {
        caseId,
        row,
        role,
        state,
        viewport: viewport.width + 'x' + viewport.height,
        textScale: textScale || 100,
        captureStatus: 'MEASUREMENT_ERROR',
        error: String((error && error.message) || error),
      };
    }
    const eProbePath = row + '/' + prefix + '-e.json';
    writeFileSync(resolve(outDir, eProbePath), JSON.stringify(eMetrics, null, 2) + '\\n');
    const filePaths = [
      eProbePath,`,
    );

    return { ...module, source };
  },
});
