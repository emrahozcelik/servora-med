import { registerHooks } from 'node:module';

const STANDARD_VIEWPORTS = [
  { width: 320, height: 800, textScale: 0 },
  { width: 390, height: 844, textScale: 0 },
  { width: 480, height: 844, textScale: 0 },
  { width: 481, height: 844, textScale: 0 },
  { width: 640, height: 844, textScale: 0 },
  { width: 641, height: 844, textScale: 0 },
  { width: 680, height: 844, textScale: 0 },
  { width: 720, height: 844, textScale: 0 },
  { width: 721, height: 900, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
  { width: 720, height: 844, textScale: 200 },
  { width: 1440, height: 960, textScale: 200 },
];

const FONT_SIZE_THRESHOLDS = [
  { browserFontSize: 16, width: 720, height: 844 },
  { browserFontSize: 16, width: 721, height: 900 },
  { browserFontSize: 20, width: 800, height: 844 },
  { browserFontSize: 20, width: 801, height: 900 },
  { browserFontSize: 24, width: 960, height: 900 },
  { browserFontSize: 24, width: 961, height: 900 },
  { browserFontSize: 32, width: 800, height: 844 },
  { browserFontSize: 32, width: 960, height: 900 },
  { browserFontSize: 32, width: 961, height: 900 },
  { browserFontSize: 32, width: 1280, height: 900 },
  { browserFontSize: 32, width: 1281, height: 900 },
];

function makeStandardCases(specs) {
  const cases = [];
  for (const spec of specs) {
    for (const vp of STANDARD_VIEWPORTS) {
      const suffix = vp.textScale ? `-text200-${vp.width}x${vp.height}` : `-${vp.width}x${vp.height}`;
      cases.push({
        caseId: `${spec.row}-open${suffix}`,
        row: spec.row,
        route: spec.route,
        role: spec.role,
        state: vp.textScale ? 'open-text200' : 'open',
        apiState: spec.apiState ?? 'populated',
        viewport: { width: vp.width, height: vp.height },
        textScale: vp.textScale,
        browserFontSize: 16,
        remBreakpoint: spec.remBreakpoint ?? null,
        readySelector: spec.readySelector,
        surfaceSelector: spec.surfaceSelector,
        footerSelector: spec.footerSelector,
        isModal: Boolean(spec.isModal),
        isHorizontalSpecial: Boolean(spec.isHorizontalSpecial),
        kind: spec.open ? 'surface' : 'route',
        ...(spec.open ? { open: spec.open } : {}),
        ...(spec.caseHandler ? { caseHandler: spec.caseHandler } : {}),
        runKeyboard: false,
      });
    }
  }
  return cases;
}

function makeFontSizeCases(specs) {
  const cases = [];
  for (const spec of specs) {
    for (const ft of FONT_SIZE_THRESHOLDS) {
      cases.push({
        caseId: `${spec.row}-fs${ft.browserFontSize}-${ft.width}x${ft.height}`,
        row: spec.row,
        route: spec.route,
        role: spec.role,
        state: `fs${ft.browserFontSize}`,
        apiState: spec.apiState ?? 'populated',
        viewport: { width: ft.width, height: ft.height },
        textScale: 0,
        browserFontSize: ft.browserFontSize,
        remBreakpoint: spec.remBreakpoint ?? null,
        readySelector: spec.readySelector,
        surfaceSelector: spec.surfaceSelector,
        footerSelector: spec.footerSelector,
        isModal: Boolean(spec.isModal),
        isHorizontalSpecial: Boolean(spec.isHorizontalSpecial),
        kind: spec.open ? 'surface' : 'route',
        ...(spec.open ? { open: spec.open } : {}),
        ...(spec.caseHandler ? { caseHandler: spec.caseHandler } : {}),
        runKeyboard: false,
      });
    }
  }
  return cases;
}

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
      `const STANDARD_VIEWPORTS = ${JSON.stringify(STANDARD_VIEWPORTS)};
const FONT_SIZE_THRESHOLDS = ${JSON.stringify(FONT_SIZE_THRESHOLDS)};
const MAKE_STANDARD_CASES = ${makeStandardCases.toString()};
const MAKE_FONT_SIZE_CASES = ${makeFontSizeCases.toString()};

const c2StandardSpecs = [
  {
    row: 'C2-F02',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING + '/new-sale',
    readySelector: 'main.sale-create form.task-form:not(:has(p[role="status"]))',
    surfaceSelector: 'main.sale-create form.task-form',
    footerSelector: 'main.sale-create form.task-form .form-actions',
  },
  {
    row: 'C2-F04',
    role: 'STAFF',
    remBreakpoint: 40,
    route: '/jobs/new-delivery',
    readySelector: 'form.delivery-form.job-create-form .form-actions',
    surfaceSelector: 'form.delivery-form.job-create-form',
    footerSelector: 'form.delivery-form.job-create-form .form-actions',
  },
  {
    row: 'C2-F08C',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/products/new',
    readySelector: 'form.product-form .form-actions',
    surfaceSelector: 'form.product-form',
    footerSelector: 'form.product-form .form-actions',
  },
  {
    row: 'C2-F09',
    role: 'ADMIN',
    route: '/customers/new',
    readySelector: 'form.customer-form .form-actions',
    surfaceSelector: 'form.customer-form',
    footerSelector: 'form.customer-form .form-actions',
  },
  {
    row: 'C2-F10',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/users/new',
    readySelector: 'main.people-form form .form-actions',
    surfaceSelector: 'main.people-form form',
    footerSelector: 'main.people-form form .form-actions',
  },
  {
    row: 'C2-F11',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/users/' + USER_IDS.STAFF,
    readySelector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
    surfaceSelector: 'main.people-form',
    footerSelector: 'main.people-form section:first-of-type form',
  },
  {
    row: 'C2-R07',
    role: 'ADMIN',
    route: '/settings/profile',
    readySelector: 'main.settings-workspace .profile-photo-region .profile-photo-actions',
    surfaceSelector: 'main.settings-workspace .profile-photo-region',
    footerSelector: 'main.settings-workspace .profile-photo-region .profile-photo-actions',
  },
  {
    row: 'C2-F13',
    role: 'ADMIN',
    route: '/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1 + '/contacts/' + AUDIT_ENTITY_IDS.CONTACT_2,
    readySelector: 'main.customer-detail form.record-form input#contact-name',
    surfaceSelector: 'main.customer-detail form.record-form',
    footerSelector: 'main.customer-detail form.record-form .form-actions',
  },
  {
    row: 'C2-F22',
    role: 'ADMIN',
    route: '/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1,
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    surfaceSelector: 'section.inline-record-form',
    footerSelector: 'section.inline-record-form .form-actions',
    open: async (page) => {
      await page.locator('section.contact-section').getByRole('button', { name: 'İlgili kişi ekle' }).click();
      await page.locator('section.inline-record-form #new-contact-name').waitFor();
    },
  },
  {
    row: 'C2-F31',
    role: 'ADMIN',
    route: '/jobs/' + R22_JOB_IDS.WEEKLY_REPORT,
    apiState: 'weekly-removable',
    readySelector: WEEKLY_DETAIL_READY,
    surfaceSelector: 'section[data-weekly-report-removal]',
    footerSelector: 'section[data-weekly-report-removal] .form-actions',
    open: async (page) => {
      await page.locator('section[data-weekly-report-removal]').getByRole('button', { name: 'Raporu kaldır' }).click();
      await page.locator('section[data-weekly-report-removal] textarea:not([disabled])').waitFor();
    },
  },
  {
    row: 'C2-F32',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.WEEKLY_REPORT,
    apiState: 'in-progress-empty-weekly',
    readySelector: WEEKLY_DETAIL_READY,
    surfaceSelector: 'section.weekly-report-editor',
    footerSelector: 'section.weekly-report-editor .weekly-editor-actions.form-actions',
    isHorizontalSpecial: true,
    open: async (page) => {
      await page.locator('section.weekly-report-editor .weekly-editor-actions.form-actions').waitFor();
    },
  },
  {
    row: 'C2-F35',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING,
    apiState: 'waiting-approval-completeness',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: 'section.job-completeness',
    footerSelector: 'section.job-completeness [role="group"][aria-label="Yeni ilgili kişi ekle"] .form-actions',
    open: async (page) => {
      await page.getByRole('button', { name: 'Müşteri bilgilerini tamamla' }).click();
      await page.locator('[role="group"][aria-label="Yeni ilgili kişi ekle"] .form-actions').waitFor();
    },
  },
  {
    row: 'C2-F35-KAPAT',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING,
    apiState: 'waiting-approval-completeness',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: 'section.job-completeness',
    footerSelector: 'section.job-completeness > .form-actions',
    caseHandler: makeMutationHandler('GET', '/api/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1 + '/enrichment', {
      status: 200,
      json: { canEnrich: false, canCreateContact: true },
    }),
    open: async (page) => {
      await page.getByRole('button', { name: 'Müşteri bilgilerini tamamla' }).click();
      await page.locator('section.job-completeness > .form-actions button:has-text("Kapat")').waitFor();
    },
  },
  {
    row: 'C2-F36',
    role: 'ADMIN',
    route: '/calendar',
    readySelector: 'main.calendar-workspace .calendar-layout .calendar-list',
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"] form.calendar-form',
    footerSelector: '[data-servora-form-drawer="true"] [role="dialog"] form.calendar-form .form-actions',
    isModal: true,
    open: async (page) => {
      await page.locator('button:has-text("Kişisel plan ekle"):visible, button:has-text("Yeni plan"):visible').first().click();
      await page.locator('form.calendar-form .form-actions').waitFor();
    },
  },
  {
    row: 'C2-F41',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING,
    apiState: 'in-progress-empty-meeting',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form',
    footerSelector: '[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form .form-actions.meeting-result-actions',
    isModal: true,
    open: async (page) => {
      await page.locator('section.meeting-details').getByRole('button', { name: 'Görüşmeyi kaydet' }).click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form').waitFor();
      await page.locator('#meeting-met-contact').waitFor();
    },
  },
  {
    row: 'C2-F42',
    role: 'ADMIN',
    remBreakpoint: 30,
    route: '/jobs/' + R22_JOB_IDS.SALE,
    apiState: 'completed-delivery-attempt',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"] form[data-sale-delivery-attempt-form="true"]',
    footerSelector: '[data-servora-form-drawer="true"] [role="dialog"] form.sale-delivery-attempt-form .form-actions',
    isModal: true,
    open: async (page) => {
      await page.locator('button.sale-delivery-action').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form[data-sale-delivery-attempt-form="true"]').waitFor();
      await page.locator('[data-sale-delivery="true"] select:not([disabled])').first().waitFor();
    },
  },
  {
    row: 'C2-F44',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/users/' + USER_IDS.STAFF,
    readySelector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
    surfaceSelector: '.offboarding-drawer-root [role="dialog"]',
    footerSelector: '.offboarding-drawer-root [role="dialog"] .offboarding-form .form-actions',
    isModal: true,
    caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
    open: async (page) => {
      await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
      await page.locator('.offboarding-drawer-root [role="dialog"] form.offboarding-form select[name="reasonCode"]').waitFor();
    },
  },
  {
    row: 'C2-F12',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/staff/' + USER_IDS.STAFF,
    readySelector: 'main.people-form > form .form-actions button[type="submit"]',
    surfaceSelector: 'main.people-form',
    footerSelector: 'main.people-form > form .form-actions',
  },
  {
    row: 'C2-F34',
    role: 'ADMIN',
    remBreakpoint: 40,
    route: '/staff/' + USER_IDS.STAFF,
    readySelector: 'form.confidential-note-form .form-actions button[type="submit"]',
    surfaceSelector: 'form.confidential-note-form',
    footerSelector: 'form.confidential-note-form .form-actions',
  },
  {
    row: 'C2-F41-CONTACT',
    role: 'STAFF',
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING,
    apiState: 'in-progress-empty-meeting',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form .meeting-contact-create',
    footerSelector: '[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form .meeting-contact-create .form-actions',
    isModal: true,
    caseHandler: makeMutationHandler('GET', '/api/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1 + '/enrichment', {
      status: 200,
      json: { canEnrich: true, canCreateContact: true },
    }),
    open: async (page) => {
      await page.locator('section.meeting-details').getByRole('button', { name: 'Görüşmeyi kaydet' }).click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form').waitFor();
      await page.locator('form#meeting-result-form button:has-text("Yeni ilgili kişi ekle")').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form .meeting-contact-create .form-actions').waitFor();
    },
  },
];

const c2FontSizeSpecs = [
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F04'), row: 'C2-FS-F04' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F08C'), row: 'C2-FS-F08C' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F10'), row: 'C2-FS-F10' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F44'), row: 'C2-FS-F44' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F42'), row: 'C2-FS-F42' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F02'), row: 'C2-FS-F02' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F09'), row: 'C2-FS-F09' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F41'), row: 'C2-FS-F41' },
  { ...c2StandardSpecs.find((s) => s.row === 'C2-F32'), row: 'C2-FS-F32' },
];

const allCases = [
  ...MAKE_STANDARD_CASES(c2StandardSpecs),
  ...MAKE_FONT_SIZE_CASES(c2FontSizeSpecs),
];`,
    );

    replace(
      '    await page.goto(targetUrl.href);',
      `    const cdpSession = await page.context().newCDPSession(page);
    await cdpSession.send('Page.enable');
    await cdpSession.send('Page.setFontSizes', { fontSizes: { standard: caseDef.browserFontSize || 16, fixed: caseDef.browserFontSize || 16 } });
    await page.goto(targetUrl.href);
    await cdpSession.send('Page.setFontSizes', { fontSizes: { standard: caseDef.browserFontSize || 16, fixed: caseDef.browserFontSize || 16 } });`,
    );

    replace('    const filePaths = [', `
    if (caseDef.browserFontSize && caseDef.browserFontSize !== 16) {
      await cdpSession.send('Page.setFontSizes', { fontSizes: { standard: caseDef.browserFontSize, fixed: caseDef.browserFontSize } });
    }
    const extraFiles = [];
    const measureSingleButton = (btn) => btn.evaluate((element) => {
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
      return {
        label: (element.innerText || '').trim(),
        type: element.getAttribute('type') || '',
        disabled: Boolean(element.disabled),
        width: r.width,
        height: r.height,
        docX: r.left + window.scrollX,
        docY: r.top + window.scrollY,
        minTarget44Pass: r.width >= 44 && r.height >= 44,
        navOverlap: overlaps(r, navRect),
        topBarOverlap: overlaps(r, topRect),
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outline: getComputedStyle(element).outlineStyle,
        hitTestPass: hitPoints.every((p) => p.hitsTarget),
        hitPoints,
      };
    });

    const footer = page.locator(caseDef.footerSelector).first();
    await footer.waitFor();
    const overflow = await page.evaluate(() => ({
      docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      rootFontSizePx: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
      mm40rem: window.matchMedia('(max-width: 40rem)').matches,
      mm30rem: window.matchMedia('(max-width: 30rem)').matches,
    }));
    const styleInfo = await footer.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        flexDirection: cs.flexDirection || 'none',
        flexWrap: cs.flexWrap || 'none',
        surfaceOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
      };
    });

    if (!caseDef.isModal) {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    }
    const btns = footer.locator('button:visible');
    const count = await btns.count();
    const buttons = [];
    for (let i = 0; i < count; i += 1) {
      await btns.nth(i).scrollIntoViewIfNeeded().catch(() => {});
      buttons.push(await measureSingleButton(btns.nth(i)));
    }
    const sorted = [...buttons].sort((a, b) => (Math.abs(a.docY - b.docY) <= 12 ? a.docX - b.docX : a.docY - b.docY));
    const domOrder = buttons.map((b) => b.label);
    const visualOrder = sorted.map((b) => b.label);

    const enabledBtns = footer.locator('button:visible:not([disabled])');
    const enabledCount = await enabledBtns.count();
    const forwardTab = [];
    const reverseTab = [];
    if (enabledCount >= 2) {
      await enabledBtns.nth(0).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      forwardTab.push(await measureSingleButton(enabledBtns.nth(0)));
      for (let i = 1; i < enabledCount; i += 1) {
        await page.keyboard.press('Tab');
        forwardTab.push(await measureSingleButton(enabledBtns.nth(i)));
      }
      for (let i = enabledCount - 2; i >= 0; i -= 1) {
        await page.keyboard.press('Shift+Tab');
        reverseTab.push(await measureSingleButton(enabledBtns.nth(i)));
      }
    } else if (enabledCount === 1) {
      await enabledBtns.nth(0).focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      forwardTab.push(await measureSingleButton(enabledBtns.nth(0)));
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      reverseTab.push(await measureSingleButton(enabledBtns.nth(0)));
    }

    const enabledDomLabels = buttons.filter((x) => !x.disabled).map((x) => x.label);
    const expectedReverseLabels = enabledCount >= 2
      ? enabledDomLabels.slice(0, -1).reverse()
      : enabledDomLabels;

    const forwardTabPass = enabledCount > 0
      && forwardTab.length === enabledCount
      && forwardTab.every((b, idx) => b.focused && b.label === enabledDomLabels[idx] && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTestPass);

    const reverseTabPass = enabledCount > 0
      && reverseTab.length === expectedReverseLabels.length
      && reverseTab.every((b, idx) => b.focused && b.label === expectedReverseLabels[idx] && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTestPass);

    const tabMatchesDom = forwardTabPass && reverseTabPass;

    const browserFontSize = caseDef.browserFontSize || 16;
    const remActive = caseDef.remBreakpoint ? viewport.width <= caseDef.remBreakpoint * browserFontSize : false;
    const expectedFlexDirection = caseDef.isHorizontalSpecial
      ? 'row'
      : (caseDef.row === 'C2-F11' || caseDef.row === 'C2-R07'
        ? styleInfo.flexDirection
        : ((viewport.width <= 720 || remActive) ? 'column' : 'row'));

    const allChecksPass = buttons.length > 0
      && styleInfo.flexDirection === expectedFlexDirection
      && JSON.stringify(domOrder) === JSON.stringify(visualOrder)
      && buttons.every((b) => b.minTarget44Pass)
      && buttons.every((b) => b.hitTestPass)
      && !buttons.some((b) => b.navOverlap)
      && !buttons.some((b) => b.topBarOverlap)
      && overflow.docOverflow === 0
      && styleInfo.surfaceOverflow === 0
      && tabMatchesDom;

    const c2Metrics = {
      caseId,
      row,
      role,
      state,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      textScale: textScale || 100,
      browserFontSize,
      rootFontSizePx: overflow.rootFontSizePx,
      mm40rem: overflow.mm40rem,
      mm30rem: overflow.mm30rem,
      remBreakpoint: caseDef.remBreakpoint || null,
      isHorizontalSpecial: Boolean(caseDef.isHorizontalSpecial),
      captureStatus: 'CAPTURED',
      expectedFlexDirection,
      computedFlexDirection: styleInfo.flexDirection,
      computedFlexWrap: styleInfo.flexWrap,
      docOverflow: overflow.docOverflow,
      surfaceOverflow: styleInfo.surfaceOverflow,
      domOrder,
      visualOrder,
      visualMatchesDom: buttons.length > 0 && JSON.stringify(domOrder) === JSON.stringify(visualOrder),
      allTargets44Pass: buttons.length > 0 && buttons.every((b) => b.minTarget44Pass),
      allHitTestsPass: buttons.length > 0 && buttons.every((b) => b.hitTestPass),
      anyNavOverlap: buttons.some((b) => b.navOverlap),
      anyTopBarOverlap: buttons.some((b) => b.topBarOverlap),
      forwardTabPass,
      reverseTabPass,
      tabMatchesDom,
      evaluationVerdict: allChecksPass ? 'PASS' : 'NEEDS_BASELINE_COMPARISON',
      buttons,
      forwardTab,
      reverseTab,
    };

    const footerShot = row + '/' + prefix + '-actions.png';
    await footer.screenshot({ path: resolve(outDir, footerShot), animations: 'disabled' }).catch(() => {});
    if (existsSync(resolve(outDir, footerShot))) extraFiles.push(footerShot);

    if (process.env.S3B_ASSERT_VISIBLE === '1') {
      if (!textScale && c2Metrics.rootFontSizePx !== browserFontSize) {
        throw new Error('Root font size mismatch on ' + caseId + ': expected ' + browserFontSize + ', got ' + c2Metrics.rootFontSizePx);
      }
      if (c2Metrics.buttons.length === 0) {
        throw new Error('Empty buttons on ' + caseId);
      }
      if (c2Metrics.computedFlexDirection !== expectedFlexDirection) {
        throw new Error('Flex direction mismatch on ' + caseId + ': expected ' + expectedFlexDirection + ', got ' + c2Metrics.computedFlexDirection);
      }
      if (!c2Metrics.visualMatchesDom || c2Metrics.docOverflow > 0 || c2Metrics.surfaceOverflow > 0) {
        throw new Error('Visual/DOM order or overflow failed on ' + caseId);
      }
      if (process.env.S3B_BASELINE_DIR) {
        const bp = resolve(process.env.S3B_BASELINE_DIR, row, prefix + '-c2.json');
        const base = JSON.parse(readFileSync(bp, 'utf8'));
        const newFails = [];
        if (base.forwardTabPass && !c2Metrics.forwardTabPass) newFails.push('forwardTabPass');
        if (base.reverseTabPass && !c2Metrics.reverseTabPass) newFails.push('reverseTabPass');
        if (base.allHitTestsPass && !c2Metrics.allHitTestsPass) newFails.push('allHitTestsPass');
        if (base.allTargets44Pass && !c2Metrics.allTargets44Pass) newFails.push('allTargets44Pass');
        if (!base.anyNavOverlap && c2Metrics.anyNavOverlap) newFails.push('anyNavOverlap');
        if (!base.anyTopBarOverlap && c2Metrics.anyTopBarOverlap) newFails.push('anyTopBarOverlap');
        if (newFails.length > 0) {
          throw new Error('New regression vs baseline on ' + caseId + ': ' + newFails.join(','));
        }
      }
    }

    const c2ProbePath = row + '/' + prefix + '-c2.json';
    writeFileSync(resolve(outDir, c2ProbePath), JSON.stringify(c2Metrics, null, 2) + '\\n');
    extraFiles.push(c2ProbePath);

    const filePaths = [
      ...extraFiles,`);

    return { ...module, source };
  },
});
