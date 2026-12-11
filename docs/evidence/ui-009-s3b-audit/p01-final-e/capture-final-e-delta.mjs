/**
 * UI-009 P-01 Final E delta capture loader.
 *
 * Extends the frozen S3-B harness (web/scripts/ui-009-s3b-audit.mjs) without
 * editing it, via a `node:module` `registerHooks` load hook that replaces four
 * markers in the harness source at load time:
 *
 *   1. `const allCases = ROWS.flatMap(expandRow);`
 *      -> Delta case matrix (E-F04, E-F07, E-R37).
 *   2. `    const user = buildUser(role, caseDef.capabilities || {});`
 *      -> keeps parity with capture-final-e.mjs.
 *   3. `    const filePaths = [`
 *      -> runs per-case measurements (`captureDeltaMetrics`) and writes `<prefix>-e.json`.
 *   4. `console.log(\`S3-B capture complete:`
 *      -> writes compact deterministic `delta-measurements.json` next to this loader.
 *
 * Run from `web/`:
 *   PATH=/opt/homebrew/opt/node@22/bin:$PATH \
 *   S3B_OUT=<abs>/web/.ui-evidence/p01-final-e-delta \
 *   node --import <abs>/docs/evidence/ui-009-s3b-audit/p01-final-e/capture-final-e-delta.mjs \
 *   scripts/ui-009-s3b-audit.mjs --rows E-F04,E-F07,E-R37
 *
 * This file never judges PASS/FAIL. It records CAPTURED observations only.
 */

import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOADER_DIR = dirname(fileURLToPath(import.meta.url));
const DELTA_MEASUREMENTS_PATH = resolve(LOADER_DIR, 'delta-measurements.json');

const E_VIEWPORTS = [
  { width: 320, height: 800, textScale: 0 },
  { width: 390, height: 844, textScale: 0 },
  { width: 720, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

const E_LIST_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
];

function makeDeltaCases(specs) {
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
        slotStripSelector: spec.slotStripSelector ?? null,
        measureMode: spec.measureMode ?? 'footer',
        rowSelector: spec.rowSelector ?? null,
        paginationSelector: spec.paginationSelector ?? null,
        skipAriaBusy: Boolean(spec.skipAriaBusy),
        ...(spec.act ? { act: spec.act } : {}),
        ...(spec.waitSelector ? { waitSelector: spec.waitSelector } : {}),
        ...(spec.caseHandler ? { caseHandler: spec.caseHandler } : {}),
        runKeyboard: false,
      });
    }
  }
  return cases;
}

async function captureDeltaMetrics(page, caseDef, ctx) {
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
    slotStrip: null,
    rowActions: null,
    pagination: null,
    duplicateTraversal: null,
    notes: [],
  };

  const round2 = (n) => Math.round(n * 100) / 100;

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
      return { point: name, x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100, hitsTarget };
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
      width: Math.round(r.width * 100) / 100,
      height: Math.round(r.height * 100) / 100,
      docX: Math.round((r.left + window.scrollX) * 100) / 100,
      docY: Math.round((r.top + window.scrollY) * 100) / 100,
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
      minWidth: items.length > 0 ? Math.min(...items.map((b) => b.width)) : null,
      minHeight: items.length > 0 ? Math.min(...items.map((b) => b.height)) : null,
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
        && forward.every((b) => b.focused && b.focusVisible
          && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest),
      reverseMatchesEnabledOrder: enabledCount > 0
        && reverse.length === expectedReverse.length
        && reverse.every((b, i) => b.focused && b.label === expectedReverse[i]
          && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest),
    };
  };

  result.docOverflow = await page.evaluate(() => (
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
  ));

  const header = page.locator('main .page-header').first();
  if (await header.count() > 0) {
    const title = await header.locator('.page-header-title').first().innerText().catch(() => '');
    const actions = header.locator('.page-header-actions').first();
    const actionsPresent = await actions.count() > 0 && await actions.isVisible().catch(() => false);
    const group = actionsPresent ? await measureGroup(actions) : null;
    result.header = {
      present: true,
      title: String(title || '').trim(),
      actionsPresent,
      group,
      keyboard: group && group.count > 0 ? await runGroupKeyboard(actions) : null,
    };
  } else {
    result.header = { present: false, title: null, actionsPresent: false, group: null, keyboard: null };
  }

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
  }

  if (caseDef.slotStripSelector) {
    const strip = page.locator(caseDef.slotStripSelector).first();
    const present = await strip.count() > 0 && await strip.isVisible().catch(() => false);
    if (present) {
      const stripInfo = await strip.evaluate((el) => {
        const shell = el.querySelector('.available-slots-strip-shell');
        const inner = el.querySelector('.available-slots-strip');
        return {
          overflowAttr: shell?.getAttribute('data-overflow') ?? null,
          surfaceOverflow: inner ? Math.max(0, inner.scrollWidth - inner.clientWidth) : 0,
        };
      });
      const group = await measureGroup(strip);
      result.slotStrip = {
        selector: caseDef.slotStripSelector,
        present: true,
        ...stripInfo,
        group,
        keyboard: group.count > 0 ? await runGroupKeyboard(strip) : null,
      };
    } else {
      result.slotStrip = {
        selector: caseDef.slotStripSelector,
        present: false,
        group: null,
        keyboard: null,
      };
      result.notes.push(`slot strip selector not found: ${caseDef.slotStripSelector}`);
    }
  }

  // E-R37: full measurements on every row link, compare button, and Next page button,
  // plus keyboard Tab traversal from the page heading through all row controls and pagination.
  if (caseDef.rowSelector) {
    const rows = page.locator(caseDef.rowSelector);
    const rowCount = await rows.count();
    const rowsData = [];
    for (let i = 0; i < rowCount; i += 1) {
      const item = rows.nth(i);
      const controls = item.locator('button:visible, a[href]:visible');
      const controlCount = await controls.count();
      const list = [];
      for (let j = 0; j < controlCount; j += 1) {
        const ctrl = controls.nth(j);
        await centerControl(ctrl);
        list.push(await measureElement(ctrl));
      }
      const statusText = await item.locator('.duplicate-warning').first().innerText().catch(() => null);
      rowsData.push({
        index: i,
        hasCompareLink: list.some((c) => c.href && c.href.includes('/compare')),
        nonReadyWarning: statusText ? String(statusText).trim() : null,
        controls: list,
      });
    }
    const allRowControls = rowsData.flatMap((r) => r.controls);
    result.rowActions = {
      selector: caseDef.rowSelector,
      rowCount,
      controlCount: allRowControls.length,
      allTargets44: allRowControls.length > 0 && allRowControls.every((c) => c.minTarget44),
      allHitTests: allRowControls.length > 0 && allRowControls.every((c) => c.hitTest),
      anyNavOverlap: allRowControls.some((c) => c.navOverlap),
      anyTopBarOverlap: allRowControls.some((c) => c.topBarOverlap),
      minWidth: allRowControls.length > 0 ? Math.min(...allRowControls.map((c) => c.width)) : null,
      minHeight: allRowControls.length > 0 ? Math.min(...allRowControls.map((c) => c.height)) : null,
      rows: rowsData,
    };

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

    // Keyboard Tab traversal from the page heading through all row controls and pagination.
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const heading = document.querySelector('main.duplicate-workspace .page-header h1');
      if (heading instanceof HTMLElement) {
        heading.setAttribute('tabindex', '-1');
        heading.focus();
      }
    });

    const expectedTargetLabels = [
      ...allRowControls.map((c) => c.label),
      ...(result.pagination?.group?.controls.map((c) => c.label) ?? []),
    ];

    const traversal = [];
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) {
          return { done: true, reason: 'body' };
        }
        const r = el.getBoundingClientRect();
        const inRow = el.closest('.duplicate-candidate') !== null;
        const inPagination = el.closest('.duplicate-pagination') !== null;
        const inMain = el.closest('main.duplicate-workspace') !== null;
        const label = (
          el.innerText
          || el.getAttribute('aria-label')
          || el.getAttribute('name')
          || ''
        ).trim().replace(/\s+/g, ' ');
        return {
          done: false,
          inMain,
          inRow,
          inPagination,
          tag: el.tagName.toLowerCase(),
          label,
          focusVisible: el.matches(':focus-visible'),
          outline: getComputedStyle(el).outlineStyle,
          rectOnArrival: {
            x: Math.round(r.left * 100) / 100,
            y: Math.round(r.top * 100) / 100,
            width: Math.round(r.width * 100) / 100,
            height: Math.round(r.height * 100) / 100,
          },
        };
      });
      if (info.done || !info.inMain) break;
      traversal.push(info);
      if (info.inPagination) break;
    }

    await page.evaluate(() => {
      const heading = document.querySelector('main.duplicate-workspace .page-header h1');
      if (heading instanceof HTMLElement) heading.removeAttribute('tabindex');
    });

    const rowAndPaginationVisited = traversal.filter((t) => t.inRow || t.inPagination);
    const visitedLabels = rowAndPaginationVisited.map((t) => t.label);
    const orderMatchesDom = expectedTargetLabels.length > 0
      && JSON.stringify(visitedLabels) === JSON.stringify(expectedTargetLabels);
    const allFocusVisible = rowAndPaginationVisited.length > 0
      && rowAndPaginationVisited.every((t) => t.focusVisible && t.outline !== 'none');

    result.duplicateTraversal = {
      stepCount: traversal.length,
      rowAndPaginationCount: rowAndPaginationVisited.length,
      expectedCount: expectedTargetLabels.length,
      orderMatchesDom,
      allFocusVisible,
      expectedLabels: expectedTargetLabels,
      visitedLabels,
      steps: traversal,
    };
  }

  void round2;
  return result;
}

const DELTA_HELPERS = `
const deltaFormSpec = (row, role, route, readySelector, footerSelector, extra = {}) => ({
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

const deltaListSpec = (row, role, state, route, readySelector, extra = {}) => ({
  row,
  role,
  state,
  route,
  apiState: 'populated',
  viewports: E_LIST_VIEWPORTS,
  readySelector,
  measureMode: 'duplicate-list',
  ...extra,
});

const DELTA_CUSTOMER_SCHEDULE = {
  level: 'CLEAR',
  safeMessage: null,
  conflicts: [],
  recentVisit: null,
  suggestedAlternativeAt: null,
};

const DELTA_AVAILABLE_SLOTS = [
  { startsAt: '2026-11-12T08:00:00.000Z', endsAt: '2026-11-12T08:30:00.000Z' },
  { startsAt: '2026-11-12T11:30:00.000Z', endsAt: '2026-11-12T12:00:00.000Z' },
  { startsAt: '2026-11-13T09:00:00.000Z', endsAt: '2026-11-13T09:30:00.000Z' },
];

const DELTA_DELIVERY_HANDLER = combineHandlers(
  makeMutationHandler('POST', '/api/job-cards/customer-schedule/evaluate', {
    status: 200,
    json: DELTA_CUSTOMER_SCHEDULE,
  }),
  makeMutationHandler('POST', '/api/job-cards/available-slots', {
    status: 200,
    json: { slots: [] },
  }),
);

const DELTA_FOLLOWUP_SLOTS_HANDLER = combineHandlers(
  makeMutationHandler('POST', '/api/job-cards/customer-schedule/evaluate', {
    status: 200,
    json: DELTA_CUSTOMER_SCHEDULE,
  }),
  makeMutationHandler('POST', '/api/job-cards/available-slots', {
    status: 200,
    json: { slots: DELTA_AVAILABLE_SLOTS },
  }),
  makeMutationHandler('GET', '/api/job-cards/' + R22_JOB_IDS.SALES_MEETING + '/follow-up-suggestion', {
    status: 200,
    json: {
      scheduledAt: '2026-11-12T10:00:00.000Z',
      type: 'SALES_MEETING',
      assignedTo: USER_IDS.STAFF,
      followUpInstructions: 'Takip görüşmesi planla.',
      evaluation: DELTA_CUSTOMER_SCHEDULE,
    },
  }),
);

const DELTA_MIXED_DUPLICATE_PAGE = (method, pathname, searchParams) => {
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
        {
          pair: { customerAId: AUDIT_ENTITY_IDS.CUSTOMER_1, customerBId: AUDIT_ENTITY_IDS.CUSTOMER_2 },
          customerA: { id: AUDIT_ENTITY_IDS.CUSTOMER_1, name: 'Anadolu Ağız ve Diş Sağlığı Polikliniği', status: 'active', city: 'İstanbul', district: 'Kadıköy' },
          customerB: { id: AUDIT_ENTITY_IDS.CUSTOMER_2, name: 'Anadolu Ağız ve Diş Polikliniği Şube', status: 'active', city: 'İstanbul', district: 'Ataşehir' },
          matchingCodes: ['SAME_NAME_AND_PHONE'],
          warnings: [],
          comparisonStatus: 'READY',
          review: { ...review },
        },
        {
          pair: { customerAId: AUDIT_ENTITY_IDS.CUSTOMER_2, customerBId: AUDIT_ENTITY_IDS.CUSTOMER_3 },
          customerA: { id: AUDIT_ENTITY_IDS.CUSTOMER_2, name: 'Ege İmplant ve Protez Merkezi', status: 'active', city: 'İstanbul', district: 'Kadıköy' },
          customerB: { id: AUDIT_ENTITY_IDS.CUSTOMER_3, name: 'Ege İmplant Kliniği', status: 'active', city: 'İstanbul', district: 'Beşiktaş' },
          matchingCodes: ['SAME_NAME_AND_PHONE'],
          warnings: [],
          comparisonStatus: 'OVER_BUDGET',
          review: { ...review },
        },
      ],
      page: { nextCursor: 'cursor-2', exhausted: false, evaluatedPairs: 2, returnedItems: 2 },
    },
  };
};

const DELTA_SELECT_DELIVERY_FIELDS = async (page) => {
  await page.locator('.customer-search-select').first().click();
  const firstCustomer = page.locator('.servora-ant-select-item-option').first();
  await firstCustomer.waitFor({ state: 'visible' });
  await firstCustomer.click();

  const assigneeSelect = page.locator('#delivery-assignee');
  if (await assigneeSelect.count() > 0) {
    await page.locator('#delivery-assignee:not([disabled])').waitFor({ state: 'visible' });
    const currentAssignee = await assigneeSelect.inputValue();
    if (!currentAssignee) {
      await assigneeSelect.selectOption(USER_IDS.STAFF);
    }
  }

  await page.locator('.product-select input[type="search"]').fill('ProSeal');
  await page.locator('.product-select').getByRole('button', { name: 'Ürün ara' }).click();
  await page.locator('.product-select button[data-product-id]').first().waitFor({ state: 'visible' });
  await page.locator('.product-select button[data-product-id]').first().click();
  await page.locator('.product-select-selected input[type="number"]').first().waitFor({ state: 'visible' });
};
`;

const DELTA_SPECS = `
const deltaSpecs = [
  // ── Gap 1: E-F04 DeliveryCreateView (/jobs/new-delivery) with submit enabled ──
  deltaFormSpec(
    'E-F04-A',
    'ADMIN',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
    {
      caseHandler: DELTA_DELIVERY_HANDLER,
      act: DELTA_SELECT_DELIVERY_FIELDS,
      waitSelector: 'form.delivery-form.job-create-form .form-actions button[type="submit"]:not([disabled])',
    },
  ),
  deltaFormSpec(
    'E-F04-M',
    'MANAGER',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
    {
      caseHandler: DELTA_DELIVERY_HANDLER,
      act: DELTA_SELECT_DELIVERY_FIELDS,
      waitSelector: 'form.delivery-form.job-create-form .form-actions button[type="submit"]:not([disabled])',
    },
  ),
  deltaFormSpec(
    'E-F04-S',
    'STAFF',
    '/jobs/new-delivery',
    'form.delivery-form.job-create-form .form-actions',
    'form.delivery-form.job-create-form .form-actions',
    {
      caseHandler: DELTA_DELIVERY_HANDLER,
      act: DELTA_SELECT_DELIVERY_FIELDS,
      waitSelector: 'form.delivery-form.job-create-form .form-actions button[type="submit"]:not([disabled])',
    },
  ),

  // ── Gap 2: E-F07 FollowUpCreatePage (/jobs/new-follow-up) with non-empty slots ──
  deltaFormSpec(
    'E-F07-A',
    'ADMIN',
    '/jobs/new-follow-up?source=' + R22_JOB_IDS.SALES_MEETING,
    'section.available-slots-notice [data-available-slot]',
    'form.task-form.follow-up-form .form-actions',
    {
      apiState: 'completed',
      slotStripSelector: 'section.available-slots-notice',
      caseHandler: DELTA_FOLLOWUP_SLOTS_HANDLER,
    },
  ),
  deltaFormSpec(
    'E-F07-M',
    'MANAGER',
    '/jobs/new-follow-up?source=' + R22_JOB_IDS.SALES_MEETING,
    'section.available-slots-notice [data-available-slot]',
    'form.task-form.follow-up-form .form-actions',
    {
      apiState: 'completed',
      slotStripSelector: 'section.available-slots-notice',
      caseHandler: DELTA_FOLLOWUP_SLOTS_HANDLER,
    },
  ),

  // ── Gap 3: E-R37 /customers/duplicate-candidates mixed READY + non-READY + nextCursor ──
  deltaListSpec(
    'E-R37-A',
    'ADMIN',
    'mixed-next-page',
    '/customers/duplicate-candidates',
    'main.duplicate-workspace .duplicate-candidates .duplicate-candidate',
    {
      caseHandler: DELTA_MIXED_DUPLICATE_PAGE,
      rowSelector: '.duplicate-candidate',
      paginationSelector: '.duplicate-pagination',
    },
  ),
  deltaListSpec(
    'E-R37-M',
    'MANAGER',
    'mixed-next-page',
    '/customers/duplicate-candidates',
    'main.duplicate-workspace .duplicate-candidates .duplicate-candidate',
    {
      caseHandler: DELTA_MIXED_DUPLICATE_PAGE,
      rowSelector: '.duplicate-candidate',
      paginationSelector: '.duplicate-pagination',
    },
  ),
];
`;

const SUMMARIZE_DELTA_FN = `
function summarizeDeltaMeasurements(eRecords, harnessCases) {
  const harnessByCaseId = new Map(harnessCases.map((c) => [c.caseId, c]));
  const cases = eRecords.map((rec) => {
    const h = harnessByCaseId.get(rec.caseId) || {};
    const summary = {
      caseId: rec.caseId,
      row: rec.row,
      role: rec.role,
      state: rec.state,
      viewport: rec.viewport,
      textScale: rec.textScale,
      status: h.status || rec.captureStatus,
      docOverflow: rec.docOverflow,
    };
    if (rec.footer && rec.footer.present && rec.footer.group) {
      const g = rec.footer.group;
      const k = rec.footer.keyboard;
      summary.footer = {
        count: g.count,
        visualMatchesDom: g.visualMatchesDom,
        tabOrderOk: Boolean(k && k.forwardMatchesEnabledOrder && k.reverseMatchesEnabledOrder),
        allTargets44: g.allTargets44,
        allHitTests: g.allHitTests,
        anyNavOverlap: g.anyNavOverlap,
        anyTopBarOverlap: g.anyTopBarOverlap,
        minWidth: g.minWidth,
        minHeight: g.minHeight,
        expectedFlexDirection: rec.footer.expectedFlexDirection,
        computedFlexDirection: rec.footer.computedFlexDirection,
        surfaceOverflow: rec.footer.surfaceOverflow,
        primaryDisabledCount: g.controls.filter((c) => c.primary && c.disabled).length,
      };
    }
    if (rec.slotStrip && rec.slotStrip.present && rec.slotStrip.group) {
      const g = rec.slotStrip.group;
      const k = rec.slotStrip.keyboard;
      summary.slotStrip = {
        count: g.count,
        visualMatchesDom: g.visualMatchesDom,
        tabOrderOk: Boolean(k && k.forwardMatchesEnabledOrder && k.reverseMatchesEnabledOrder),
        allTargets44: g.allTargets44,
        allHitTests: g.allHitTests,
        anyNavOverlap: g.anyNavOverlap,
        anyTopBarOverlap: g.anyTopBarOverlap,
        minWidth: g.minWidth,
        minHeight: g.minHeight,
        surfaceOverflow: rec.slotStrip.surfaceOverflow,
      };
    }
    if (rec.rowActions) {
      const ra = rec.rowActions;
      const pg = rec.pagination && rec.pagination.group;
      const tr = rec.duplicateTraversal;
      summary.duplicateList = {
        rowCount: ra.rowCount,
        rowControlCount: ra.controlCount,
        rowAllTargets44: ra.allTargets44,
        rowAllHitTests: ra.allHitTests,
        rowAnyNavOverlap: ra.anyNavOverlap,
        rowAnyTopBarOverlap: ra.anyTopBarOverlap,
        rowMinWidth: ra.minWidth,
        rowMinHeight: ra.minHeight,
        paginationControlCount: pg ? pg.count : 0,
        paginationAllTargets44: pg ? pg.allTargets44 : false,
        paginationAllHitTests: pg ? pg.allHitTests : false,
        paginationAnyNavOverlap: pg ? pg.anyNavOverlap : false,
        paginationAnyTopBarOverlap: pg ? pg.anyTopBarOverlap : false,
        paginationMinWidth: pg ? pg.minWidth : null,
        paginationMinHeight: pg ? pg.minHeight : null,
        traversalStepCount: tr ? tr.stepCount : 0,
        traversalRowAndPaginationCount: tr ? tr.rowAndPaginationCount : 0,
        traversalExpectedCount: tr ? tr.expectedCount : 0,
        traversalOrderMatchesDom: tr ? tr.orderMatchesDom : false,
        traversalAllFocusVisible: tr ? tr.allFocusVisible : false,
      };
    }
    return summary;
  });
  return {
    totalCases: cases.length,
    capturedCount: cases.filter((c) => c.status === 'CAPTURED').length,
    notApplicableCount: cases.filter((c) => c.status === 'NOT_APPLICABLE_FOR_HARNESS').length,
    blockedCount: cases.filter((c) => c.status === 'BLOCKED').length,
    cases,
  };
}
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
const MAKE_DELTA_CASES = ${makeDeltaCases.toString()};
const DELTA_RECORDS = [];
${DELTA_HELPERS}
${DELTA_SPECS}
const allCases = MAKE_DELTA_CASES(deltaSpecs);`,
    );

    replace(
      '    const user = buildUser(role, caseDef.capabilities || {});',
      '    const user = { ...buildUser(role, caseDef.capabilities || {}), ...(caseDef.mustChangePassword ? { mustChangePassword: true } : {}) };',
    );

    replace(
      '    const filePaths = [',
      `    const CAPTURE_DELTA_METRICS = ${captureDeltaMetrics.toString()};
    let eMetrics;
    try {
      eMetrics = await CAPTURE_DELTA_METRICS(page, caseDef, { caseId, row, role, state, viewport, textScale });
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
    DELTA_RECORDS.push(eMetrics);
    const eProbePath = row + '/' + prefix + '-e.json';
    writeFileSync(resolve(outDir, eProbePath), JSON.stringify(eMetrics, null, 2) + '\\n');
    const filePaths = [
      eProbePath,`,
    );

    replace(
      'console.log(`S3-B capture complete:',
      `${SUMMARIZE_DELTA_FN}
writeFileSync(${JSON.stringify(DELTA_MEASUREMENTS_PATH)}, JSON.stringify(summarizeDeltaMeasurements(DELTA_RECORDS, manifest), null, 2) + '\\n');
console.log(\`S3-B capture complete:`,
    );

    return { ...module, source };
  },
});
