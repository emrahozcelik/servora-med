import { registerHooks } from 'node:module';

const PRODUCT_ID = '00000000-0000-4000-8000-000000000621';
const PRODUCT_FIXTURE = {
  id: PRODUCT_ID,
  organizationId: '00000000-0000-4000-8000-000000000001',
  name: 'ProSeal Kollajen Membran 20x30mm',
  sku: 'PRS-MEM-2030',
  brand: 'ProSeal',
  category: 'Biyomateryal',
  model: 'Resorbable',
  unit: 'kutu',
  referencePrice: 2450,
  isActive: true,
  version: 1,
  createdAt: '2026-11-26T08:00:00.000Z',
  updatedAt: '2026-11-26T08:00:00.000Z',
  hasOperationHistory: true,
};

const ALL_WIDTHS = [
  { width: 320, height: 800 },
  { width: 390, height: 844 },
  { width: 480, height: 844 },
  { width: 481, height: 844 },
  { width: 640, height: 844 },
  { width: 641, height: 844 },
  { width: 680, height: 844 },
  { width: 720, height: 844 },
  { width: 721, height: 900 },
  { width: 1440, height: 960 },
];

const MANAGER_F08_TEXT200_WIDTHS = [
  { width: 390, height: 844 },
  { width: 641, height: 844 },
  { width: 680, height: 844 },
  { width: 720, height: 844 },
  { width: 721, height: 900 },
  { width: 1440, height: 960 },
];

const MANAGER_F08_STATE_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 680, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

const MANAGER_F42_WIDTHS = [
  { width: 390, height: 844 },
  { width: 480, height: 844 },
  { width: 481, height: 844 },
  { width: 680, height: 844 },
  { width: 720, height: 844 },
  { width: 721, height: 900 },
  { width: 1440, height: 960 },
];

const STATE_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 680, height: 844, textScale: 0 },
  { width: 720, height: 844, textScale: 0 },
  { width: 721, height: 900, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

const F44_OPEN_READY_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 641, height: 844, textScale: 0 },
  { width: 680, height: 844, textScale: 0 },
  { width: 720, height: 844, textScale: 0 },
  { width: 721, height: 900, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

const F44_UNCERTAIN_VIEWPORTS = [
  { width: 390, height: 844, textScale: 0 },
  { width: 680, height: 844, textScale: 0 },
  { width: 1440, height: 960, textScale: 0 },
  { width: 390, height: 844, textScale: 200 },
];

function makeCasesForSurface({
  roleRows,
  route,
  hostApiState = 'populated',
  readySelector,
  surfaceSelector,
  isModal = false,
  open = async () => {},
  baseHandler,
  states,
  skipAllWidthsStates = false,
  openWidthsByRole = null,
  text200WidthsByRole = null,
  stateViewportsByRole = null,
  statesRoles = null,
}) {
  const cases = [];
  for (const [rowId, role] of roleRows) {
    const openWidths = openWidthsByRole?.[role] ?? ALL_WIDTHS;
    const text200Widths = text200WidthsByRole?.[role] ?? ALL_WIDTHS;
    for (const vp of openWidths) {
      cases.push({
        caseId: `${rowId}-open-${vp.width}x${vp.height}`,
        row: rowId,
        route,
        role,
        state: 'open',
        apiState: hostApiState,
        viewport: vp,
        textScale: 0,
        readySelector,
        surfaceSelector,
        isModal,
        kind: 'surface',
        open,
        ...(baseHandler ? { caseHandler: baseHandler } : {}),
        runKeyboard: false,
      });
    }
    for (const vp of text200Widths) {
      cases.push({
        caseId: `${rowId}-open-text200-${vp.width}x${vp.height}`,
        row: rowId,
        route,
        role,
        state: 'open-text200',
        apiState: hostApiState,
        viewport: vp,
        textScale: 200,
        readySelector,
        surfaceSelector,
        isModal,
        kind: 'surface',
        open,
        ...(baseHandler ? { caseHandler: baseHandler } : {}),
        runKeyboard: false,
      });
    }

    if (!skipAllWidthsStates && states && (!statesRoles || statesRoles.includes(role))) {
      const defaultStateViewports = stateViewportsByRole?.[role] ?? STATE_VIEWPORTS;
      for (const st of states) {
        const viewportsForState = st.viewports ?? defaultStateViewports;
        for (const sv of viewportsForState) {
          const suffix = sv.textScale ? `-text200-${sv.width}x${sv.height}` : `-${sv.width}x${sv.height}`;
          const built = typeof st.caseFactory === 'function' ? st.caseFactory() : {};
          cases.push({
            caseId: `${rowId}-${st.name}${suffix}`,
            row: rowId,
            route,
            role,
            state: sv.textScale ? `${st.name}-text200` : st.name,
            apiState: st.apiState ?? hostApiState,
            viewport: { width: sv.width, height: sv.height },
            textScale: sv.textScale,
            readySelector,
            surfaceSelector: st.surfaceSelector ?? surfaceSelector,
            isModal,
            kind: 'surface',
            open,
            ...(st.act ? { act: st.act } : {}),
            ...(st.waitSelector ? { waitSelector: st.waitSelector } : {}),
            ...(st.pendingSelector ? { pendingSelector: st.pendingSelector } : {}),
            caseHandler: built.caseHandler ?? st.caseHandler ?? baseHandler,
            ...(built.f44ExecuteLog ? { f44ExecuteLog: built.f44ExecuteLog } : {}),
            ...(st.f44ExpectedOutcome ? { f44ExpectedOutcome: st.f44ExpectedOutcome } : {}),
            runKeyboard: false,
          });
        }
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
      `const FINAL_B_PRODUCT_ID = ${JSON.stringify(PRODUCT_ID)};
const FINAL_B_PRODUCT = ${JSON.stringify(PRODUCT_FIXTURE)};
const FINAL_B_MAKE = ${makeCasesForSurface.toString()};
const ALL_WIDTHS = ${JSON.stringify(ALL_WIDTHS)};
const MANAGER_F08_TEXT200_WIDTHS = ${JSON.stringify(MANAGER_F08_TEXT200_WIDTHS)};
const MANAGER_F08_STATE_VIEWPORTS = ${JSON.stringify(MANAGER_F08_STATE_VIEWPORTS)};
const MANAGER_F42_WIDTHS = ${JSON.stringify(MANAGER_F42_WIDTHS)};
const STATE_VIEWPORTS = ${JSON.stringify(STATE_VIEWPORTS)};
const F44_OPEN_READY_VIEWPORTS = ${JSON.stringify(F44_OPEN_READY_VIEWPORTS)};
const F44_UNCERTAIN_VIEWPORTS = ${JSON.stringify(F44_UNCERTAIN_VIEWPORTS)};

const f08CreateBase = makeMutationHandler('POST', '/api/products', { status: 201, json: FINAL_B_PRODUCT });
const f08EditGet = makeMutationHandler('GET', '/api/products/' + FINAL_B_PRODUCT_ID, { status: 200, json: FINAL_B_PRODUCT });

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function makeF44RetryCaseFactory(expectedOutcome) {
  return () => {
    const log = [];
    const previewHandler = makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN });
    const executeHandler = (reqMethod, reqPath, _searchParams, request) => {
      if (reqMethod !== 'POST' || reqPath !== F44_EXECUTE_PATH) return undefined;
      const rawBody = request?.postData?.() || '{}';
      const payload = JSON.parse(rawBody);
      const bodyHash = createHash('sha256').update(canonicalJson(payload)).digest('hex');
      const idx = log.length;
      const phase = idx === 0 ? 'initialExecute' : idx === 1 ? 'autoReconciliation' : 'userRetry';
      log.push({
        requestIndex: idx + 1,
        phase,
        clientActionId: String(payload.clientActionId || ''),
        planHash: String(payload.planHash || ''),
        reasonCode: String(payload.reasonCode || ''),
        decisions: {
          jobDecisions: payload.jobDecisions || [],
          customerDecisions: payload.customerDecisions || [],
          calendarDecisions: payload.calendarDecisions || [],
          followUpDecisions: payload.followUpDecisions || [],
          reminderDecisions: payload.reminderDecisions || [],
        },
        bodyHash,
      });
      if (idx < 2) {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel erişimi geçici olarak sonlandırılamadı.' },
        };
      }
      if (expectedOutcome === 'UNCERTAIN') {
        return {
          status: 409,
          json: { code: 'ACTION_IN_PROGRESS', error: 'İşlem sunucuda hâlâ sürüyor.' },
        };
      }
      const customers = payload.customerDecisions || [];
      return {
        status: 200,
        json: {
          status: 'OFFBOARDED',
          targetUserId: USER_IDS.STAFF,
          planHash: String(payload.planHash || ''),
          summary: {
            jobCardsTransferred: (payload.jobDecisions || []).length,
            customersReassigned: customers.filter((d) => d.action === 'REASSIGN').length,
            customersUnassigned: customers.filter((d) => d.action === 'UNASSIGN').length,
            calendarAssignmentsTransferred: (payload.calendarDecisions || []).length,
            followUpAssignmentsTransferred: (payload.followUpDecisions || []).length,
            remindersHandled: (payload.reminderDecisions || []).length,
          },
        },
      };
    };
    return {
      f44ExecuteLog: log,
      caseHandler: combineHandlers(previewHandler, executeHandler),
    };
  };
}

const finalBCases = [
  ...FINAL_B_MAKE({
    roleRows: [['F08C-A', 'ADMIN'], ['F08C-M', 'MANAGER']],
    route: '/products/new',
    readySelector: 'form.product-form .form-actions button[type="submit"]',
    surfaceSelector: 'form.product-form',
    baseHandler: f08CreateBase,
    text200WidthsByRole: { MANAGER: MANAGER_F08_TEXT200_WIDTHS },
    stateViewportsByRole: { MANAGER: MANAGER_F08_STATE_VIEWPORTS },
    states: [
      {
        name: 'validation-error',
        act: async (page) => {
          await page.locator('form.product-form button[type="submit"]').click();
        },
        waitSelector: 'form.product-form #product-name-error',
      },
      {
        name: 'pending',
        caseHandler: makeMutationHandler('POST', '/api/products', { hold: true }),
        act: async (page) => {
          await page.locator('#product-name').fill('Dental İmplant Titanyum Vida Seti');
          await page.locator('form.product-form button[type="submit"]').click();
        },
        pendingSelector: 'form.product-form button[type="submit"]:has-text("Oluşturuluyor…")',
      },
      {
        name: 'server-error',
        caseHandler: makeMutationHandler('POST', '/api/products', { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Ürün geçici olarak oluşturulamadı.' } }),
        act: async (page) => {
          await page.locator('#product-name').fill('Dental İmplant Titanyum Vida Seti');
          await page.locator('form.product-form button[type="submit"]').click();
        },
        waitSelector: 'main.product-create .form-error[role="alert"]',
      },
    ],
  }),
  ...FINAL_B_MAKE({
    roleRows: [['F08E-A', 'ADMIN'], ['F08E-M', 'MANAGER']],
    route: '/products/' + FINAL_B_PRODUCT_ID,
    readySelector: 'main.product-detail button:has-text("Ürünü düzenle")',
    surfaceSelector: 'form.product-form',
    open: async (page) => {
      await page.locator('main.product-detail button:has-text("Ürünü düzenle")').click();
      await page.locator('form.product-form .form-actions button[type="submit"]').waitFor();
    },
    baseHandler: f08EditGet,
    text200WidthsByRole: { MANAGER: MANAGER_F08_TEXT200_WIDTHS },
    stateViewportsByRole: { MANAGER: MANAGER_F08_STATE_VIEWPORTS },
    states: [
      {
        name: 'validation-error',
        caseHandler: f08EditGet,
        act: async (page) => {
          await page.locator('#product-name').fill('');
          await page.locator('form.product-form button[type="submit"]').click();
        },
        waitSelector: 'form.product-form #product-name-error',
      },
      {
        name: 'pending',
        caseHandler: combineHandlers(f08EditGet, makeMutationHandler('PATCH', '/api/products/' + FINAL_B_PRODUCT_ID, { hold: true })),
        act: async (page) => {
          await page.locator('form.product-form button[type="submit"]').click();
        },
        pendingSelector: 'form.product-form button[type="submit"]:has-text("Kaydediliyor…")',
      },
      {
        name: 'server-error',
        caseHandler: combineHandlers(
          f08EditGet,
          makeMutationHandler('PATCH', '/api/products/' + FINAL_B_PRODUCT_ID, { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Ürün değişiklikleri geçici olarak kaydedilemedi.' } }),
        ),
        act: async (page) => {
          await page.locator('form.product-form button[type="submit"]').click();
        },
        waitSelector: '.form-error[role="alert"]',
      },
    ],
  }),
  ...FINAL_B_MAKE({
    roleRows: [['F10-A', 'ADMIN']],
    route: '/users/new',
    readySelector: 'main.people-form form .form-actions button[type="submit"]',
    surfaceSelector: 'main.people-form form',
    states: [
      {
        name: 'validation-error',
        act: async (page) => {
          await page.locator('#user-name').fill('Mert Kaya');
          await page.locator('#user-email').fill('mert@example.test');
          await page.locator('#temporary-password').fill('Kisa123');
          await page.locator('main.people-form form button[type="submit"]').click();
        },
        waitSelector: 'main.people-form .form-error[role="alert"]',
      },
      {
        name: 'pending',
        caseHandler: makeMutationHandler('POST', '/api/users', { hold: true }),
        act: async (page) => {
          await page.locator('#user-name').fill('Mert Kaya');
          await page.locator('#user-email').fill('mert@example.test');
          await page.locator('#temporary-password').fill('GuvenliParola2026!');
          await page.locator('main.people-form form button[type="submit"]').click();
        },
        pendingSelector: 'main.people-form form button[type="submit"]:has-text("Oluşturuluyor…")',
      },
      {
        name: 'server-error',
        caseHandler: makeMutationHandler('POST', '/api/users', { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Kullanıcı geçici olarak oluşturulamadı.' } }),
        act: async (page) => {
          await page.locator('#user-name').fill('Mert Kaya');
          await page.locator('#user-email').fill('mert@example.test');
          await page.locator('#temporary-password').fill('GuvenliParola2026!');
          await page.locator('main.people-form form button[type="submit"]').click();
        },
        waitSelector: 'main.people-form .form-error[role="alert"]',
      },
    ],
  }),
  ...FINAL_B_MAKE({
    roleRows: [['F44B-A', 'ADMIN']],
    route: '/users/' + USER_IDS.STAFF,
    readySelector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
    surfaceSelector: '.offboarding-drawer-root [role="dialog"]',
    isModal: true,
    open: async (page) => {
      await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
      await page.locator('.offboarding-drawer-root [role="dialog"] form.offboarding-form select[name="reasonCode"]').waitFor();
    },
    baseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
    states: [
      {
        name: 'open-ready',
        viewports: F44_OPEN_READY_VIEWPORTS,
        caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
        act: fillF44Decisions,
        waitSelector: '.offboarding-drawer-root [role="dialog"] button[type="submit"]:not([disabled])',
      },
      {
        name: 'open-confirm',
        caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
        surfaceSelector: '.workflow-dialog',
        act: async (page) => {
          await fillF44Decisions(page);
          await page.locator('.offboarding-drawer-root [role="dialog"]').getByRole('button', { name: 'Kararları onayla', exact: true }).click();
        },
        waitSelector: '.workflow-dialog',
      },
      {
        name: 'pending',
        caseHandler: combineHandlers(
          makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
          makeMutationHandler('POST', F44_EXECUTE_PATH, { hold: true }),
        ),
        act: submitF44,
        pendingSelector: '.offboarding-drawer-root [role="dialog"]:has-text("Erişim sonlandırılıyor")',
      },
      {
        name: 'server-error',
        caseFactory: makeF44RetryCaseFactory('SUCCESS'),
        f44ExpectedOutcome: 'SUCCESS',
        act: submitF44,
        waitSelector: '.offboarding-drawer-root [role="dialog"] button:has-text("Aynı işlemi yeniden doğrula")',
      },
      {
        name: 'server-error-uncertain',
        viewports: F44_UNCERTAIN_VIEWPORTS,
        caseFactory: makeF44RetryCaseFactory('UNCERTAIN'),
        f44ExpectedOutcome: 'UNCERTAIN',
        act: submitF44,
        waitSelector: '.offboarding-drawer-root [role="dialog"] button:has-text("Aynı işlemi yeniden doğrula")',
      },
    ],
  }),
  ...FINAL_B_MAKE({
    roleRows: [['F11B-A', 'ADMIN']],
    route: '/users/' + USER_IDS.MANAGER,
    readySelector: 'main.people-form button:has-text("Parolayı sıfırla")',
    surfaceSelector: 'main.people-form',
    skipAllWidthsStates: true,
  }),
  ...FINAL_B_MAKE({
    roleRows: [['F42B-A', 'ADMIN'], ['F42B-M', 'MANAGER']],
    route: '/jobs/' + R22_JOB_IDS.SALE,
    hostApiState: 'completed-delivery-attempt',
    readySelector: R22_DETAIL_READY,
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    openWidthsByRole: { MANAGER: MANAGER_F42_WIDTHS },
    text200WidthsByRole: { MANAGER: [{ width: 390, height: 844 }] },
    statesRoles: ['ADMIN'],
    open: async (page) => {
      await page.locator('button.sale-delivery-action').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form[data-sale-delivery-attempt-form="true"]').waitFor();
      await page.locator('[data-sale-delivery="true"] select:not([disabled])').first().waitFor();
    },
    states: [
      {
        name: 'validation-error',
        act: async (page) => {
          await page.locator('[data-sale-delivery="true"] input[data-delivery-quantity="true"]').first().fill('');
          await page.locator('[role="dialog"] button[type="submit"]').click();
        },
        waitSelector: '[data-sale-delivery="true"] .sale-delivery-summary[role="alert"]',
      },
      {
        name: 'pending',
        caseHandler: makeMutationHandler('POST', '/api/job-cards/' + R22_JOB_IDS.SALE + '/delivery-attempts', { hold: true }),
        act: async (page) => {
          await page.locator('[role="dialog"] button[type="submit"]').click();
        },
        pendingSelector: '[role="dialog"] button[type="submit"]:has-text("Oluşturuluyor…")',
      },
      {
        name: 'server-error',
        caseHandler: makeMutationHandler('POST', '/api/job-cards/' + R22_JOB_IDS.SALE + '/delivery-attempts', { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Teslimat geçici olarak oluşturulamadı.' } }),
        act: async (page) => {
          await page.locator('[role="dialog"] button[type="submit"]').click();
        },
        waitSelector: '[role="dialog"] button[type="submit"]:has-text("Tekrar dene")',
      },
    ],
  }),
];

const allCases = finalBCases;`,
    );

    replace('    const filePaths = [', `
    const extraFiles = [];
    const surfaceRowBase = row.split('-')[0];
    const isOpenCase = state === 'open' || state === 'open-text200';
    const isF44ReadyOrConfirm = surfaceRowBase === 'F44B'
      && (state.startsWith('open-ready') || state.startsWith('open-confirm'));
    const isF44Pending = surfaceRowBase === 'F44B'
      && (state === 'pending' || state === 'pending-text200');
    const isF44RetryState = surfaceRowBase === 'F44B'
      && (state.startsWith('server-error-uncertain') || state === 'server-error' || state === 'server-error-text200');
    const isConfirmState = state.startsWith('open-confirm');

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
      const topBar = document.querySelector('.mobile-top-bar');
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

    let actionFooter = null;
    if (surfaceRowBase === 'F08C' || surfaceRowBase === 'F08E') {
      actionFooter = page.locator('form.product-form .form-actions');
    } else if (surfaceRowBase === 'F10') {
      actionFooter = page.locator('main.people-form form .form-actions');
    } else if (surfaceRowBase === 'F44B') {
      if (isConfirmState) {
        actionFooter = page.locator('.workflow-dialog').last();
      } else if (isF44Pending || isF44RetryState) {
        actionFooter = page.locator('.offboarding-drawer-root [role="dialog"] [data-servora-result-state="true"]');
      } else if ((await page.locator('.offboarding-form .form-actions').count()) > 0) {
        actionFooter = page.locator('.offboarding-form .form-actions');
      } else {
        actionFooter = page.locator('.offboarding-drawer-root [role="dialog"] .offboarding-result-actions');
      }
    } else if (surfaceRowBase === 'F42B') {
      actionFooter = page.locator('form.sale-delivery-attempt-form .form-actions');
    } else if (surfaceRowBase === 'F11B') {
      actionFooter = page.locator('main.people-form');
    }

    const overflow = await page.evaluate(() => ({
      docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    }));

    const finalBMetrics = {
      caseId,
      row,
      surfaceRowBase,
      role,
      state,
      viewportWidth: viewport.width,
      viewportHeight: viewport.height,
      textScale: textScale || 100,
      actionMeasurementStatus: isF44Pending ? 'NOT_APPLICABLE' : 'MEASURED',
      actionMeasurementReason: isF44Pending
        ? 'StaffOffboardingWorkflow (web/src/people/StaffOffboardingWorkflow.tsx:542-546) intentionally renders no action buttons during submitting/reconciling lock until server verification resolves.'
        : '',
      docOverflow: overflow.docOverflow,
      surfaceOverflow: 0,
      computedFlexDirection: 'none',
      computedFlexWrap: 'none',
      domOrder: [],
      visualOrder: [],
      visualMatchesDom: !isF44Pending ? false : true,
      allTargets44Pass: !isF44Pending ? false : true,
      allHitTestsPass: !isF44Pending ? false : true,
      anyNavOverlap: false,
      anyTopBarOverlap: false,
      tabMatchesDom: true,
      buttons: [],
      forwardTab: [],
      reverseTab: [],
      f44RetryIdentity: {
        tested: false,
        expectedOutcome: '',
        observedOutcome: '',
        distinctRequestCount: 0,
        initialClientActionId: '',
        reconciliationClientActionId: '',
        retryClientActionId: '',
        clientActionIdMatchesAllThree: false,
        decisionsMatchAllThree: false,
        bodyHashMatchesAllThree: false,
        postRetryButton: '',
        postRetryTarget44Pass: false,
        initialExecute: {},
        autoReconciliation: {},
        userRetry: {},
        preserved: false,
      },
    };

    if (actionFooter && (await actionFooter.count()) > 0) {
      const styleInfo = await actionFooter.first().evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          flexDirection: cs.flexDirection || 'none',
          flexWrap: cs.flexWrap || 'none',
          surfaceOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
        };
      });
      finalBMetrics.computedFlexDirection = styleInfo.flexDirection;
      finalBMetrics.computedFlexWrap = styleInfo.flexWrap;
      finalBMetrics.surfaceOverflow = styleInfo.surfaceOverflow;

      if (isF44Pending) {
        const pendingBtnCount = await actionFooter.first().locator('button:visible').count();
        if (pendingBtnCount !== 0) {
          throw new Error('Expected 0 action buttons during F44B pending lock on ' + caseId + ', found ' + pendingBtnCount);
        }
        const pendingShot = row + '/' + prefix + '-actions.png';
        await actionFooter.first().screenshot({ path: resolve(outDir, pendingShot), animations: 'disabled' }).catch(() => {});
        if (existsSync(resolve(outDir, pendingShot))) extraFiles.push(pendingShot);
      } else {
        const snap = surfaceRowBase === 'F11B'
          ? await measureActionButtons(page.locator('main.people-form form'))
          : await measureActionButtons(actionFooter.first());

        finalBMetrics.buttons = snap.buttons;
        finalBMetrics.domOrder = snap.domOrder;
        finalBMetrics.visualOrder = snap.visualOrder;
        finalBMetrics.visualMatchesDom = snap.visualMatchesDom;
        finalBMetrics.allTargets44Pass = snap.allTargets44Pass;
        finalBMetrics.allHitTestsPass = snap.allHitTestsPass;
        finalBMetrics.anyNavOverlap = snap.anyNavOverlap;
        finalBMetrics.anyTopBarOverlap = snap.anyTopBarOverlap;

        const footerShot = row + '/' + prefix + '-actions.png';
        await actionFooter.first().screenshot({ path: resolve(outDir, footerShot), animations: 'disabled' }).catch(() => {});
        if (existsSync(resolve(outDir, footerShot))) extraFiles.push(footerShot);

        if (isOpenCase && surfaceRowBase === 'F11B') {
          const btns = page.locator('main.people-form form button:visible:not([disabled])');
          const enabledCount = await btns.count();
          for (let i = 0; i < enabledCount; i += 1) {
            await btns.nth(i).focus();
            await page.keyboard.press('Tab');
            await page.keyboard.press('Shift+Tab');
            finalBMetrics.forwardTab.push(await measureSingleButton(btns.nth(i)));
          }
          const focusShot = row + '/' + prefix + '-focus.png';
          await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
          extraFiles.push(focusShot);
          for (let i = enabledCount - 1; i >= 0; i -= 1) {
            await btns.nth(i).focus();
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            finalBMetrics.reverseTab.push(await measureSingleButton(btns.nth(i)));
          }
          finalBMetrics.tabMatchesDom = finalBMetrics.forwardTab.length === enabledCount
            && finalBMetrics.forwardTab.every((b, idx) => b.focused && b.label === finalBMetrics.buttons.filter((x) => !x.disabled)[idx]?.label)
            && finalBMetrics.forwardTab.every((b) => b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
        } else if (isOpenCase || isF44ReadyOrConfirm) {
          const btns = actionFooter.first().locator('button:visible:not([disabled])');
          const enabledCount = await btns.count();
          if (enabledCount >= 2) {
            await btns.nth(0).focus();
            await page.keyboard.press('Tab');
            await page.keyboard.press('Shift+Tab');
            finalBMetrics.forwardTab.push(await measureSingleButton(btns.nth(0)));
            for (let i = 1; i < enabledCount; i += 1) {
              await page.keyboard.press('Tab');
              finalBMetrics.forwardTab.push(await measureSingleButton(btns.nth(i)));
            }
            const focusShot = row + '/' + prefix + '-focus.png';
            await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
            extraFiles.push(focusShot);
            for (let i = enabledCount - 2; i >= 0; i -= 1) {
              await page.keyboard.press('Shift+Tab');
              finalBMetrics.reverseTab.push(await measureSingleButton(btns.nth(i)));
            }
            finalBMetrics.tabMatchesDom = finalBMetrics.forwardTab.length === enabledCount
              && finalBMetrics.reverseTab.length === enabledCount - 1
              && finalBMetrics.forwardTab.every((b, idx) => b.focused && b.label === finalBMetrics.buttons.filter((x) => !x.disabled)[idx]?.label)
              && finalBMetrics.forwardTab.every((b) => b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
          } else if (enabledCount === 1) {
            await btns.nth(0).focus();
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            finalBMetrics.forwardTab.push(await measureSingleButton(btns.nth(0)));
            const focusShot = row + '/' + prefix + '-focus.png';
            await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
            extraFiles.push(focusShot);
            finalBMetrics.tabMatchesDom = finalBMetrics.forwardTab.every((b) => b.focused && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
          } else {
            finalBMetrics.tabMatchesDom = false;
          }
        } else if (isF44RetryState) {
          const retryBtn = actionFooter.first().locator('button:visible:not([disabled])').first();
          await retryBtn.focus();
          await page.keyboard.press('Shift+Tab');
          await page.keyboard.press('Tab');
          finalBMetrics.forwardTab.push(await measureSingleButton(retryBtn));
          const focusShot = row + '/' + prefix + '-focus.png';
          await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
          extraFiles.push(focusShot);
          finalBMetrics.tabMatchesDom = finalBMetrics.forwardTab.length === 1
            && finalBMetrics.forwardTab.every((b) => b.focused && b.focusVisible && b.outline !== 'none' && !b.navOverlap && !b.topBarOverlap && b.hitTest.allPointsHitTarget);
        }

        if (isF44RetryState) {
          const log = caseDef.f44ExecuteLog || [];
          const expectedOutcome = caseDef.f44ExpectedOutcome || 'SUCCESS';
          if (log.length !== 2) {
            throw new Error('Expected 2 execute requests (initialExecute + autoReconciliation) before user retry on ' + caseId + ', got ' + log.length);
          }
          await actionFooter.first().locator('button:has-text("Aynı işlemi yeniden doğrula")').click();
          await page.locator('.workflow-dialog button:has-text("Erişimi sonlandır")').click();

          let observedOutcome = '';
          let postRetryBtnLocator = null;
          if (expectedOutcome === 'UNCERTAIN') {
            await page.locator('.offboarding-drawer-root [role="dialog"]:has-text("İşlem sunucuda hâlâ sürüyor")').waitFor();
            const successVisible = await page.locator('.offboarding-drawer-root [role="dialog"]:has-text("Personel devre dışı bırakıldı")').count();
            observedOutcome = successVisible === 0 ? 'RETRY_READY_UNCERTAIN' : 'UNEXPECTED_SUCCESS';
            postRetryBtnLocator = page.locator('.offboarding-drawer-root [role="dialog"] button:has-text("Aynı işlemi yeniden doğrula")');
          } else {
            await page.locator('.offboarding-drawer-root [role="dialog"]:has-text("Personel devre dışı bırakıldı")').waitFor();
            observedOutcome = 'SUCCESS';
            postRetryBtnLocator = page.locator('.offboarding-drawer-root [role="dialog"] button:has-text("Tamam")');
          }

          await postRetryBtnLocator.waitFor();
          const postBtnMetrics = await measureSingleButton(postRetryBtnLocator);
          const outcomeMatches = expectedOutcome === 'UNCERTAIN'
            ? observedOutcome === 'RETRY_READY_UNCERTAIN'
            : observedOutcome === 'SUCCESS';
          const req0 = log[0];
          const req1 = log[1];
          const req2 = log[2];
          const hasThree = log.length === 3 && Boolean(req0) && Boolean(req1) && Boolean(req2);
          const idMatches = hasThree
            && Boolean(req0.clientActionId)
            && req0.clientActionId === req1.clientActionId
            && req0.clientActionId === req2.clientActionId;
          const decisionsMatch = hasThree
            && JSON.stringify(req0.decisions) === JSON.stringify(req1.decisions)
            && JSON.stringify(req0.decisions) === JSON.stringify(req2.decisions);
          const bodyHashMatches = hasThree
            && req0.bodyHash === req1.bodyHash
            && req0.bodyHash === req2.bodyHash;

          finalBMetrics.f44RetryIdentity = {
            tested: true,
            expectedOutcome,
            observedOutcome,
            distinctRequestCount: log.length,
            initialClientActionId: req0?.clientActionId || '',
            reconciliationClientActionId: req1?.clientActionId || '',
            retryClientActionId: req2?.clientActionId || '',
            clientActionIdMatchesAllThree: idMatches,
            decisionsMatchAllThree: decisionsMatch,
            bodyHashMatchesAllThree: bodyHashMatches,
            postRetryButton: postBtnMetrics.label,
            postRetryTarget44Pass: postBtnMetrics.minTarget44Pass,
            initialExecute: req0 || {},
            autoReconciliation: req1 || {},
            userRetry: req2 || {},
            preserved: hasThree && idMatches && decisionsMatch && bodyHashMatches && outcomeMatches,
          };
        }
      }

      if (process.env.S3B_ASSERT_VISIBLE === '1') {
        if (finalBMetrics.docOverflow > 0 || finalBMetrics.surfaceOverflow > 0) {
          throw new Error('Horizontal overflow on ' + caseId + ': doc=' + finalBMetrics.docOverflow + ' surface=' + finalBMetrics.surfaceOverflow);
        }
        if (finalBMetrics.actionMeasurementStatus === 'MEASURED') {
          if (finalBMetrics.buttons.length === 0) {
            throw new Error('Empty buttons array on MEASURED case ' + caseId);
          }
          if (!finalBMetrics.visualMatchesDom || !finalBMetrics.allTargets44Pass || !finalBMetrics.allHitTestsPass) {
            throw new Error('Order/target/hit-test failed on ' + caseId + ': visualMatchesDom=' + finalBMetrics.visualMatchesDom + ' allTargets44Pass=' + finalBMetrics.allTargets44Pass + ' allHitTestsPass=' + finalBMetrics.allHitTestsPass);
          }
          if (finalBMetrics.anyNavOverlap || finalBMetrics.anyTopBarOverlap || !finalBMetrics.tabMatchesDom) {
            throw new Error('Nav/topBar overlap or tab mismatch on ' + caseId);
          }
          if (isF44ReadyOrConfirm && (finalBMetrics.forwardTab.length < 2 || finalBMetrics.reverseTab.length < 1)) {
            throw new Error('Missing Tab/Shift+Tab traversal on ' + caseId);
          }
          if (surfaceRowBase === 'F42B' && isOpenCase) {
            const expectedDir = viewport.width <= 720 ? 'column' : 'row';
            if (finalBMetrics.computedFlexDirection !== expectedDir) {
              throw new Error('F42B threshold mismatch on ' + caseId + ': expected ' + expectedDir + ', got ' + finalBMetrics.computedFlexDirection);
            }
          }
          if (isF44RetryState && (!finalBMetrics.f44RetryIdentity.tested || !finalBMetrics.f44RetryIdentity.preserved)) {
            throw new Error('F44 retry identity failed on ' + caseId + ': ' + JSON.stringify(finalBMetrics.f44RetryIdentity));
          }
        }
      }
    } else if (!isF44Pending && process.env.S3B_ASSERT_VISIBLE === '1') {
      throw new Error('Missing actionFooter on MEASURED case ' + caseId);
    }

    const finalBProbePath = row + '/' + prefix + '-finalb.json';
    writeFileSync(resolve(outDir, finalBProbePath), JSON.stringify(finalBMetrics, null, 2) + '\\n');
    extraFiles.push(finalBProbePath);

    const filePaths = [
      ...extraFiles,`);

    return { ...module, source };
  },
});
