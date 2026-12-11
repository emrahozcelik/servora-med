import { registerHooks } from 'node:module';

const OPEN_WIDTHS = [
  { width: 320, height: 800 },
  { width: 390, height: 844 },
  { width: 720, height: 844 },
  { width: 721, height: 900 },
  { width: 1440, height: 960 },
];

const TEXT200_WIDTHS = [
  { width: 390, height: 844 },
  { width: 1440, height: 960 },
];

const STATE_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

const NOT_ELIGIBLE_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
];

function makeCasesForSaleCreate({
  roleRows,
  route,
  readySelector,
  surfaceSelector,
  states,
}) {
  const cases = [];
  for (const [rowId, role] of roleRows) {
    for (const vp of OPEN_WIDTHS) {
      cases.push({
        caseId: `${rowId}-open-${vp.width}x${vp.height}`,
        row: rowId,
        route,
        role,
        state: 'open',
        apiState: 'populated',
        viewport: vp,
        textScale: 0,
        readySelector,
        surfaceSelector,
        isModal: false,
        kind: 'route',
        runKeyboard: false,
      });
    }
    for (const vp of TEXT200_WIDTHS) {
      cases.push({
        caseId: `${rowId}-open-text200-${vp.width}x${vp.height}`,
        row: rowId,
        route,
        role,
        state: 'open-text200',
        apiState: 'populated',
        viewport: vp,
        textScale: 200,
        readySelector,
        surfaceSelector,
        isModal: false,
        kind: 'route',
        runKeyboard: false,
      });
    }
    for (const st of states) {
      const vps = st.viewports ?? STATE_VIEWPORTS;
      for (const sv of vps) {
        const suffix = sv.textScale ? `-text200-${sv.width}x${sv.height}` : `-${sv.width}x${sv.height}`;
        const built = typeof st.caseFactory === 'function' ? st.caseFactory() : {};
        cases.push({
          caseId: `${rowId}-${st.name}${suffix}`,
          row: rowId,
          route,
          role,
          state: sv.textScale ? `${st.name}-text200` : st.name,
          apiState: st.apiState ?? 'populated',
          viewport: { width: sv.width, height: sv.height },
          textScale: sv.textScale,
          readySelector: st.readySelector ?? readySelector,
          surfaceSelector,
          isModal: false,
          kind: 'route',
          ...(st.act ? { act: st.act } : {}),
          ...(st.waitSelector ? { waitSelector: st.waitSelector } : {}),
          ...(st.pendingSelector ? { pendingSelector: st.pendingSelector } : {}),
          ...(st.skipAriaBusy ? { skipAriaBusy: st.skipAriaBusy } : {}),
          caseHandler: built.caseHandler ?? st.caseHandler,
          ...(built.saleRetryLog ? { saleRetryLog: built.saleRetryLog } : {}),
          runKeyboard: false,
        });
      }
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
      `const FINAL_C_MAKE = ${makeCasesForSaleCreate.toString()};
const OPEN_WIDTHS = ${JSON.stringify(OPEN_WIDTHS)};
const TEXT200_WIDTHS = ${JSON.stringify(TEXT200_WIDTHS)};
const STATE_VIEWPORTS = ${JSON.stringify(STATE_VIEWPORTS)};
const NOT_ELIGIBLE_VIEWPORTS = ${JSON.stringify(NOT_ELIGIBLE_VIEWPORTS)};

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function makeSaleRetryCaseFactory(expectedPath) {
  return () => {
    const log = [];
    const caseHandler = (reqMethod, reqPath, _searchParams, request) => {
      if (reqMethod !== 'POST' || reqPath !== expectedPath) return undefined;
      const rawBody = request?.postData?.() || '{}';
      const payload = JSON.parse(rawBody);
      const bodyHash = createHash('sha256').update(canonicalJson(payload)).digest('hex');
      const idx = log.length;
      log.push({
        requestIndex: idx + 1,
        phase: idx === 0 ? 'initialSubmit' : 'userRetry',
        clientActionId: String(payload.clientActionId || ''),
        bodyHash,
      });
      if (idx === 0) {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Satış kaydı geçici olarak oluşturulamadı.' },
        };
      }
      return {
        status: 201,
        json: { jobCardId: R22_JOB_IDS.SALE, version: 1 },
      };
    };
    return { saleRetryLog: log, caseHandler };
  };
}

const F02_POST_PATH = '/api/job-cards/' + R22_JOB_IDS.SALES_MEETING + '/sales';
const F03_POST_PATH = '/api/job-cards/sales';

const finalCCases = [
  ...FINAL_C_MAKE({
    roleRows: [['F02C-A', 'ADMIN'], ['F02C-M', 'MANAGER'], ['F02C-S', 'STAFF']],
    route: '/jobs/' + R22_JOB_IDS.SALES_MEETING + '/new-sale',
    readySelector: 'main.sale-create form.task-form:not(:has(p[role="status"]))',
    surfaceSelector: 'main.sale-create',
    states: [
      {
        name: 'validation-error',
        act: async (page) => {
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .form-error[role="alert"]',
      },
      {
        name: 'submit-pending',
        skipAriaBusy: true,
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        pendingSelector: 'main.sale-create form.task-form button[type="submit"]:has-text("Kaydediliyor…")',
        caseHandler: makeMutationHandler('POST', F02_POST_PATH, { hold: true }),
      },
      {
        name: 'server-error',
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .detail-feedback',
        caseFactory: makeSaleRetryCaseFactory(F02_POST_PATH),
      },
      {
        name: 'rejected',
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .form-error[role="alert"]',
        caseHandler: makeMutationHandler('POST', F02_POST_PATH, {
          status: 409,
          json: { code: 'SALE_FROM_VISIT_ACTIVE_EXISTS', error: 'Bu ziyaret için aktif satış kaydı zaten var.' },
        }),
      },
      {
        name: 'not-eligible',
        apiState: 'not-eligible',
        viewports: NOT_ELIGIBLE_VIEWPORTS,
        readySelector: 'main.sale-create section h2:has-text("Bu ziyaretten satış oluşturulamıyor")',
        caseHandler: makeMutationHandler('GET', '/api/job-cards/' + R22_JOB_IDS.SALES_MEETING + '/sale-create-context', {
          status: 200,
          json: {
            sourceVisitId: R22_JOB_IDS.SALES_MEETING,
            sourceVersion: 1,
            eligible: false,
            blockedReason: 'ACTIVE_SALE_EXISTS',
            customer: { id: '00000000-0000-4000-8000-000000000101', name: 'Marmara Ortodonti Kliniği' },
            assignee: { id: USER_IDS.STAFF, name: 'Ayşe Kaya' },
            plannedContact: null,
            metContact: null,
            activeSale: {
              access: 'FULL',
              id: R22_JOB_IDS.SALE,
              title: 'ProSeal kollajen membran ve kemik grefti satış onayı',
              status: 'WAITING_APPROVAL',
            },
          },
        }),
      },
    ],
  }),
  ...FINAL_C_MAKE({
    roleRows: [['F03C-A', 'ADMIN'], ['F03C-M', 'MANAGER'], ['F03C-S', 'STAFF']],
    route: '/jobs/new-sale',
    readySelector: 'main.sale-create form.task-form:not(:has(.field-status))',
    surfaceSelector: 'main.sale-create',
    states: [
      {
        name: 'validation-error',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef, { quantity: '0' }),
        waitSelector: 'main.sale-create .form-error[role="alert"]',
      },
      {
        name: 'submit-pending',
        skipAriaBusy: true,
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        pendingSelector: 'main.sale-create form.task-form button[type="submit"]:has-text("Kaydediliyor…")',
        caseHandler: makeMutationHandler('POST', F03_POST_PATH, { hold: true }),
      },
      {
        name: 'server-error',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        waitSelector: 'main.sale-create .detail-feedback',
        caseFactory: makeSaleRetryCaseFactory(F03_POST_PATH),
      },
      {
        name: 'rejected',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        waitSelector: 'main.sale-create .form-error[role="alert"]',
        caseHandler: makeMutationHandler('POST', F03_POST_PATH, {
          status: 409,
          json: { code: 'CUSTOMER_INACTIVE', error: 'Pasif müşteri için satış kaydı oluşturulamaz.' },
        }),
      },
    ],
  }),
];

const allCases = finalCCases;`,
    );

    replace('    const filePaths = [', `
    const extraFiles = [];
    const surfaceRowBase = row.split('-')[0];
    const isNotEligible = state === 'not-eligible';
    const isPendingState = state === 'submit-pending' || state === 'submit-pending-text200';
    const isRetryState = state === 'server-error' || state === 'server-error-text200';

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
        return {
          point: name,
          x: px,
          y: py,
          hitsTarget,
          hitTag: hit ? hit.tagName.toLowerCase() : '',
        };
      });
      const nav = document.querySelector('.mobile-bottom-nav');
      const topBar = document.querySelector('.mobile-top-bar') || document.querySelector('.desktop-shell-topbar');
      const navRect = nav ? nav.getBoundingClientRect() : null;
      const topRect = topBar ? topBar.getBoundingClientRect() : null;
      const overlaps = (a, b) => Boolean(
        a && b && b.width > 0 && b.height > 0
        && a.left < b.right && a.right > b.left
        && a.top < b.bottom && a.bottom > b.top
      );
      return {
        label: (element.innerText || '').trim(),
        className: typeof element.className === 'string' ? element.className : '',
        type: element.getAttribute('type') || '',
        disabled: Boolean(element.disabled),
        x: r.x,
        y: r.y,
        docX: r.left + window.scrollX,
        docY: r.top + window.scrollY,
        width: r.width,
        height: r.height,
        right: r.right,
        bottom: r.bottom,
        minTarget44Pass: r.width >= 44 && r.height >= 44,
        withinViewportX: r.left >= 0 && r.right <= window.innerWidth,
        withinViewportY: r.top >= 0 && r.bottom <= window.innerHeight,
        navOverlap: overlaps(r, navRect),
        topBarOverlap: overlaps(r, topRect),
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outline: getComputedStyle(element).outlineStyle,
        hitTest: {
          allPointsHitTarget: hitPoints.every((p) => p.hitsTarget),
          points: hitPoints,
        },
      };
    });

    const measureActionButtons = async (containerLocator) => {
      const btns = containerLocator.locator('button:visible');
      const count = await btns.count();
      const buttons = [];
      for (let i = 0; i < count; i += 1) {
        await btns.nth(i).scrollIntoViewIfNeeded().catch(() => {});
        buttons.push(await measureSingleButton(btns.nth(i)));
      }
      const sorted = [...buttons].sort((a, b) => (Math.abs(a.docY - b.docY) <= 12 ? a.docX - b.docX : a.docY - b.docY));
      const domOrder = buttons.map((b) => b.label);
      const visualOrder = sorted.map((b) => b.label);
      const hasButtons = buttons.length > 0;
      return {
        buttons,
        domOrder,
        visualOrder,
        visualMatchesDom: hasButtons && JSON.stringify(domOrder) === JSON.stringify(visualOrder),
        allTargets44Pass: hasButtons && buttons.every((b) => b.minTarget44Pass),
        allHitTestsPass: hasButtons && buttons.every((b) => b.hitTest.allPointsHitTarget),
        anyNavOverlap: buttons.some((b) => b.navOverlap),
        anyTopBarOverlap: buttons.some((b) => b.topBarOverlap),
      };
    };

    const actionFooter = isNotEligible ? null : page.locator('main.sale-create form.task-form .form-actions');
    const overflow = await page.evaluate(() => ({
      docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    }));

    const finalCMetrics = {
      caseId,
      row,
      surfaceRowBase,
      role,
      state,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      textScale: textScale || 100,
      actionMeasurementStatus: isNotEligible ? 'NOT_APPLICABLE' : 'MEASURED',
      actionMeasurementReason: isNotEligible
        ? 'SaleCreateScreen (web/src/SaleCreate.tsx:108-113) renders an ineligible notice without .form-actions when context.eligible is false.'
        : '',
      docOverflow: overflow.docOverflow,
      surfaceOverflow: 0,
      computedFlexDirection: 'none',
      computedFlexWrap: 'none',
      domOrder: [],
      visualOrder: [],
      visualMatchesDom: isNotEligible ? true : false,
      allTargets44Pass: isNotEligible ? true : false,
      allHitTestsPass: isNotEligible ? true : false,
      anyNavOverlap: false,
      anyTopBarOverlap: false,
      tabMatchesDom: true,
      buttons: [],
      forwardTab: [],
      reverseTab: [],
      retryButton: null,
      retryIdentity: {
        tested: false,
        distinctRequestCount: 0,
        initialClientActionId: '',
        retryClientActionId: '',
        clientActionIdMatches: false,
        bodyHashMatches: false,
        initialSubmit: {},
        userRetry: {},
        preserved: false,
      },
    };

    if (!isNotEligible && actionFooter && (await actionFooter.count()) > 0) {
      const styleInfo = await actionFooter.first().evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          flexDirection: cs.flexDirection || 'none',
          flexWrap: cs.flexWrap || 'none',
          surfaceOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
        };
      });
      finalCMetrics.computedFlexDirection = styleInfo.flexDirection;
      finalCMetrics.computedFlexWrap = styleInfo.flexWrap;
      finalCMetrics.surfaceOverflow = styleInfo.surfaceOverflow;

      const snap = await measureActionButtons(actionFooter.first());
      finalCMetrics.buttons = snap.buttons;
      finalCMetrics.domOrder = snap.domOrder;
      finalCMetrics.visualOrder = snap.visualOrder;
      finalCMetrics.visualMatchesDom = snap.visualMatchesDom;
      finalCMetrics.allTargets44Pass = snap.allTargets44Pass;
      finalCMetrics.allHitTestsPass = snap.allHitTestsPass;
      finalCMetrics.anyNavOverlap = snap.anyNavOverlap;
      finalCMetrics.anyTopBarOverlap = snap.anyTopBarOverlap;

      const footerShot = row + '/' + prefix + '-actions.png';
      await actionFooter.first().screenshot({ path: resolve(outDir, footerShot), animations: 'disabled' }).catch(() => {});
      if (existsSync(resolve(outDir, footerShot))) extraFiles.push(footerShot);

      if (!isPendingState && !isRetryState) {
        const btns = actionFooter.first().locator('button:visible:not([disabled])');
        const enabledCount = await btns.count();
        if (enabledCount >= 2) {
          await btns.nth(0).focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Shift+Tab');
          finalCMetrics.forwardTab.push(await measureSingleButton(btns.nth(0)));
          for (let i = 1; i < enabledCount; i += 1) {
            await page.keyboard.press('Tab');
            finalCMetrics.forwardTab.push(await measureSingleButton(btns.nth(i)));
          }
          const focusShot = row + '/' + prefix + '-focus.png';
          await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
          extraFiles.push(focusShot);
          for (let i = enabledCount - 2; i >= 0; i -= 1) {
            await page.keyboard.press('Shift+Tab');
            finalCMetrics.reverseTab.push(await measureSingleButton(btns.nth(i)));
          }
          const enabledDomLabels = finalCMetrics.buttons.filter((x) => !x.disabled).map((x) => x.label);
          finalCMetrics.tabMatchesDom = finalCMetrics.forwardTab.length === enabledCount
            && finalCMetrics.reverseTab.length === enabledCount - 1
            && finalCMetrics.forwardTab.every((b, idx) => b.focused && b.label === enabledDomLabels[idx])
            && finalCMetrics.forwardTab.every((b) => b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
        } else if (enabledCount === 1) {
          await btns.nth(0).focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          finalCMetrics.forwardTab.push(await measureSingleButton(btns.nth(0)));
          const focusShot = row + '/' + prefix + '-focus.png';
          await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
          extraFiles.push(focusShot);
          finalCMetrics.tabMatchesDom = finalCMetrics.forwardTab.length === 1
            && finalCMetrics.forwardTab.every((b) => b.focused && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
        } else {
          finalCMetrics.tabMatchesDom = false;
        }
      } else if (isRetryState) {
        const retryBtn = page.locator('main.sale-create .detail-feedback button:has-text("Özgün isteği tekrar dene")');
        await retryBtn.waitFor();
        await retryBtn.scrollIntoViewIfNeeded().catch(() => {});
        await retryBtn.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        const retryMetrics = await measureSingleButton(retryBtn);
        finalCMetrics.retryButton = retryMetrics;
        finalCMetrics.forwardTab.push(retryMetrics);
        const focusShot = row + '/' + prefix + '-focus.png';
        await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
        extraFiles.push(focusShot);
        finalCMetrics.tabMatchesDom = retryMetrics.focused && retryMetrics.focusVisible && retryMetrics.outline !== 'none'
          && !retryMetrics.navOverlap && !retryMetrics.topBarOverlap && retryMetrics.minTarget44Pass && retryMetrics.hitTest.allPointsHitTarget;

        const log = caseDef.saleRetryLog || [];
        if (log.length !== 1) {
          throw new Error('Expected 1 initial submit request before user retry on ' + caseId + ', got ' + log.length);
        }
        await retryBtn.click();
        await page.waitForFunction(() => document.querySelectorAll('main.sale-create .detail-feedback').length === 0, null, { timeout: 5000 }).catch(() => {});
        // Wait briefly for the POST response to be processed and logged
        await page.waitForTimeout(250);
        const req0 = log[0];
        const req1 = log[1];
        const hasTwo = log.length === 2 && Boolean(req0) && Boolean(req1);
        const idMatches = hasTwo && Boolean(req0.clientActionId) && req0.clientActionId === req1.clientActionId;
        const hashMatches = hasTwo && req0.bodyHash === req1.bodyHash;
        finalCMetrics.retryIdentity = {
          tested: true,
          distinctRequestCount: log.length,
          initialClientActionId: req0?.clientActionId || '',
          retryClientActionId: req1?.clientActionId || '',
          clientActionIdMatches: idMatches,
          bodyHashMatches: hashMatches,
          initialSubmit: req0 || {},
          userRetry: req1 || {},
          preserved: hasTwo && idMatches && hashMatches,
        };
      }

      if (process.env.S3B_ASSERT_VISIBLE === '1') {
        if (finalCMetrics.docOverflow > 0 || finalCMetrics.surfaceOverflow > 0) {
          throw new Error('Horizontal overflow on ' + caseId + ': doc=' + finalCMetrics.docOverflow + ' surface=' + finalCMetrics.surfaceOverflow);
        }
        if (finalCMetrics.buttons.length === 0) {
          throw new Error('Empty buttons array on MEASURED case ' + caseId);
        }
        if (!finalCMetrics.visualMatchesDom || !finalCMetrics.allTargets44Pass || !finalCMetrics.allHitTestsPass) {
          throw new Error('Order/target/hit-test failed on ' + caseId + ': visualMatchesDom=' + finalCMetrics.visualMatchesDom + ' allTargets44Pass=' + finalCMetrics.allTargets44Pass + ' allHitTestsPass=' + finalCMetrics.allHitTestsPass);
        }
        if (finalCMetrics.anyNavOverlap || finalCMetrics.anyTopBarOverlap || !finalCMetrics.tabMatchesDom) {
          throw new Error('Nav/topBar overlap or tab mismatch on ' + caseId);
        }
        if (JSON.stringify(finalCMetrics.domOrder) !== JSON.stringify(['Vazgeç', 'Satış kaydını oluştur']) && !isPendingState) {
          throw new Error('Unexpected SaleCreate DOM order on ' + caseId + ': ' + JSON.stringify(finalCMetrics.domOrder));
        }
        if (isRetryState && (!finalCMetrics.retryIdentity.tested || !finalCMetrics.retryIdentity.preserved)) {
          throw new Error('SaleCreate retry identity failed on ' + caseId + ': ' + JSON.stringify(finalCMetrics.retryIdentity));
        }
      }
    } else if (!isNotEligible && process.env.S3B_ASSERT_VISIBLE === '1') {
      throw new Error('Missing actionFooter on MEASURED case ' + caseId);
    }

    const finalCProbePath = row + '/' + prefix + '-finalc.json';
    writeFileSync(resolve(outDir, finalCProbePath), JSON.stringify(finalCMetrics, null, 2) + '\\n');
    extraFiles.push(finalCProbePath);

    const filePaths = [
      ...extraFiles,`);

    return { ...module, source };
  },
});
