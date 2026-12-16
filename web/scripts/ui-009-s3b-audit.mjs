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
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { AUDIT_ENTITY_IDS, buildUser, createApi, FIXED_CLOCK, ORG_ID, USER_IDS } from './ui-009-s3b-fixtures.mjs';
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

const R22_DETAIL_READY = '[data-job-detail="true"] [data-job-detail-section="lifecycle"]';
const WEEKLY_DETAIL_READY = '[data-weekly-report-detail="true"] [data-job-detail-section="lifecycle"]';
const CUSTOMER_UUID_3 = '70000000-0000-4000-8000-000000000003';
const DELIVERY_ITEM_1 = '60000000-0000-4000-8000-000000000511';

const INTERVENTION_RECOVERY_JOB_ID = '50000000-0000-4000-8000-000000000101';
const INTERVENTION_CHANGE_REQUEST_ID = '60000000-0000-4000-8000-000000000101';
const R22_RECOVERY_CHANGE_REQUEST_ID = '60000000-0000-4000-8000-000000000602';

function makeMutationHandler(method, pathname, response) {
  return (reqMethod, reqPath) => (reqMethod === method && reqPath === pathname ? response : undefined);
}

function combineHandlers(...handlers) {
  const active = handlers.filter(Boolean);
  if (active.length === 0) return null;
  return (method, pathname, searchParams, request) => {
    for (const fn of active) {
      const res = fn(method, pathname, searchParams, request);
      if (res !== undefined) return res;
    }
    return undefined;
  };
}

function surfaceStates({
  openLabel = 'open',
  hasValidation = true,
  validationReason = null,
  validationAct = null,
  validationReadySelector = null,
  pendingAct,
  pendingSelector,
  mutationMethod,
  mutationPath,
  serverErrorAct,
  serverErrorStatus = 503,
  serverErrorJson,
  serverErrorReadySelector,
  rejectedAct = null,
  rejectedStatus = null,
  rejectedJson = null,
  rejectedReadySelector = null,
  rejectedReason = null,
  dismissAct = null,
  dismissReason = null,
  dismissReadySelector = null,
  baseHandler = null,
  openHandlerFactory = null,
  mutationHandlerFactory = null,
  scrollToErrorOnServerError = false,
  extraStates = [],
}) {
  const prefix = openLabel === 'open' ? '' : `${openLabel.replace(/-open$/, '')}-`;
  const stateName = (name) => `${prefix}${name}`;
  const makeCaseHandler = (extraHandler) => {
    if (openHandlerFactory) {
      return () => combineHandlers(baseHandler, openHandlerFactory(), extraHandler);
    }
    return combineHandlers(baseHandler, extraHandler);
  };
  const attachHandler = (def, extraHandler) => {
    const built = makeCaseHandler(extraHandler);
    if (!built) return def;
    return typeof built === 'function' && openHandlerFactory
      ? { ...def, caseHandlerFactory: built }
      : { ...def, caseHandler: built };
  };
  const states = [
    attachHandler({
      state: stateName('open'),
      runKeyboard: true,
    }),
    hasValidation
      ? attachHandler({
          state: stateName('validation-error'),
          act: validationAct,
          waitSelector: validationReadySelector,
        })
      : {
          state: stateName('validation-error'),
          notApplicableReason: validationReason,
        },
    ...(mutationHandlerFactory
      ? [
          {
            state: stateName('pending'),
            act: pendingAct,
            pendingSelector,
            skipAriaBusy: true,
            caseHandlerFactory: () => combineHandlers(baseHandler, mutationHandlerFactory({ hold: true })),
          },
          {
            state: stateName('server-error'),
            act: serverErrorAct ?? pendingAct,
            waitSelector: serverErrorReadySelector,
            scrollToSelector: scrollToErrorOnServerError ? serverErrorReadySelector : null,
            caseHandlerFactory: () => combineHandlers(
              baseHandler,
              mutationHandlerFactory({ status: serverErrorStatus, json: serverErrorJson }),
            ),
          },
          rejectedStatus && rejectedJson
            ? {
                state: stateName('rejected'),
                act: rejectedAct ?? serverErrorAct ?? pendingAct,
                waitSelector: rejectedReadySelector ?? serverErrorReadySelector,
                scrollToSelector: scrollToErrorOnServerError ? (rejectedReadySelector ?? serverErrorReadySelector) : null,
                caseHandlerFactory: () => combineHandlers(
                  baseHandler,
                  mutationHandlerFactory({ status: rejectedStatus, json: rejectedJson }),
                ),
              }
            : {
                state: stateName('rejected'),
                notApplicableReason: rejectedReason,
              },
        ]
      : [
          attachHandler({
            state: stateName('pending'),
            act: pendingAct,
            pendingSelector,
            skipAriaBusy: true,
          }, makeMutationHandler(mutationMethod, mutationPath, { hold: true })),
          attachHandler({
            state: stateName('server-error'),
            act: serverErrorAct ?? pendingAct,
            waitSelector: serverErrorReadySelector,
            scrollToSelector: scrollToErrorOnServerError ? serverErrorReadySelector : null,
          }, makeMutationHandler(mutationMethod, mutationPath, {
            status: serverErrorStatus,
            json: serverErrorJson,
          })),
          rejectedStatus && rejectedJson
            ? attachHandler({
                state: stateName('rejected'),
                act: rejectedAct ?? serverErrorAct ?? pendingAct,
                waitSelector: rejectedReadySelector ?? serverErrorReadySelector,
                scrollToSelector: scrollToErrorOnServerError ? (rejectedReadySelector ?? serverErrorReadySelector) : null,
              }, makeMutationHandler(mutationMethod, mutationPath, {
                status: rejectedStatus,
                json: rejectedJson,
              }))
            : {
                state: stateName('rejected'),
                notApplicableReason: rejectedReason,
              },
        ]),
    dismissAct
      ? attachHandler({
          state: stateName('dismissed'),
          isDismissed: true,
          act: dismissAct,
          waitSelector: dismissReadySelector,
        })
      : {
          state: stateName('dismissed'),
          notApplicableReason: dismissReason,
        },
    ...extraStates,
  ];
  return states;
}

const F24_AVAILABLE_SLOTS_HANDLER = (method, pathname, _searchParams, request) => {
  if (method !== 'POST' || pathname !== '/api/job-cards/available-slots') return undefined;
  let body = null;
  try { body = request?.postDataJSON?.() ?? null; } catch { body = null; }
  if (body && typeof body.expectedJobVersion === 'number') {
    return { status: 200, json: { slots: [], jobVersion: body.expectedJobVersion } };
  }
  return { status: 200, json: { slots: [] } };
};

function makeF43PatchHandler(secondResponse) {
  let patchCount = 0;
  return (method, pathname) => {
    if (method !== 'PATCH' || pathname !== `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}`) {
      return undefined;
    }
    patchCount += 1;
    if (patchCount === 1) {
      return {
        status: 409,
        json: {
          code: 'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
          error: 'Planlanan başlangıç geçti; müşteri onayı veya bekleme açıklaması zorunludur.',
        },
      };
    }
    return secondResponse;
  };
}

async function selectSaleProduct(page) {
  await page.locator('.product-select input[type="search"]').fill('ProSeal');
  await page.locator('.product-select').getByRole('button', { name: 'Ürün ara' }).click();
  await page.locator('.product-select button[data-product-id]').first().waitFor();
  await page.locator('.product-select button[data-product-id]').first().click();
  await page.locator('.product-select-selected input[type="number"]').first().waitFor();
}

async function prepareStandaloneSaleForm(page, caseDef, { quantity = null } = {}) {
  await page.locator('.customer-search-select').click();
  const option = page.locator('.servora-ant-select-item-option').first();
  await option.waitFor();
  await option.click();
  await page.locator('select.sale-contact-select:not([disabled])').waitFor();
  if (caseDef.role !== 'STAFF') {
    await page.locator('#sale-assignee').selectOption(USER_IDS.STAFF);
  }
  await selectSaleProduct(page);
  if (quantity !== null) {
    await page.locator('.product-select-selected input[type="number"]').first().fill(quantity);
  }
  await page.locator('main.sale-create form.task-form button[type="submit"]').click();
}

const F44_PREVIEW_PATH = `/api/users/${USER_IDS.STAFF}/offboarding/preview`;
const F44_EXECUTE_PATH = `/api/users/${USER_IDS.STAFF}/offboarding/execute`;

const F44_ACTIVE_PLAN = {
  target: {
    id: USER_IDS.STAFF,
    organizationId: ORG_ID,
    role: 'STAFF',
    isActive: true,
    version: 1,
  },
  jobs: [
    { id: R22_JOB_IDS.PRODUCT_DELIVERY, status: 'IN_PROGRESS', version: 3, assignedTo: USER_IDS.STAFF },
  ],
  customers: [
    { id: AUDIT_ENTITY_IDS.CUSTOMER_1, assignedStaffUserId: USER_IDS.STAFF, version: 1 },
  ],
  calendar: [
    {
      id: AUDIT_ENTITY_IDS.CALENDAR_EVENT_1,
      assignedUserId: USER_IDS.STAFF,
      status: 'ACTIVE',
      version: 1,
      startsAt: '2026-11-06T09:00:00.000Z',
      endsAt: '2026-11-06T10:30:00.000Z',
    },
  ],
  followUps: [
    {
      jobCardId: R22_JOB_IDS.SALES_MEETING,
      proposedAssignee: USER_IDS.STAFF,
      proposedAt: '2026-11-07T10:00:00.000Z',
      version: 3,
    },
  ],
  reminders: [
    {
      id: AUDIT_ENTITY_IDS.REMINDER_1,
      recipientUserId: USER_IDS.STAFF,
      state: 'PENDING',
      remindAt: '2026-11-06T08:45:00.000Z',
      nextAttemptAt: '2026-11-06T08:45:00.000Z',
    },
  ],
  jobConversations: [
    { jobCardId: R22_JOB_IDS.PRODUCT_DELIVERY, conversationId: '92000000-0000-4000-8000-000000000001' },
  ],
  sessions: { activeCount: 2 },
  planHash: 'a'.repeat(64),
};

async function fillF44Decisions(page) {
  const drawer = page.locator('.offboarding-drawer-root [role="dialog"]');
  await drawer.locator('select[name="reasonCode"]').selectOption('ACCESS_ENDED');
  for (const selector of ['select[name^="job-"]', 'select[name^="calendar-"]', 'select[name^="follow-up-"]']) {
    const fields = drawer.locator(selector);
    const count = await fields.count();
    for (let i = 0; i < count; i += 1) {
      await fields.nth(i).selectOption(USER_IDS.OTHER_STAFF);
    }
  }
  const customers = drawer.locator('select[name^="customer-action-"]');
  const custCount = await customers.count();
  for (let i = 0; i < custCount; i += 1) {
    await customers.nth(i).selectOption('UNASSIGN');
  }
  const reminders = drawer.locator('select[name^="reminder-action-"]');
  const remCount = await reminders.count();
  for (let i = 0; i < remCount; i += 1) {
    await reminders.nth(i).selectOption('CANCEL');
  }
}

async function submitF44(page) {
  await fillF44Decisions(page);
  const drawer = page.locator('.offboarding-drawer-root [role="dialog"]');
  await drawer.getByRole('button', { name: 'Kararları onayla', exact: true }).click();
  const confirm = page.locator('.workflow-dialog');
  await confirm.waitFor();
  await confirm.getByRole('button', { name: 'Erişimi sonlandır', exact: true }).click();
}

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
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
    ],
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
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
    ],
  },
  {
    rowBase: 'R22.4',
    route: `/jobs/${R22_JOB_IDS.SALE}`,
    roleRows: [['R22.4-A', 'ADMIN'], ['R22.4-M', 'MANAGER']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
    ],
  },
  {
    rowBase: 'R22.4',
    route: `/jobs/${R22_JOB_IDS.SALE}`,
    roleRows: [['R22.4-S', 'STAFF']],
    readySelector: '[data-job-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
      {
        state: 'action-pending',
        apiState: 'revision-requested',
        skipAriaBusy: true,
        act: async (page) => {
          await page.locator('[data-job-decision-panel]').getByRole('button', { name: 'Düzeltmeye başla' }).click();
        },
        pendingSelector: '[data-job-decision-panel] button[disabled]:has-text("İşleniyor…")',
        caseHandler: makeMutationHandler('POST', `/api/job-cards/${R22_JOB_IDS.SALE}/resume`, { hold: true }),
      },
    ],
  },
  {
    rowBase: 'R22.5',
    route: `/jobs/${R22_JOB_IDS.WEEKLY_REPORT}`,
    roleRows: [['R22.5-A', 'ADMIN'], ['R22.5-S', 'STAFF']],
    readySelector: '[data-weekly-report-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
    ],
  },
  {
    rowBase: 'R22.5',
    route: `/jobs/${R22_JOB_IDS.WEEKLY_REPORT}`,
    roleRows: [['R22.5-M', 'MANAGER']],
    readySelector: '[data-weekly-report-detail="true"] [data-job-detail-section="lifecycle"]',
    high: true,
    states: [
      ...R22_BASE_STATES,
      { state: 'record-not-found', apiState: 'record-not-found', readySelector: '[data-servora-result-state="true"]' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"]' },
      {
        state: 'action-pending',
        apiState: 'waiting-approval',
        skipAriaBusy: true,
        act: async (page) => {
          await page.locator('[data-job-decision-panel]').getByRole('button', { name: 'Kontrolden geri çek' }).click();
        },
        pendingSelector: '[data-job-decision-panel] button[disabled]:has-text("İşleniyor…")',
        caseHandler: makeMutationHandler('POST', `/api/job-cards/${R22_JOB_IDS.WEEKLY_REPORT}/withdraw-from-approval`, { hold: true }),
      },
    ],
  },
  {
    kind: 'surface',
    rowBase: 'F24',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'accepted-unscheduled',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F24-A', 'ADMIN'], ['F24-M', 'MANAGER'], ['F24-S', 'STAFF']],
    triggerInfo: { role: 'button', name: 'Değiştir', exact: true },
    open: async (page) => {
      await page.getByRole('button', { name: 'Değiştir', exact: true }).click();
      await page.locator('section.job-schedule-edit:not(.job-schedule-edit--summary)').waitFor();
    },
    surfaceSelector: 'section.job-schedule-edit:not(.job-schedule-edit--summary)',
    isModal: false,
    states: surfaceStates({
      baseHandler: F24_AVAILABLE_SLOTS_HANDLER,
      validationAct: async (page) => {
        await page.locator('section.job-schedule-edit').getByRole('button', { name: 'Planlanan zamanı kaydet' }).click();
      },
      validationReadySelector: '#job-scheduled-at-error',
      pendingAct: async (page) => {
        await page.locator('section.job-schedule-edit .schedule-quick-chip').first().click();
        await page.waitForTimeout(350);
        await page.locator('section.job-schedule-edit').getByRole('button', { name: 'Planlanan zamanı kaydet' }).click();
      },
      pendingSelector: 'section.job-schedule-edit button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Planlanan zaman geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'section.job-schedule-edit p.field-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'CALENDAR_CONFLICT', error: 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.' },
      dismissAct: async (page) => {
        await page.locator('section.job-schedule-edit').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('[data-job-schedule-summary="true"]').waitFor();
      },
      dismissReadySelector: '[data-job-schedule-summary="true"]',
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F25',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'in-progress-empty-delivery',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F25-A', 'ADMIN'], ['F25-M', 'MANAGER'], ['F25-S', 'STAFF']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('form.delivery-actual-time-form').first().waitFor();
    },
    surfaceSelector: 'form.delivery-actual-time-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('form.delivery-actual-time-form').first().getByRole('button', { name: 'Gerçekleşen teslim zamanını kaydet' }).click();
      },
      validationReadySelector: 'form.delivery-actual-time-form .field-error',
      pendingAct: async (page) => {
        const form = page.locator('form.delivery-actual-time-form').first();
        await form.getByRole('button', { name: 'Şimdi' }).click();
        await form.getByRole('button', { name: 'Gerçekleşen teslim zamanını kaydet' }).click();
      },
      pendingSelector: 'form.delivery-actual-time-form button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}/delivery-items/${DELIVERY_ITEM_1}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Gerçekleşen teslim zamanı kaydedilemedi.' },
      serverErrorReadySelector: 'form.delivery-actual-time-form p.field-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_NOT_EDITABLE', error: 'JobCard bu durumda düzenlenemez.' },
      dismissReason: 'Inline delivery actual-time form (DeliveryItemActualTimeForm) is always mounted while EDIT_DELIVERY_ACTUAL_TIME is allowed; it has no trigger or dismiss control.',
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F26',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.SALES_MEETING}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F26-A', 'ADMIN'], ['F26-M', 'MANAGER'], ['F26-S', 'STAFF']],
    triggerInfo: { role: 'button', name: 'Görüşmeyi düzenle' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Görüşmeyi düzenle' }).click();
      await page.locator('section.meeting-details[aria-labelledby="meeting-edit-title-heading"] button[type="submit"]:not([disabled])').waitFor();
    },
    surfaceSelector: 'section.meeting-details[aria-labelledby="meeting-edit-title-heading"]',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#meeting-edit-title').fill('');
        await page.locator('section.meeting-details[aria-labelledby="meeting-edit-title-heading"]').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      validationReadySelector: '#meeting-edit-title-error',
      pendingAct: async (page) => {
        await page.locator('section.meeting-details[aria-labelledby="meeting-edit-title-heading"]').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      pendingSelector: 'section.meeting-details[aria-labelledby="meeting-edit-title-heading"] button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Görüşme bilgileri geçici olarak güncellenemedi.' },
      serverErrorReadySelector: '.detail-feedback.detail-feedback-error',
      rejectedStatus: 409,
      rejectedJson: { code: 'CONTACT_NOT_IN_CUSTOMER', error: 'İlgili kişi seçilen müşteriye bağlı değil.' },
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.locator('[data-cancel-meeting-edit]').click();
        await page.locator('section.meeting-details[aria-labelledby="meeting-edit-title-heading"]').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F27',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F27-A', 'ADMIN'], ['F27-M', 'MANAGER'], ['F27-S', 'STAFF']],
    triggerInfo: { role: 'button', name: 'Görevi düzenle' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Görevi düzenle' }).click();
      await page.locator('section.general-task-edit-form button[type="submit"]:not([disabled])').waitFor();
    },
    surfaceSelector: 'section.general-task-edit-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#general-task-edit-title').fill('');
        await page.locator('section.general-task-edit-form').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      validationReadySelector: 'section.general-task-edit-form .field-error',
      pendingAct: async (page) => {
        await page.locator('section.general-task-edit-form').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      pendingSelector: 'section.general-task-edit-form button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Görev bilgileri geçici olarak güncellenemedi.' },
      serverErrorReadySelector: 'section.general-task-edit-form .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_NOT_EDITABLE', error: 'JobCard bu durumda düzenlenemez.' },
      dismissAct: async (page) => {
        await page.locator('[data-cancel-general-task-edit]').click();
        await page.locator('section.general-task-edit-form').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F28',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'accepted',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F28-A', 'ADMIN'], ['F28-M', 'MANAGER']],
    triggerInfo: { role: 'button', name: 'Sorumlu personeli değiştir' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Sorumlu personeli değiştir' }).click();
      await page.locator('section.delivery-assignee-details button[type="submit"]:not([disabled])').waitFor();
    },
    surfaceSelector: 'section.delivery-assignee-details',
    isModal: false,
    states: surfaceStates({
      baseHandler: F24_AVAILABLE_SLOTS_HANDLER,
      validationAct: async (page) => {
        await page.locator('#delivery-edit-assignee').selectOption('');
        await page.locator('section.delivery-assignee-details').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      validationReadySelector: '#delivery-edit-assignee-error',
      pendingAct: async (page) => {
        await page.locator('section.delivery-assignee-details').getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
      },
      pendingSelector: 'section.delivery-assignee-details button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Sorumlu personel geçici olarak güncellenemedi.' },
      serverErrorReadySelector: '.detail-feedback.detail-feedback-error',
      rejectedStatus: 409,
      rejectedJson: { code: 'CALENDAR_CONFLICT', error: 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.' },
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.locator('[data-cancel-delivery-assignee-edit]').click();
        await page.locator('section.delivery-assignee-details').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F29',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F29-A', 'ADMIN'], ['F29-M', 'MANAGER'], ['F29-S', 'STAFF']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('section.job-notes form').waitFor();
    },
    surfaceSelector: 'section.job-notes',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('section.job-notes').getByRole('button', { name: 'Not ekle' }).click();
      },
      validationReadySelector: '#job-note-error',
      pendingAct: async (page) => {
        await page.locator('#job-note').fill('Klinik satın alma sorumlusu ile teslim saati teyit edildi.');
        await page.locator('section.job-notes').getByRole('button', { name: 'Not ekle' }).click();
      },
      pendingSelector: 'section.job-notes button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}/notes`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İş notu geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'section.job-notes [data-original-retry]',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_NOT_EDITABLE', error: 'Bu aşamada iş notu eklenemez.' },
      rejectedReadySelector: 'section.job-notes p.field-error[role="alert"]',
      dismissReason: 'Inline job notes add form (JobNotes) is always mounted while ADD_NOTE is allowed; it has no trigger or dismiss control.',
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F30',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'completed',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F30-A', 'ADMIN']],
    triggerInfo: { selector: '[data-job-invalidation-trigger]', role: 'button', name: 'Geçersiz olarak işaretle' },
    open: async (page) => {
      await page.locator('[data-job-invalidation-trigger]').click();
      await page.locator('form.job-invalidation-form').waitFor();
    },
    surfaceSelector: 'section[data-job-invalidation="true"]',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('[data-job-invalidation-continue]').click();
      },
      validationReadySelector: '#job-invalidation-form-error',
      pendingAct: async (page) => {
        await page.locator('#job-invalidation-reason').selectOption('DUPLICATE');
        await page.locator('[data-job-invalidation-continue]').click();
        await page.locator('[role="dialog"]').waitFor();
        await page.locator('[role="dialog"]').getByRole('button', { name: 'Geçersiz olarak işaretle' }).click();
      },
      pendingSelector: '[role="dialog"] button:has-text("Kayıt geçersiz kılınıyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}/invalidate`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İş kaydı geçici olarak geçersiz kılınamadı.' },
      serverErrorReadySelector: 'section[data-job-invalidation="true"] [data-job-invalidation-recovery="true"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_HAS_ACTIVE_FOLLOW_UPS', error: 'Aktif takip işleri bulunan JobCard geçersiz kılınamaz.' },
      rejectedReadySelector: 'section[data-job-invalidation="true"] .detail-feedback-error',
      dismissAct: async (page) => {
        await page.locator('form.job-invalidation-form').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('form.job-invalidation-form').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F31',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.WEEKLY_REPORT}`,
    hostApiState: 'weekly-removable',
    readySelector: WEEKLY_DETAIL_READY,
    roleRows: [
      ['F31-A', 'ADMIN'],
      ['F31-M', 'MANAGER', 'Server policy (server/src/modules/job-cards/service.ts:2542, policy.ts:22 assertCanInvalidate) restricts WeeklyReportRemovalAction (canRemove) to ADMIN only; MANAGER never sees this surface.'],
    ],
    triggerInfo: { selector: 'section[data-weekly-report-removal] button', role: 'button', name: 'Raporu kaldır' },
    open: async (page) => {
      await page.locator('section[data-weekly-report-removal]').getByRole('button', { name: 'Raporu kaldır' }).click();
      await page.locator('section[data-weekly-report-removal] textarea:not([disabled])').waitFor();
    },
    surfaceSelector: 'section[data-weekly-report-removal]',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('section[data-weekly-report-removal] textarea').fill('   ');
        await page.locator('section[data-weekly-report-removal]').getByRole('button', { name: 'Devam et' }).click();
      },
      validationReadySelector: 'section[data-weekly-report-removal] p.form-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('section[data-weekly-report-removal] textarea').fill('Hatalı dönem için oluşturuldu.');
        await page.locator('section[data-weekly-report-removal]').getByRole('button', { name: 'Devam et' }).click();
        await page.locator('[role="dialog"]').waitFor();
        await page.locator('[role="dialog"]').getByRole('button', { name: 'Raporu kaldır ve haftayı aç' }).click();
      },
      pendingSelector: '[role="dialog"] button:has-text("Rapor kaldırılıyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.WEEKLY_REPORT}/weekly-report/remove`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Haftalık rapor geçici olarak kaldırılamadı.' },
      serverErrorReadySelector: 'section[data-weekly-report-removal] button:has-text("Özgün işlemi tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_HAS_ACTIVE_FOLLOW_UPS', error: 'Aktif takip işleri bulunan rapor kaldırılamaz.' },
      rejectedReadySelector: 'section[data-weekly-report-removal] button:has-text("Güncel bilgileri yükle")',
      dismissAct: async (page) => {
        await page.locator('section[data-weekly-report-removal]').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('section[data-weekly-report-removal] form').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F32',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.WEEKLY_REPORT}`,
    hostApiState: 'in-progress-empty-weekly',
    readySelector: WEEKLY_DETAIL_READY,
    roleRows: [
      ['F32-A', 'ADMIN', 'WeeklyReportDetail (web/src/jobs/WeeklyReportDetail.tsx:427-428, 966) only mounts the draft/answer form when user.role === STAFF and staffUserId === user.id; ADMIN sees a read-only locked notice.'],
      ['F32-M', 'MANAGER', 'WeeklyReportDetail (web/src/jobs/WeeklyReportDetail.tsx:427-428, 966) only mounts the draft/answer form when user.role === STAFF and staffUserId === user.id; MANAGER sees a read-only locked notice.'],
      ['F32-S', 'STAFF'],
    ],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('section.weekly-report-editor form').waitFor();
    },
    surfaceSelector: 'section.weekly-report-editor',
    isModal: false,
    states: surfaceStates({
      hasValidation: false,
      validationReason: 'WeeklyReportDetail draft save (web/src/jobs/WeeklyReportDetail.tsx:472-505) has no client-side required validation; partial drafts are allowed on save (readiness is checked on SUBMIT_FOR_APPROVAL).',
      pendingAct: async (page) => {
        await page.locator('#weekly-summary').fill('Anadolu yakasında 12 klinik ziyareti tamamlandı.');
        await page.locator('section.weekly-report-editor').getByRole('button', { name: 'Taslağı kaydet' }).click();
      },
      pendingSelector: 'section.weekly-report-editor button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.WEEKLY_REPORT}/weekly-report`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Taslak geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'section.weekly-report-editor .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'WEEKLY_REPORT_DRAFT_LOCKED', error: 'Rapor taslağı bu aşamada düzenlenemez.' },
      dismissReason: 'Inline weekly report draft/answer form (WeeklyReportDetail) is always mounted for the STAFF owner while editable; it has no trigger or dismiss control.',
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F35',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.SALES_MEETING}`,
    hostApiState: 'waiting-approval-completeness',
    readySelector: R22_DETAIL_READY,
    roleRows: [
      ['F35-A', 'ADMIN', 'CustomerCompletenessAction (web/src/jobs/CustomerCompletenessAction.tsx:37-38) only mounts when user.role === STAFF on a WAITING_APPROVAL SALES_MEETING; ADMIN does not see this surface.'],
      ['F35-M', 'MANAGER', 'CustomerCompletenessAction (web/src/jobs/CustomerCompletenessAction.tsx:37-38) only mounts when user.role === STAFF on a WAITING_APPROVAL SALES_MEETING; MANAGER does not see this surface.'],
      ['F35-S', 'STAFF'],
    ],
    triggerInfo: { role: 'button', name: 'Müşteri bilgilerini tamamla' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Müşteri bilgilerini tamamla' }).click();
      await page.locator('[role="group"][aria-label="Yeni ilgili kişi ekle"]').waitFor();
    },
    surfaceSelector: 'section.job-completeness',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('section.job-completeness').getByRole('button', { name: 'İlgili kişiyi ekle' }).click();
      },
      validationReadySelector: 'section.job-completeness .form-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('#job-completeness-contact-name').fill('Dt. Selim Yılmaz');
        await page.locator('section.job-completeness').getByRole('button', { name: 'İlgili kişiyi ekle' }).click();
      },
      pendingSelector: 'section.job-completeness button:has-text("Ekleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/customers/${CUSTOMER_UUID_3}/enrichment/contacts`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İlgili kişi geçici olarak eklenemedi.' },
      serverErrorReadySelector: 'section.job-completeness .form-error[role="alert"]:has-text("geçici olarak eklenemedi")',
      rejectedStatus: 409,
      rejectedJson: { code: 'VERSION_CONFLICT', error: 'Kayıt başka bir kullanıcı tarafından güncellendi.' },
      rejectedReadySelector: 'section.job-completeness .form-error[role="alert"]:has-text("Müşteri başka bir kullanıcı tarafından güncellendi")',
      dismissAct: async (page) => {
        await page.locator('section.job-completeness').getByRole('button', { name: 'Kapat' }).click();
        await page.locator('[role="group"][aria-label="Yeni ilgili kişi ekle"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F37: Change-request create drawer (STAFF only; ADMIN/MANAGER do not see StaffChangeRequestAction)
  {
    kind: 'surface',
    rowBase: 'F37',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [
      ['F37-A', 'ADMIN', 'Server policy (server/src/modules/job-cards/policy.ts:200-206) and ChangeRequestSection (web/src/jobs/ChangeRequests.tsx:791-814) restrict REQUEST_CHANGE / StaffChangeRequestAction to the assigned STAFF; ADMIN sees ManagementChangeRequestPanel instead.'],
      ['F37-M', 'MANAGER', 'Server policy (server/src/modules/job-cards/policy.ts:200-206) and ChangeRequestSection (web/src/jobs/ChangeRequests.tsx:791-814) restrict REQUEST_CHANGE / StaffChangeRequestAction to the assigned STAFF; MANAGER sees ManagementChangeRequestPanel instead.'],
      ['F37-S', 'STAFF'],
    ],
    triggerInfo: { selector: '[data-change-request-action="true"]', role: 'button', name: 'Düzenleme / sonlandırma önerisi gönder' },
    open: async (page) => {
      await page.locator('[data-change-request-action="true"]').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form.change-request-form').waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '#change-request-form-error',
      pendingAct: async (page) => {
        await page.locator('#change-request-reason').selectOption('CUSTOMER_POSTPONED');
        await page.locator('#change-request-text').fill('Klinik hekimi teslimatı yarın sabaha ertelemeyi talep etti.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("Gönderiliyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}/change-requests`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Öneri geçici olarak gönderilemedi.' },
      serverErrorReadySelector: '[role="dialog"] p.field-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'CHANGE_REQUEST_ALREADY_OPEN', error: 'Bu iş için zaten açık bir öneri bulunuyor.' },
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F38: Change-request closure drawer (superseded on /jobs/:id by ManagerRecoveryDrawer F40)
  {
    kind: 'surface',
    rowBase: 'F38',
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'recovery-offer-proposal',
    readySelector: R22_DETAIL_READY,
    roleRows: [
      ['F38-A', 'ADMIN', 'ManagementChangeRequestPanel closure drawer (web/src/jobs/ChangeRequests.tsx:651) is unreachable in the routed App: JobDetail.tsx:4375-4382,4585 hides ChangeRequestSection whenever hasOpenChangeRequest is true (superseded by ManagerRecoverySection/ManagerRecoveryDrawer F40), and when false closureActions is empty (ChangeRequests.tsx:461-463).'],
      ['F38-M', 'MANAGER', 'ManagementChangeRequestPanel closure drawer (web/src/jobs/ChangeRequests.tsx:651) is unreachable in the routed App: JobDetail.tsx:4375-4382,4585 hides ChangeRequestSection whenever hasOpenChangeRequest is true (superseded by ManagerRecoverySection/ManagerRecoveryDrawer F40), and when false closureActions is empty (ChangeRequests.tsx:461-463).'],
    ],
    states: [],
  },
  // F39: AssignmentTransferAction (superseded on /jobs/:id by ManagerRecoveryDrawer F40; /jobs/interventions links to /jobs/:id)
  {
    kind: 'surface',
    rowBase: 'F39',
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'recovery-offer-proposal',
    readySelector: R22_DETAIL_READY,
    roleRows: [
      ['F39-A-r22', 'ADMIN', 'AssignmentTransferAction (web/src/jobs/AssignmentTransferForm.tsx:50) is unreachable on /jobs/:id: JobDetail.tsx:4393-4409,4585,4608 withholds ChangeRequestSection when RESOLVE_CHANGE_REQUEST is present and withholds AssignmentOfferSection when hasManagementRecoveryOffer is true, while AssignmentOffer.tsx:328,566 only renders renderTransferAction in that recovery branch (superseded by ManagerRecoveryDrawer REASSIGN_AND_RESCHEDULE F40).'],
      ['F39-M-r22', 'MANAGER', 'AssignmentTransferAction (web/src/jobs/AssignmentTransferForm.tsx:50) is unreachable on /jobs/:id: JobDetail.tsx:4393-4409,4585,4608 withholds ChangeRequestSection when RESOLVE_CHANGE_REQUEST is present and withholds AssignmentOfferSection when hasManagementRecoveryOffer is true, while AssignmentOffer.tsx:328,566 only renders renderTransferAction in that recovery branch (superseded by ManagerRecoveryDrawer REASSIGN_AND_RESCHEDULE F40).'],
      ['F39-A-r14', 'ADMIN', 'InterventionCenterPage (web/src/jobs/InterventionCenterPage.tsx:102-112) only renders navigation links to /jobs/:id and never mounts AssignmentTransferAction; on /jobs/:id AssignmentTransferAction is superseded by ManagerRecoveryDrawer (JobDetail.tsx:4585,4608).'],
      ['F39-M-r14', 'MANAGER', 'InterventionCenterPage (web/src/jobs/InterventionCenterPage.tsx:102-112) only renders navigation links to /jobs/:id and never mounts AssignmentTransferAction; on /jobs/:id AssignmentTransferAction is superseded by ManagerRecoveryDrawer (JobDetail.tsx:4585,4608).'],
    ],
    states: [],
  },
  // F40: ManagerRecoveryDrawer from /jobs/:id (R22)
  {
    kind: 'surface',
    rowBase: 'F40',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'recovery-offer-proposal',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F40-A-r22', 'ADMIN'], ['F40-M-r22', 'MANAGER']],
    triggerInfo: { selector: '[data-manager-recovery-trigger="true"]', role: 'button', name: 'Görevi çözüme ulaştır' },
    open: async (page) => {
      await page.locator('[data-manager-recovery-trigger="true"]').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] [data-manager-recovery-form="true"]').waitFor();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] input[name="manager-recovery-decision"]:not([disabled])').first().waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      baseHandler: F24_AVAILABLE_SLOTS_HANDLER,
      validationAct: async (page) => {
        await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REJECT_CHANGE_REQUEST"]').check();
        await page.locator('[role="dialog"] button[data-recovery-submit="true"]').click();
      },
      validationReadySelector: '[role="dialog"] [data-recovery-submit-error="true"]',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] button[data-recovery-submit="true"]').click();
      },
      pendingSelector: '[role="dialog"] button[data-recovery-submit="true"]:has-text("Kaydediliyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}/assignment-offers/accept-proposal`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Önerilen zaman geçici olarak onaylanamadı.' },
      serverErrorReadySelector: '[data-job-detail-committed-refresh="true"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'ASSIGNMENT_PROPOSAL_EXPIRED', error: 'Önerilen zaman geçti; işi yeniden planlayın.' },
      rejectedReadySelector: '[role="dialog"] [data-recovery-submit-error="true"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
      extraStates: [
        {
          state: 'open-decision-reschedule',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="RESCHEDULE"]').check();
            await page.locator('[role="dialog"] [data-recovery-fields="RESCHEDULE"]').waitFor();
            await page.locator('[role="dialog"] [data-recovery-preview="RESCHEDULE"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
        {
          state: 'open-decision-reassign-keep',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REASSIGN_KEEP_TIME"]').check();
            const select = page.locator('[role="dialog"] [data-recovery-fields="REASSIGN_KEEP_TIME"] select[name="assignedTo"]');
            await select.waitFor();
            await select.selectOption(USER_IDS.OTHER_STAFF);
            await page.locator('[role="dialog"] [data-recovery-preview="REASSIGN_KEEP_TIME"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
        {
          state: 'open-decision-reject',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REJECT_CHANGE_REQUEST"]').check();
            await page.locator('[role="dialog"] [data-recovery-fields="REJECT_CHANGE_REQUEST"]').waitFor();
            await page.locator('[role="dialog"] [data-recovery-preview="REJECT_CHANGE_REQUEST"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
      ],
    }),
  },
  // F40: ManagerRecoveryDrawer reached from /jobs/interventions (R14)
  {
    kind: 'surface',
    rowBase: 'F40',
    high: true,
    hostRoute: '/jobs/interventions',
    hostApiState: 'populated',
    readySelector: '[data-intervention-phase="active"][data-intervention-state="ready"] [data-intervention-card]',
    roleRows: [['F40-A-r14', 'ADMIN'], ['F40-M-r14', 'MANAGER']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('[data-intervention-card]').first().getByRole('link', { name: 'İşi incele' }).click();
      const trigger = page.locator('[data-manager-recovery-trigger="true"]');
      await trigger.waitFor();
      await trigger.evaluate((el) => el.setAttribute('data-s3b-trigger', 'true'));
      await trigger.click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] [data-manager-recovery-form="true"]').waitFor();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] input[name="manager-recovery-decision"]:not([disabled])').first().waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      baseHandler: F24_AVAILABLE_SLOTS_HANDLER,
      validationAct: async (page) => {
        await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REJECT_CHANGE_REQUEST"]').check();
        await page.locator('[role="dialog"] button[data-recovery-submit="true"]').click();
      },
      validationReadySelector: '[role="dialog"] [data-recovery-submit-error="true"]',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] button[data-recovery-submit="true"]').click();
      },
      pendingSelector: '[role="dialog"] button[data-recovery-submit="true"]:has-text("Kaydediliyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${INTERVENTION_RECOVERY_JOB_ID}/assignment-offers/accept-proposal`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Önerilen zaman geçici olarak onaylanamadı.' },
      serverErrorReadySelector: '[data-job-detail-committed-refresh="true"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'ASSIGNMENT_PROPOSAL_EXPIRED', error: 'Önerilen zaman geçti; işi yeniden planlayın.' },
      rejectedReadySelector: '[role="dialog"] [data-recovery-submit-error="true"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
      extraStates: [
        {
          state: 'open-decision-reschedule',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="RESCHEDULE"]').check();
            await page.locator('[role="dialog"] [data-recovery-fields="RESCHEDULE"]').waitFor();
            await page.locator('[role="dialog"] [data-recovery-preview="RESCHEDULE"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
        {
          state: 'open-decision-reassign-keep',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REASSIGN_KEEP_TIME"]').check();
            const select = page.locator('[role="dialog"] [data-recovery-fields="REASSIGN_KEEP_TIME"] select[name="assignedTo"]');
            await select.waitFor();
            await select.selectOption(USER_IDS.OTHER_STAFF);
            await page.locator('[role="dialog"] [data-recovery-preview="REASSIGN_KEEP_TIME"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
        {
          state: 'open-decision-reject',
          act: async (page) => {
            await page.locator('[role="dialog"] input[name="manager-recovery-decision"][value="REJECT_CHANGE_REQUEST"]').check();
            await page.locator('[role="dialog"] [data-recovery-fields="REJECT_CHANGE_REQUEST"]').waitFor();
            await page.locator('[role="dialog"] [data-recovery-preview="REJECT_CHANGE_REQUEST"]').waitFor();
          },
          caseHandler: F24_AVAILABLE_SLOTS_HANDLER,
        },
      ],
    }),
  },
  // F41: MeetingDetailsSection drawer
  {
    kind: 'surface',
    rowBase: 'F41',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.SALES_MEETING}`,
    hostApiState: 'in-progress-empty-meeting',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F41-A', 'ADMIN'], ['F41-M', 'MANAGER'], ['F41-S', 'STAFF']],
    triggerInfo: { selector: 'section.meeting-details button', role: 'button', name: 'Görüşmeyi kaydet' },
    open: async (page) => {
      await page.locator('section.meeting-details').getByRole('button', { name: 'Görüşmeyi kaydet' }).click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form#meeting-result-form').waitFor();
      await page.locator('#meeting-met-contact').waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#meeting-summary').fill('a'.repeat(4001));
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '#meeting-summary-error',
      pendingAct: async (page) => {
        await page.locator('#meeting-outcome').selectOption('POSITIVE');
        await page.locator('#meeting-summary').fill('Klinik hekimi dijital tarayıcı demosu için olumlu geri bildirim verdi.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}/meeting-details`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Görüşme sonucu geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: '[role="dialog"] [data-original-retry]',
      rejectedStatus: 409,
      rejectedJson: { code: 'CONTACT_INACTIVE', error: 'Pasif ilgili kişi iş kartında kullanılamaz.' },
      rejectedReadySelector: '[role="dialog"] .detail-feedback.detail-feedback-error[role="alert"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F42: SaleDeliveryAttemptDrawer (ADMIN/MANAGER on COMPLETED SALE; STAFF never receives availableAction)
  {
    kind: 'surface',
    rowBase: 'F42',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.SALE}`,
    hostApiState: 'completed-delivery-attempt',
    readySelector: R22_DETAIL_READY,
    roleRows: [
      ['F42-A', 'ADMIN'],
      ['F42-M', 'MANAGER'],
      ['F42-S', 'STAFF', 'Server policy (server/src/modules/job-cards/delivery-continuity.ts:243-245, service.ts:3758) always returns availableAction: NONE and 403 FORBIDDEN for STAFF; SaleDeliverySection never renders the delivery-attempt trigger or SaleDeliveryAttemptDrawer for STAFF.'],
    ],
    triggerInfo: { selector: 'button.sale-delivery-action', role: 'button', name: 'Teslimat oluştur' },
    open: async (page) => {
      await page.locator('button.sale-delivery-action').click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form[data-sale-delivery-attempt-form="true"]').waitFor();
      await page.locator('[data-sale-delivery="true"] select:not([disabled])').first().waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('[data-sale-delivery="true"] input[data-delivery-quantity="true"]').first().fill('');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '[data-sale-delivery="true"] .sale-delivery-summary[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("Oluşturuluyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.SALE}/delivery-attempts`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Teslimat geçici olarak oluşturulamadı.' },
      serverErrorReadySelector: '[role="dialog"] button[type="submit"]:has-text("Tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'SALE_DELIVERY_OPEN_OR_COMPLETED', error: 'Bu satışta açık veya tamamlanmış bir teslim denemesi var.' },
      rejectedReadySelector: '[role="dialog"] p.sale-delivery-attempt-message[role="alert"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F43: PastStartAcknowledgementDrawer (opened on PAST_START_ACKNOWLEDGEMENT_REQUIRED 409 from schedule save)
  {
    kind: 'surface',
    rowBase: 'F43',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
    hostApiState: 'accepted-unscheduled',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F43-A', 'ADMIN'], ['F43-M', 'MANAGER'], ['F43-S', 'STAFF']],
    triggerInfo: null,
    open: async (page) => {
      await page.getByRole('button', { name: 'Değiştir', exact: true }).click();
      await page.locator('section.job-schedule-edit:not(.job-schedule-edit--summary)').waitFor();
      await page.locator('section.job-schedule-edit .schedule-quick-chip').first().click();
      await page.waitForTimeout(350);
      const submitBtn = page.locator('section.job-schedule-edit button[type="submit"]');
      await submitBtn.evaluate((el) => el.setAttribute('data-s3b-trigger', 'true'));
      await submitBtn.click();
      await page.locator('[data-servora-form-drawer="true"] [role="dialog"] form[data-past-start-acknowledgement="true"]').waitFor();
    },
    surfaceSelector: '[data-servora-form-drawer="true"] [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      baseHandler: F24_AVAILABLE_SLOTS_HANDLER,
      openHandlerFactory: () => makeF43PatchHandler({ status: 409, json: { code: 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', error: 'Planlanan başlangıç geçti.' } }),
      mutationHandlerFactory: (secondResponse) => makeF43PatchHandler(secondResponse),
      validationAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '#past-start-ack-error',
      pendingAct: async (page) => {
        await page.locator('#past-start-ack-code').selectOption('CUSTOMER_WAITING');
        await page.locator('#past-start-ack-text').fill('Klinik hekimi ile telefonla teyit edildi, ekibimizi bekliyorlar.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PATCH',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.PRODUCT_DELIVERY}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Planlanan zaman geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: '[role="dialog"] p.field-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'ASSIGNMENT_WINDOW_TOO_SHORT', error: 'Planlanan zaman kabul için çok kısa; lütfen daha ileri bir zaman seçin.' },
      rejectedReadySelector: '[role="dialog"] p.field-error[role="alert"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F45: JobWorkflowDialog router — APPROVE (ADMIN, MANAGER on WAITING_APPROVAL)
  {
    kind: 'surface',
    rowBase: 'F45',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'waiting-approval',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F45-A', 'ADMIN'], ['F45-M', 'MANAGER']],
    triggerInfo: { role: 'button', name: 'Kontrolü tamamla ve işi kapat' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat' }).click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      openLabel: 'approve-open',
      hasValidation: false,
      validationReason: 'APPROVE dialog (web/src/jobs/JobWorkflowDialog.tsx:237) marks approval note optional (required={false}); submitting empty is valid.',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"]').getByRole('button', { name: 'İşi onayla' }).click();
      },
      pendingSelector: '[role="dialog"] button:has-text("İşleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}/approve`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Onay işlemi geçici olarak tamamlanamadı.' },
      serverErrorReadySelector: '[role="dialog"] button:has-text("Özgün isteği tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'INVALID_TRANSITION', error: 'JobCard bu geçiş için uygun durumda değil.' },
      rejectedReadySelector: '[data-job-detail-section="feedback"].detail-feedback',
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F45: REQUEST_REVISION (MANAGER on WAITING_APPROVAL)
  {
    kind: 'surface',
    rowBase: 'F45',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'waiting-approval',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F45-M', 'MANAGER']],
    triggerInfo: { role: 'button', name: 'Düzeltme için personele geri gönder' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Düzeltme için personele geri gönder' }).click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      openLabel: 'revision-open',
      validationAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '[role="dialog"] .field-error',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] textarea').fill('Kalibrasyon sertifikası numarasını ekleyin.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("İşleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}/request-revision`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Düzeltme talebi gönderilemedi.' },
      serverErrorReadySelector: '[role="dialog"] button:has-text("Özgün isteği tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'INVALID_TRANSITION', error: 'JobCard bu geçiş için uygun durumda değil.' },
      rejectedReadySelector: '[data-job-detail-section="feedback"].detail-feedback',
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F45: SUBMIT_FOR_APPROVAL (STAFF on IN_PROGRESS)
  {
    kind: 'surface',
    rowBase: 'F45',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F45-S', 'STAFF']],
    triggerInfo: { role: 'button', name: 'Kontrole gönder' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Kontrole gönder' }).click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      openLabel: 'submit-open',
      validationAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '[role="dialog"] .field-error',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] textarea').fill('Sterilizasyon cihazı kalibrasyonu tamamlandı.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("İşleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}/submit-for-approval`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Kontrole gönderim tamamlanamadı.' },
      serverErrorReadySelector: '[role="dialog"] button:has-text("Özgün isteği tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'INVALID_TRANSITION', error: 'JobCard bu geçiş için uygun durumda değil.' },
      rejectedReadySelector: '[data-job-detail-section="feedback"].detail-feedback',
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F45: CANCEL (ReasonDialog destructive path — MANAGER & STAFF on IN_PROGRESS)
  {
    kind: 'surface',
    rowBase: 'F45',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.GENERAL_TASK}`,
    hostApiState: 'in-progress',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F45-M', 'MANAGER'], ['F45-S', 'STAFF']],
    triggerInfo: { role: 'button', name: 'İşi iptal et' },
    open: async (page) => {
      await page.getByRole('button', { name: 'İşi iptal et' }).click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      openLabel: 'cancel-open',
      validationAct: async (page) => {
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      validationReadySelector: '[role="dialog"] .field-error',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] textarea').fill('Müşteri talebiyle iptal edildi.');
        await page.locator('[role="dialog"] button[type="submit"]').click();
      },
      pendingSelector: '[role="dialog"] button[type="submit"]:has-text("İşleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.GENERAL_TASK}/cancel`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İptal işlemi tamamlanamadı.' },
      serverErrorReadySelector: '[role="dialog"] button:has-text("Özgün isteği tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'INVALID_TRANSITION', error: 'JobCard bu geçiş için uygun durumda değil.' },
      rejectedReadySelector: '[data-job-detail-section="feedback"].detail-feedback',
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F45: WITHDRAW_AND_EDIT_JOB_FIELDS (ConfirmationAction path — MANAGER & STAFF on SALES_MEETING WAITING_APPROVAL)
  {
    kind: 'surface',
    rowBase: 'F45',
    high: true,
    hostRoute: `/jobs/${R22_JOB_IDS.SALES_MEETING}`,
    hostApiState: 'waiting-approval',
    readySelector: R22_DETAIL_READY,
    roleRows: [['F45-M', 'MANAGER'], ['F45-S', 'STAFF']],
    triggerInfo: { selector: '[data-job-decision-panel] .detail-action-record-edit button' },
    open: async (page) => {
      await page.locator('[data-job-decision-panel] .detail-action-record-edit button').click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      openLabel: 'withdraw-edit-open',
      hasValidation: false,
      validationReason: 'WITHDRAW_AND_EDIT_JOB_FIELDS renders ConfirmationAction (web/src/jobs/JobWorkflowDialog.tsx:111) with no input fields to validate.',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"] .product-dialog-actions button').nth(1).click();
      },
      pendingSelector: '[role="dialog"][aria-busy="true"]',
      mutationMethod: 'POST',
      mutationPath: `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}/withdraw-from-approval`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Düzenleme başlatılamadı.' },
      serverErrorReadySelector: '[role="dialog"] button:has-text("Özgün isteği tekrar dene")',
      rejectedStatus: 409,
      rejectedJson: { code: 'INVALID_TRANSITION', error: 'JobCard bu geçiş için uygun durumda değil.' },
      rejectedReadySelector: '.detail-feedback.detail-feedback-error',
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // R20: /jobs/:jobCardId/new-sale (VisitSaleCreateScreen, covers F02)
  {
    rowBase: 'R20',
    route: `/jobs/${R22_JOB_IDS.SALES_MEETING}/new-sale`,
    roleRows: [['R20-A', 'ADMIN'], ['R20-M', 'MANAGER'], ['R20-S', 'STAFF']],
    readySelector: 'main.sale-create form.task-form:not(:has(p[role="status"]))',
    high: true,
    states: [
      { state: 'initial', apiState: 'populated' },
      {
        state: 'validation-error',
        apiState: 'populated',
        act: async (page) => {
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .form-error[role="alert"]',
      },
      {
        state: 'submit-pending',
        apiState: 'populated',
        skipAriaBusy: true,
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        pendingSelector: 'main.sale-create form.task-form button[type="submit"]:has-text("Kaydediliyor…")',
        caseHandler: makeMutationHandler('POST', `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}/sales`, { hold: true }),
      },
      {
        state: 'server-error',
        apiState: 'populated',
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .detail-feedback',
        caseHandler: makeMutationHandler('POST', `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}/sales`, {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Satış kaydı geçici olarak oluşturulamadı.' },
        }),
      },
      {
        state: 'rejected',
        apiState: 'populated',
        act: async (page) => {
          await selectSaleProduct(page);
          await page.locator('main.sale-create form.task-form button[type="submit"]').click();
        },
        waitSelector: 'main.sale-create .form-error[role="alert"]',
        caseHandler: makeMutationHandler('POST', `/api/job-cards/${R22_JOB_IDS.SALES_MEETING}/sales`, {
          status: 409,
          json: { code: 'SALE_FROM_VISIT_ACTIVE_EXISTS', error: 'Bu ziyaret için aktif satış kaydı zaten var.' },
        }),
      },
      {
        state: 'not-eligible',
        apiState: 'not-eligible',
        readySelector: 'main.sale-create section h2:has-text("Bu ziyaretten satış oluşturulamıyor")',
      },
    ],
  },
  // R21: /jobs/new-sale (StandaloneSaleCreateScreen, covers F03)
  {
    rowBase: 'R21',
    route: '/jobs/new-sale',
    roleRows: [['R21-A', 'ADMIN'], ['R21-M', 'MANAGER'], ['R21-S', 'STAFF']],
    readySelector: 'main.sale-create form.task-form:not(:has(.field-status))',
    high: true,
    states: [
      { state: 'initial', apiState: 'populated' },
      {
        state: 'validation-error',
        apiState: 'populated',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef, { quantity: '0' }),
        waitSelector: 'main.sale-create .form-error[role="alert"]',
      },
      {
        state: 'submit-pending',
        apiState: 'populated',
        skipAriaBusy: true,
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        pendingSelector: 'main.sale-create form.task-form button[type="submit"]:has-text("Kaydediliyor…")',
        caseHandler: makeMutationHandler('POST', '/api/job-cards/sales', { hold: true }),
      },
      {
        state: 'server-error',
        apiState: 'populated',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        waitSelector: 'main.sale-create .detail-feedback',
        caseHandler: makeMutationHandler('POST', '/api/job-cards/sales', {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Satış kaydı geçici olarak oluşturulamadı.' },
        }),
      },
      {
        state: 'rejected',
        apiState: 'populated',
        act: (page, caseDef) => prepareStandaloneSaleForm(page, caseDef),
        waitSelector: 'main.sale-create .form-error[role="alert"]',
        caseHandler: makeMutationHandler('POST', '/api/job-cards/sales', {
          status: 409,
          json: { code: 'CUSTOMER_INACTIVE', error: 'Pasif müşteri için satış kaydı oluşturulamaz.' },
        }),
      },
    ],
  },
  // R25: /users/:userId (UserDetailScreen, ADMIN only; host route for F44)
  {
    rowBase: 'R25',
    route: `/users/${USER_IDS.STAFF}`,
    roleRows: [['R25-A', 'ADMIN']],
    readySelector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        readySelector: 'main.workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  {
    rowBase: 'R25-X',
    route: `/users/${USER_IDS.STAFF}`,
    roleRows: [['R25-X-M', 'MANAGER'], ['R25-X-S', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // F44: StaffOffboardingWorkflow on /users/:userId (R25, ADMIN only)
  {
    kind: 'surface',
    rowBase: 'F44',
    high: true,
    hostRoute: `/users/${USER_IDS.STAFF}`,
    hostApiState: 'populated',
    readySelector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
    roleRows: [['F44-A', 'ADMIN']],
    triggerInfo: {
      selector: 'main.people-form button:has-text("Personeli devre dışı bırak")',
      role: 'button',
      name: 'Personeli devre dışı bırak',
    },
    open: async (page) => {
      await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
      await page.locator('.offboarding-drawer-root [role="dialog"] form.offboarding-form select[name="reasonCode"]').waitFor();
    },
    surfaceSelector: '.offboarding-drawer-root [role="dialog"]',
    isModal: true,
    states: surfaceStates({
      baseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
      hasValidation: false,
      validationReason: 'StaffOffboardingWorkflow (web/src/people/StaffOffboardingWorkflow.tsx:469-472, 621; web/src/people/staff-offboarding-model.ts:28-43) disables "Kararları onayla" until reasonCode and all responsibility decisions are selected, and ConfirmationAction (:624-639) has no input fields.',
      pendingAct: submitF44,
      pendingSelector: '.offboarding-drawer-root [role="dialog"]:has-text("Erişim sonlandırılıyor")',
      mutationMethod: 'POST',
      mutationPath: F44_EXECUTE_PATH,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Personel erişimi geçici olarak sonlandırılamadı.' },
      serverErrorReadySelector: '.offboarding-drawer-root [role="dialog"] button:has-text("Aynı işlemi yeniden doğrula")',
      rejectedStatus: 409,
      rejectedJson: { code: 'USER_ALREADY_INACTIVE', error: 'Staff zaten pasiftir.' },
      rejectedReadySelector: '.offboarding-drawer-root [role="dialog"]:has-text("Personel zaten devre dışı")',
      dismissAct: async (page) => {
        await page.locator('.offboarding-drawer-root [role="dialog"] button:has-text("Vazgeç")').click();
        await page.locator('.offboarding-drawer-root [role="dialog"]').waitFor({ state: 'detached' });
      },
      extraStates: [
        {
          state: 'open-ready',
          caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
          act: fillF44Decisions,
          waitSelector: '.offboarding-drawer-root [role="dialog"] button[type="submit"]:not([disabled])',
        },
        {
          state: 'open-confirm',
          caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
          surfaceSelector: '.workflow-dialog',
          act: async (page) => {
            await fillF44Decisions(page);
            await page.locator('.offboarding-drawer-root [role="dialog"]').getByRole('button', { name: 'Kararları onayla', exact: true }).click();
          },
          waitSelector: '.workflow-dialog',
        },
        {
          state: 'open-no-active-work',
          caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, {
            status: 200,
            json: {
              ...F44_ACTIVE_PLAN,
              jobs: [],
              customers: [],
              calendar: [],
              followUps: [],
              reminders: [],
              jobConversations: [],
              sessions: { activeCount: 1 },
              planHash: 'b'.repeat(64),
            },
          }),
          open: async (page) => {
            await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
            await page.locator('.offboarding-drawer-root [role="dialog"] [data-servora-empty-state="true"]').waitFor();
          },
        },
        {
          state: 'open-weekly-report-blocked',
          caseHandler: makeMutationHandler('POST', F44_PREVIEW_PATH, {
            status: 409,
            json: {
              code: 'OFFBOARDING_WEEKLY_REPORT_REQUIRES_RESOLUTION',
              error: 'Bu personele bağlı 1 sonuçlandırılmamış haftalık rapor var. Raporların sahipliği devredilemez. Yetkili yönetici incelemesi veya gerekçeli iptal sonrasında sorumlulukları yeniden yükleyin.',
              details: {
                weeklyReports: {
                  total: 1,
                  limit: 50,
                  hasMore: false,
                  items: [
                    {
                      jobCardId: R22_JOB_IDS.WEEKLY_REPORT,
                      reportId: '60000000-0000-4000-8000-000000000531',
                      staffUserId: USER_IDS.STAFF,
                      assignedTo: USER_IDS.STAFF,
                      periodStart: '2026-11-02',
                      status: 'REVISION_REQUESTED',
                      jobVersion: 3,
                      reportVersion: 2,
                      reason: 'UNFINISHED',
                    },
                  ],
                },
              },
            },
          }),
          open: async (page) => {
            await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
            await page.locator('.offboarding-drawer-root [role="dialog"] section.offboarding-blockers').waitFor();
          },
        },
        {
          state: 'open-transfer-blocked',
          caseHandler: combineHandlers(
            makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
            makeMutationHandler('GET', '/api/staff', { status: 200, json: [] }),
          ),
          open: async (page) => {
            await page.locator('main.people-form button:has-text("Personeli devre dışı bırak")').click();
            await page.locator('.offboarding-drawer-root [role="dialog"] .offboarding-alert[role="alert"]').waitFor();
          },
        },
      ],
    }),
  },
  // R26: /staff (ADMIN & MANAGER directory; STAFF own-profile detail)
  {
    rowBase: 'R26',
    route: '/staff',
    roleRows: [['R26-A', 'ADMIN'], ['R26-M', 'MANAGER']],
    readySelector: 'ul.people-list .people-list-card',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      { state: 'empty', apiState: 'empty', readySelector: '[data-servora-empty-state="true"]' },
      { state: 'loading', apiState: 'loading', readySelector: 'main.workspace[aria-busy="true"] h1', skipAriaBusy: true },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"][data-result-status="error"]' },
      {
        state: 'filter-active',
        apiState: 'populated',
        notApplicableRoles: {
          MANAGER: 'The staff status filter is only provided for ADMIN (web/src/StaffProfiles.tsx:293); server policy (server/src/modules/people/service.ts:357) rejects non-active status filters for MANAGER with FORBIDDEN.',
        },
        act: async (page) => {
          await page.getByRole('group', { name: 'Personel durumu' }).getByRole('button', { name: 'Pasif' }).click();
        },
        waitSelector: 'ul.people-list .people-list-card:has-text("Pasif")',
      },
    ],
  },
  {
    rowBase: 'R26',
    route: '/staff',
    roleRows: [['R26-S', 'STAFF']],
    readySelector: 'main.own-staff-profile section.staff-operational-report',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      { state: 'error', apiState: 'error', readySelector: '[data-servora-result-state="true"][data-result-status="error"]' },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 289) loads the signed-in STAFF user via GET /api/staff/me (server/src/modules/people/service.ts:373-376) with no route :id parameter and renders a single generic ResultState error view on any failure (already covered by R26-S-error-*), not a record-not-found view.',
      },
      {
        state: 'action-pending',
        apiState: 'populated',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 290) renders the read-only OwnStaffProfileView (web/src/StaffProfiles.tsx:86-95) and embedded StaffOperationalReportScreen (web/src/reports/StaffOperationalReport.tsx:289-380) for STAFF with no form or mutating action.',
      },
    ],
  },
  // R27: /staff/:staffUserId (ADMIN & MANAGER StaffProfileEditView covering F12; STAFF own id OwnStaffProfileView)
  {
    rowBase: 'R27',
    route: `/staff/${USER_IDS.STAFF}`,
    roleRows: [['R27-A', 'ADMIN'], ['R27-M', 'MANAGER']],
    readySelector: 'main.people-form .staff-profile-notes-disclosure > summary',
    high: true,
    states: [
      { state: 'initial', apiState: 'populated' },
      {
        state: 'validation-error',
        apiState: 'populated',
        notApplicableReason: 'StaffProfileEditView (web/src/StaffProfiles.tsx:225-237) and PeopleService.updateStaffProfile (server/src/modules/people/service.ts:462-483, 509-512) treat all profile fields (title, phone, region, managerUserId) as optional nullable fields with no client-side validation error state.',
      },
      {
        state: 'submit-pending',
        apiState: 'populated',
        skipAriaBusy: true,
        act: async (page) => {
          await page.locator('.staff-profile-edit-disclosure > summary').click();
          await page.locator('main.people-form .staff-profile-edit-disclosure > form input[name="title"]').fill('Kıdemli Saha Satış Temsilcisi');
          await page.locator('main.people-form .staff-profile-edit-disclosure > form button[type="submit"]').click();
        },
        pendingSelector: 'main.people-form .staff-profile-edit-disclosure > form button[type="submit"]:has-text("Kaydediliyor…")',
        caseHandler: makeMutationHandler('PATCH', `/api/staff/${USER_IDS.STAFF}`, { hold: true }),
      },
      {
        state: 'server-error',
        apiState: 'populated',
        act: async (page) => {
          await page.locator('.staff-profile-edit-disclosure > summary').click();
          await page.locator('main.people-form .staff-profile-edit-disclosure > form input[name="title"]').fill('Kıdemli Saha Satış Temsilcisi');
          await page.locator('main.people-form .staff-profile-edit-disclosure > form button[type="submit"]').click();
        },
        waitSelector: 'main.people-form .form-error[role="alert"]',
        caseHandler: makeMutationHandler('PATCH', `/api/staff/${USER_IDS.STAFF}`, {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel profili geçici olarak güncellenemedi.' },
        }),
      },
      {
        state: 'rejected',
        apiState: 'populated',
        act: async (page) => {
          await page.locator('.staff-profile-edit-disclosure > summary').click();
          await page.locator('main.people-form .staff-profile-edit-disclosure > form input[name="title"]').fill('Kıdemli Saha Satış Temsilcisi');
          await page.locator('main.people-form .staff-profile-edit-disclosure > form button[type="submit"]').click();
        },
        waitSelector: 'main.people-form .form-error[role="alert"]',
        caseHandler: makeMutationHandler('PATCH', `/api/staff/${USER_IDS.STAFF}`, {
          status: 409,
          json: { code: 'STAFF_PROFILE_VERSION_CONFLICT', error: 'Personel profili başka bir işlem tarafından güncellendi.' },
        }),
      },
    ],
  },
  {
    rowBase: 'R27',
    route: `/staff/${USER_IDS.STAFF}`,
    roleRows: [['R27-S', 'STAFF']],
    readySelector: 'main.own-staff-profile section.staff-operational-report',
    high: true,
    states: [
      { state: 'initial', apiState: 'populated' },
      {
        state: 'validation-error',
        apiState: 'populated',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 290) renders the read-only OwnStaffProfileView (web/src/StaffProfiles.tsx:86-95) for STAFF at /staff/:staffUserId (own id); StaffProfileEditView is never mounted for STAFF.',
      },
      {
        state: 'submit-pending',
        apiState: 'populated',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 290) renders the read-only OwnStaffProfileView (web/src/StaffProfiles.tsx:86-95) for STAFF at /staff/:staffUserId (own id); StaffProfileEditView is never mounted for STAFF.',
      },
      {
        state: 'server-error',
        apiState: 'populated',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 290) renders the read-only OwnStaffProfileView (web/src/StaffProfiles.tsx:86-95) for STAFF at /staff/:staffUserId (own id); StaffProfileEditView is never mounted for STAFF.',
      },
      {
        state: 'rejected',
        apiState: 'populated',
        notApplicableReason: 'StaffProfilesScreen (web/src/StaffProfiles.tsx:281, 290) renders the read-only OwnStaffProfileView (web/src/StaffProfiles.tsx:86-95) for STAFF at /staff/:staffUserId (own id); StaffProfileEditView is never mounted for STAFF.',
      },
    ],
  },
  {
    rowBase: 'R27-X',
    route: `/staff/${USER_IDS.OTHER_STAFF}`,
    roleRows: [['R27-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R28: /staff/:staffUserId/reports (StaffOperationalReportScreen)
  {
    rowBase: 'R28',
    route: `/staff/${USER_IDS.STAFF}/reports`,
    roleRows: [['R28-A', 'ADMIN'], ['R28-M', 'MANAGER']],
    readySelector: 'main.staff-report-screen section.staff-operational-report',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      { state: 'empty-period', apiState: 'empty-period' },
      { state: 'loading', apiState: 'loading', readySelector: 'main.staff-report-screen [aria-busy="true"]', skipAriaBusy: true },
      { state: 'error', apiState: 'error', readySelector: 'main.staff-report-screen [data-servora-result-state="true"][data-result-status="error"]' },
    ],
  },
  {
    rowBase: 'R28-X',
    route: `/staff/${USER_IDS.STAFF}/reports`,
    roleRows: [['R28-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R29: /reports/interventions (InterventionOperationsReport)
  {
    rowBase: 'R29',
    route: '/reports/interventions',
    roleRows: [['R29-A', 'ADMIN'], ['R29-M', 'MANAGER']],
    readySelector: 'main.report-workspace .intervention-report-live',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports/interventions?fromDate=2026-10-01&toDate=2026-10-07',
        readySelector: 'main.report-workspace .intervention-report-note:has-text("Bu tarih aralığında vaka kaydı yok.")',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace .intervention-report-status:has-text("Rapor yükleniyor…")',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'view-metric',
        apiState: 'populated',
        path: '/reports/interventions?metric=REASONS',
        readySelector: '#rapor-ayrintilari .intervention-report-detail-list',
      },
    ],
  },
  {
    rowBase: 'R29-X',
    route: '/reports/interventions',
    roleRows: [['R29-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R30: /reports (ReportsDashboard)
  {
    rowBase: 'R30',
    route: '/reports',
    roleRows: [['R30-A', 'ADMIN'], ['R30-M', 'MANAGER']],
    readySelector: 'main.report-workspace section.report-lateness:not(.report-lateness-loading)',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports?from=2026-10-01&to=2026-10-07',
        readySelector: 'main.report-workspace section.report-lateness:not(.report-lateness-loading) .report-empty-copy',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'range-invalid',
        apiState: 'populated',
        path: '/reports?from=2026-11-05&to=2026-11-05',
        act: async (page) => {
          await page.locator('.dashboard-period > summary').click();
          const fromInput = page.locator('input#report-range-from');
          if ((await fromInput.count()) > 0) {
            await fromInput.fill('2026-11-10');
          } else {
            await page.locator('button#report-range-from').click();
            await page.locator('[data-servora-wheel-sheet="true"]').waitFor();
            await page.keyboard.press('ArrowUp');
            await page.locator('[data-servora-wheel-sheet="true"]').getByRole('button', { name: 'Tamam' }).click();
            await page.locator('[data-servora-wheel-sheet="true"]').waitFor({ state: 'detached' });
          }
          await page.locator('form.report-filters button[type="submit"]').click();
        },
        waitSelector: '#report-filter-error',
      },
    ],
  },
  {
    rowBase: 'R30-X',
    route: '/reports',
    roleRows: [['R30-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R31: /reports/staff (StaffPerformanceReport)
  {
    rowBase: 'R31',
    route: '/reports/staff',
    roleRows: [['R31-A', 'ADMIN'], ['R31-M', 'MANAGER']],
    readySelector: 'main.report-workspace .staff-performance-comparison',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports/staff?from=2026-10-01&to=2026-10-07',
        readySelector: 'main.report-workspace [data-servora-empty-state="true"]',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  {
    rowBase: 'R31-X',
    route: '/reports/staff',
    roleRows: [['R31-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R32: /reports/deliveries (DeliveryReport)
  {
    rowBase: 'R32',
    route: '/reports/deliveries',
    roleRows: [['R32-A', 'ADMIN'], ['R32-M', 'MANAGER']],
    readySelector: 'main.report-workspace [data-servora-operational-table="true"]',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports/deliveries?from=2026-10-01&to=2026-10-07',
        readySelector: 'main.report-workspace [data-servora-empty-state="true"]',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'view-product',
        apiState: 'populated',
        path: '/reports/deliveries?groupBy=product',
        readySelector: 'main.report-workspace [data-servora-operational-table="true"]:has-text("SKU")',
      },
    ],
  },
  {
    rowBase: 'R32-X',
    route: '/reports/deliveries',
    roleRows: [['R32-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R33: /reports/customers (CustomerReport)
  {
    rowBase: 'R33',
    route: '/reports/customers',
    roleRows: [['R33-A', 'ADMIN'], ['R33-M', 'MANAGER']],
    readySelector: 'main.report-workspace ul.report-customer-list .report-customer-card',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports/customers?from=2026-10-01&to=2026-10-07',
        readySelector: 'main.report-workspace .report-customer-period .report-customer-zero',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  {
    rowBase: 'R33-X',
    route: '/reports/customers',
    roleRows: [['R33-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R34: /reports/approvals (ApprovalReport)
  {
    rowBase: 'R34',
    route: '/reports/approvals',
    roleRows: [['R34-A', 'ADMIN'], ['R34-M', 'MANAGER']],
    readySelector: 'main.report-workspace [data-servora-operational-table="true"]',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty',
        apiState: 'empty',
        readySelector: 'main.report-workspace [data-servora-empty-state="true"]',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'decision-pending',
        apiState: 'populated',
        notApplicableReason: 'ApprovalReport (web/src/reports/ApprovalReport.tsx:44-51,89-95) is a read-only queue whose rows only link to /jobs/:jobCardId; approval and revision decisions are executed on JobDetail (R22 / F45).',
      },
    ],
  },
  {
    rowBase: 'R34-X',
    route: '/reports/approvals',
    roleRows: [['R34-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R35: /reports/sales-follow-up (SalesFollowUpReport)
  {
    rowBase: 'R35',
    route: '/reports/sales-follow-up',
    roleRows: [['R35-A', 'ADMIN'], ['R35-M', 'MANAGER']],
    readySelector: 'main.report-workspace [data-pager="sales-meeting"]',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty-period',
        apiState: 'empty-period',
        path: '/reports/sales-follow-up?from=2026-10-01&to=2026-10-07',
        readySelector: 'main.report-workspace p:has-text("Seçilen dönemde satış görüşmesi işi oluşturulmamış.")',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.report-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.report-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  {
    rowBase: 'R35-X',
    route: '/reports/sales-follow-up',
    roleRows: [['R35-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R39: /customers/duplicate-review-pairs/:aId/:bId (DuplicateComparisonScreen)
  {
    rowBase: 'R39',
    route: `/customers/duplicate-review-pairs/${AUDIT_ENTITY_IDS.CUSTOMER_1}/${AUDIT_ENTITY_IDS.CUSTOMER_2}`,
    roleRows: [['R39-A', 'ADMIN'], ['R39-M', 'MANAGER']],
    readySelector: 'main.duplicate-workspace section.duplicate-history ol.duplicate-history-list',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated' },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        readySelector: 'main.duplicate-workspace [data-servora-result-state="true"][data-result-status="404"]',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.duplicate-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'capability-off',
        apiState: 'populated',
        capabilities: { duplicateCustomerComparison: false },
        readySelector: 'main.workspace h1',
      },
    ],
  },
  {
    rowBase: 'R39-X',
    route: `/customers/duplicate-review-pairs/${AUDIT_ENTITY_IDS.CUSTOMER_1}/${AUDIT_ENTITY_IDS.CUSTOMER_2}`,
    roleRows: [['R39-X', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R41: /customers/:customerId (CustomerDetailScreen)
  {
    rowBase: 'R41',
    route: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
    roleRows: [['R41-A', 'ADMIN'], ['R41-M', 'MANAGER'], ['R41-S', 'STAFF']],
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  // R42: /customers/:customerId/contacts/:contactId (ContactDetailScreen, covers F13)
  {
    rowBase: 'R42',
    route: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/contacts/${AUDIT_ENTITY_IDS.CONTACT_2}`,
    roleRows: [['R42-A', 'ADMIN'], ['R42-M', 'MANAGER']],
    readySelector: 'main.customer-detail section[aria-labelledby="contact-fields-title"]',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
    ],
  },
  {
    rowBase: 'R42',
    route: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/contacts/${AUDIT_ENTITY_IDS.CONTACT_2}`,
    roleRows: [['R42-S', 'STAFF']],
    readySelector: 'main.customer-detail section[aria-labelledby="contact-fields-title"]',
    high: true,
    states: [
      { state: 'populated', apiState: 'populated' },
      {
        state: 'record-not-found',
        apiState: 'record-not-found',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.customer-detail [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'action-pending',
        apiState: 'populated',
        notApplicableReason: 'ContactRoute (web/src/AppRouter.tsx:316) passes canManage={false} for STAFF, and ContactDetailView (web/src/ContactManagement.tsx:107, 116-125, 139, 153) renders a read-only <dl className="record-facts"> without edit, primary-contact, or delete mutations.',
      },
    ],
  },
  // F13: ContactDetailView edit form on /customers/:customerId/contacts/:contactId (R42, ADMIN & MANAGER)
  {
    kind: 'surface',
    rowBase: 'F13',
    high: true,
    hostRoute: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/contacts/${AUDIT_ENTITY_IDS.CONTACT_2}`,
    hostApiState: 'populated',
    readySelector: 'main.customer-detail section[aria-labelledby="contact-fields-title"]',
    roleRows: [
      ['F13-A', 'ADMIN'],
      ['F13-M', 'MANAGER'],
      ['F13-S', 'STAFF', 'ContactRoute (web/src/AppRouter.tsx:316) passes canManage={user.role !== "STAFF"} to ContactDetailScreen, and ContactDetailView (web/src/ContactManagement.tsx:116-123) renders a read-only <dl className="record-facts"> instead of the edit form for STAFF.'],
    ],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('main.customer-detail form.record-form input#contact-name').waitFor();
    },
    surfaceSelector: 'main.customer-detail form.record-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#contact-name').fill('');
        await page.locator('main.customer-detail form.record-form button[type="submit"]').click();
      },
      validationReadySelector: '#contact-name:invalid',
      pendingAct: async (page) => {
        await page.locator('#contact-title').fill('Başhekim Yardımcısı');
        await page.locator('main.customer-detail form.record-form button[type="submit"]').click();
      },
      pendingSelector: 'main.customer-detail form.record-form button[type="submit"][disabled]',
      mutationMethod: 'PATCH',
      mutationPath: `/api/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/contacts/${AUDIT_ENTITY_IDS.CONTACT_2}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İlgili kişi geçici olarak güncellenemedi.' },
      serverErrorReadySelector: 'main.customer-detail > .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'VERSION_CONFLICT', error: 'Kayıt başka bir kullanıcı tarafından güncellendi.' },
      rejectedReadySelector: 'main.customer-detail .conflict-actions',
      scrollToErrorOnServerError: true,
      dismissReason: 'Page-mounted contact edit form (ContactDetailView, web/src/ContactManagement.tsx:116-121) is always mounted on R42 for ADMIN/MANAGER; "Vazgeç" navigates away to /customers/:customerId (ContactManagement.tsx:120, 246) rather than dismissing an overlay.',
    }),
  },
  // F20: CustomerEnrichmentForm on /customers/:customerId (R41, STAFF only)
  {
    kind: 'surface',
    rowBase: 'F20',
    high: true,
    hostRoute: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
    hostApiState: 'populated',
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    roleRows: [
      ['F20-A', 'ADMIN', 'CustomerEnrichmentForm (web/src/CustomerDetail.tsx:227) and CrmService.enrichCustomer (server/src/modules/crm/service.ts:304, enrichment-policy.ts:10) are restricted to STAFF only; ADMIN uses CustomerEditForm (F21) instead.'],
      ['F20-M', 'MANAGER', 'CustomerEnrichmentForm (web/src/CustomerDetail.tsx:227) and CrmService.enrichCustomer (server/src/modules/crm/service.ts:304, enrichment-policy.ts:10) are restricted to STAFF only; MANAGER uses CustomerEditForm (F21) instead.'],
      ['F20-S', 'STAFF'],
    ],
    triggerInfo: { role: 'button', name: 'Bilgileri tamamla' },
    open: async (page) => {
      await page.getByRole('button', { name: 'Bilgileri tamamla' }).click();
      await page.locator('form.record-form[aria-labelledby="customer-enrichment-title"]').waitFor();
    },
    surfaceSelector: 'form.record-form[aria-labelledby="customer-enrichment-title"]',
    isModal: false,
    states: surfaceStates({
      hasValidation: false,
      validationReason: 'CustomerEnrichmentForm (web/src/CustomerEnrichmentForm.tsx:11-25) and saveEnrichment (web/src/CustomerDetail.tsx:409-432) have no required attributes or client-side validation error banner; partial contact fields are valid.',
      pendingAct: async (page) => {
        await page.locator('#enrichment-city').fill('Ankara');
        await page.locator('form.record-form[aria-labelledby="customer-enrichment-title"] button[type="submit"]').click();
      },
      pendingSelector: 'form.record-form[aria-labelledby="customer-enrichment-title"] button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/enrichment`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İletişim bilgileri geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'main.customer-detail > .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'VERSION_CONFLICT', error: 'Kayıt başka bir kullanıcı tarafından güncellendi.' },
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.locator('form.record-form[aria-labelledby="customer-enrichment-title"]').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('form.record-form[aria-labelledby="customer-enrichment-title"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F21: CustomerEditForm on /customers/:customerId (R41, ADMIN & MANAGER only)
  {
    kind: 'surface',
    rowBase: 'F21',
    high: true,
    hostRoute: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
    hostApiState: 'populated',
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    roleRows: [
      ['F21-A', 'ADMIN'],
      ['F21-M', 'MANAGER'],
      ['F21-S', 'STAFF', 'CustomerDetailView (web/src/CustomerDetail.tsx:206, 218) sets canManage = user.role !== STAFF; STAFF never sees the Genel bilgileri düzenle disclosure or CustomerEditForm (uses CustomerEnrichmentForm F20 instead).'],
    ],
    triggerInfo: { selector: 'details.customer-edit-disclosure summary' },
    open: async (page) => {
      await page.locator('details.customer-edit-disclosure summary').click();
      await page.locator('details.customer-edit-disclosure form.record-form').waitFor();
    },
    surfaceSelector: 'details.customer-edit-disclosure form.record-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#detail-customer-name').fill('');
        await page.locator('details.customer-edit-disclosure form.record-form button[type="submit"]').click();
      },
      validationReadySelector: '#detail-customer-name:invalid',
      pendingAct: async (page) => {
        await page.locator('#detail-customer-city').fill('İzmir');
        await page.locator('details.customer-edit-disclosure form.record-form button[type="submit"]').click();
      },
      pendingSelector: 'details.customer-edit-disclosure form.record-form button[type="submit"][disabled]',
      mutationMethod: 'PATCH',
      mutationPath: `/api/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Müşteri bilgileri geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'main.customer-detail > .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'CUSTOMER_TAX_NUMBER_EXISTS', error: 'Bu vergi numarası başka bir müşteride kullanılıyor.' },
      scrollToErrorOnServerError: true,
      dismissAct: async (page) => {
        await page.locator('details.customer-edit-disclosure form.record-form').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('details.customer-edit-disclosure form.record-form').waitFor({ state: 'detached' });
      },
    }),
  },
  // F22: ContactCreateForm on /customers/:customerId (R41, ADMIN & MANAGER via POST /contacts; STAFF via POST /enrichment/contacts)
  {
    kind: 'surface',
    rowBase: 'F22',
    high: true,
    hostRoute: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
    hostApiState: 'populated',
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    roleRows: [['F22-A', 'ADMIN'], ['F22-M', 'MANAGER']],
    triggerInfo: { selector: 'section.contact-section button:has-text("İlgili kişi ekle")' },
    open: async (page) => {
      await page.locator('section.contact-section').getByRole('button', { name: 'İlgili kişi ekle' }).click();
      await page.locator('section.inline-record-form #new-contact-name').waitFor();
    },
    surfaceSelector: 'section.inline-record-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#new-contact-name').fill('');
        await page.locator('section.inline-record-form button[type="submit"]').click();
      },
      validationReadySelector: '#new-contact-name:invalid',
      pendingAct: async (page) => {
        await page.locator('#new-contact-name').fill('Dt. Deniz Arslan');
        await page.locator('section.inline-record-form button[type="submit"]').click();
      },
      pendingSelector: 'section.inline-record-form button[type="submit"]:has-text("Ekleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/contacts`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İlgili kişi geçici olarak eklenemedi.' },
      serverErrorReadySelector: 'section.inline-record-form .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'CUSTOMER_INACTIVE', error: 'Pasif müşteriye ilgili kişi eklenemez.' },
      dismissAct: async (page) => {
        await page.locator('section.inline-record-form').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('section.inline-record-form').waitFor({ state: 'detached' });
      },
    }),
  },
  {
    kind: 'surface',
    rowBase: 'F22',
    high: true,
    hostRoute: `/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}`,
    hostApiState: 'populated',
    readySelector: 'main.customer-detail section.customer-history ul.job-history-list',
    roleRows: [['F22-S', 'STAFF']],
    triggerInfo: { selector: 'section.contact-section button:has-text("İlgili kişi ekle")' },
    open: async (page) => {
      await page.locator('section.contact-section').getByRole('button', { name: 'İlgili kişi ekle' }).click();
      await page.locator('section.inline-record-form #new-contact-name').waitFor();
    },
    surfaceSelector: 'section.inline-record-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#new-contact-name').fill('');
        await page.locator('section.inline-record-form button[type="submit"]').click();
      },
      validationReadySelector: '#new-contact-name:invalid',
      pendingAct: async (page) => {
        await page.locator('#new-contact-name').fill('Dt. Deniz Arslan');
        await page.locator('section.inline-record-form button[type="submit"]').click();
      },
      pendingSelector: 'section.inline-record-form button[type="submit"]:has-text("Ekleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/customers/${AUDIT_ENTITY_IDS.CUSTOMER_1}/enrichment/contacts`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'İlgili kişi geçici olarak eklenemedi.' },
      serverErrorReadySelector: 'section.inline-record-form .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'VERSION_CONFLICT', error: 'Kayıt başka bir kullanıcı tarafından güncellendi.' },
      dismissAct: async (page) => {
        await page.locator('section.inline-record-form').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('section.inline-record-form').waitFor({ state: 'detached' });
      },
    }),
  },
  // F33: DuplicateReviewPanel + ConfirmationAction dialog on R39 (ADMIN & MANAGER)
  {
    kind: 'surface',
    rowBase: 'F33',
    high: true,
    hostRoute: `/customers/duplicate-review-pairs/${AUDIT_ENTITY_IDS.CUSTOMER_1}/${AUDIT_ENTITY_IDS.CUSTOMER_2}`,
    hostApiState: 'populated',
    readySelector: 'main.duplicate-workspace section.duplicate-history ol.duplicate-history-list',
    roleRows: [['F33-A', 'ADMIN'], ['F33-M', 'MANAGER']],
    triggerInfo: { selector: '.duplicate-decision button.primary-button' },
    open: async (page) => {
      await page.locator('input[name="duplicate-decision"][value="CONFIRMED_DUPLICATE"]').check();
      await page.locator('.duplicate-decision select').selectOption('SAME_OPERATIONAL_CUSTOMER_VERIFIED');
      await page.locator('.duplicate-decision button.primary-button:not([disabled])').click();
      await page.locator('[role="dialog"]').waitFor();
    },
    surfaceSelector: '[role="dialog"]',
    isModal: true,
    states: surfaceStates({
      hasValidation: false,
      validationReason: 'DuplicateReviewPanel (web/src/DuplicateReviewPanel.tsx:230) disables the decision button until both decision radio and reason select are chosen, and ConfirmationAction (web/src/DuplicateReviewPanel.tsx:237-251) has no input fields.',
      pendingAct: async (page) => {
        await page.locator('[role="dialog"]').getByRole('button', { name: 'Kararı kaydet' }).click();
      },
      pendingSelector: '[role="dialog"] button:has-text("İşleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/customers/duplicate-review-pairs/${AUDIT_ENTITY_IDS.CUSTOMER_1}/${AUDIT_ENTITY_IDS.CUSTOMER_2}/decisions`,
      serverErrorJson: { code: 'REVIEW_TEMPORARILY_UNAVAILABLE', error: 'İnceleme sonucu doğrulanamıyor. Aynı istekle yeniden deneyin.' },
      serverErrorReadySelector: 'section.duplicate-review .duplicate-warning[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'EVIDENCE_CHANGED', error: 'Karşılaştırma bilgileri değişti. Güncel bilgileri inceleyip yeniden deneyin.' },
      rejectedReadySelector: 'section.duplicate-review .duplicate-warning[role="alert"]',
      dismissAct: async (page) => {
        await page.keyboard.press('Escape');
        await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
      },
    }),
  },
  // F34: StaffConfidentialNotes form on /staff/:staffUserId (R27, ADMIN & MANAGER)
  {
    kind: 'surface',
    rowBase: 'F34',
    high: true,
    hostRoute: `/staff/${USER_IDS.STAFF}`,
    hostApiState: 'populated',
    readySelector: 'main.people-form .staff-profile-notes-disclosure > summary',
    roleRows: [['F34-A', 'ADMIN'], ['F34-M', 'MANAGER']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('.staff-profile-notes-disclosure > summary').click();
      await page.locator('section.staff-confidential-notes form.confidential-note-form textarea:not([disabled])').waitFor();
    },
    surfaceSelector: 'section.staff-confidential-notes',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('section.staff-confidential-notes form.confidential-note-form button[type="submit"]').click();
      },
      validationReadySelector: 'section.staff-confidential-notes p.form-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('#confidential-note-body').fill('Yıllık saha performans değerlendirmesi olumlu, müşteri iletişimi güçlü.');
        await page.locator('section.staff-confidential-notes form.confidential-note-form button[type="submit"]').click();
      },
      pendingSelector: 'section.staff-confidential-notes form.confidential-note-form button[type="submit"]:has-text("Ekleniyor…")',
      mutationMethod: 'POST',
      mutationPath: `/api/staff/${USER_IDS.STAFF}/confidential-notes`,
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Gizli not geçici olarak eklenemedi.' },
      serverErrorReadySelector: 'section.staff-confidential-notes [data-original-retry]',
      rejectedStatus: 409,
      rejectedJson: { code: 'ACTION_IN_PROGRESS', error: 'Aynı işlem halen devam ediyor.' },
      rejectedReadySelector: 'section.staff-confidential-notes p.form-error[role="alert"]',
      dismissReason: 'Inline StaffConfidentialNotes form (web/src/StaffConfidentialNotes.tsx:167-195) is always mounted on StaffProfileEditView for ADMIN/MANAGER; it has no trigger or dismiss control.',
    }),
  },
  // R03: /messages (MessagingPage) — Medium, includes 768x1024 layout transition
  {
    rowBase: 'R03',
    route: '/messages',
    roleRows: [['R03-A', 'ADMIN'], ['R03-M', 'MANAGER'], ['R03-S', 'STAFF']],
    viewports: [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 960 },
    ],
    readySelector: 'main.messaging-workspace ul.conversation-list button.conversation-item',
    high: false,
    states: [
      {
        state: 'populated',
        apiState: 'populated',
        runKeyboard: true,
        act: async (page) => {
          await page.locator('main.messaging-workspace ul.conversation-list button.conversation-item').first().click();
          await page.locator('main.messaging-workspace .thread-messages .message-bubble').first().waitFor();
        },
      },
      {
        state: 'empty',
        apiState: 'empty',
        readySelector: 'main.messaging-workspace [data-servora-empty-state="true"]',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.messaging-workspace .messaging-sidebar [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.messaging-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'capability-off',
        apiState: 'populated',
        capabilities: { messaging: false },
        readySelector: '[data-job-results-state="ready"] .structured-job-list',
      },
    ],
  },
  // F19: Messaging create-conversation panel on /messages (R03, ADMIN & MANAGER only)
  {
    kind: 'surface',
    rowBase: 'F19',
    hostRoute: '/messages',
    hostApiState: 'populated',
    readySelector: 'main.messaging-workspace button.messaging-new-button',
    roleRows: [
      ['F19-A', 'ADMIN'],
      ['F19-M', 'MANAGER'],
      ['F19-S', 'STAFF', 'MessagingPage (web/src/messaging/MessagingPage.tsx:185, 875) hides "Yeni konuşma" when user.role === STAFF, and MessagingService (server/src/modules/messaging/service.ts:238-241) rejects conversation creation for STAFF with FORBIDDEN.'],
    ],
    triggerInfo: { selector: 'button.messaging-new-button', role: 'button', name: 'Yeni konuşma' },
    open: async (page) => {
      await page.locator('button.messaging-new-button').click();
      await page.locator('.create-panel ul.create-options button.create-option').first().waitFor();
    },
    surfaceSelector: '.create-panel',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('.create-panel .create-actions button.primary-button').click();
      },
      validationReadySelector: '.create-panel p.create-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('.create-panel ul.create-options button.create-option').first().click();
        await page.locator('.create-panel .create-selection-summary').waitFor();
        await page.locator('.create-panel .create-actions button.primary-button').click();
      },
      pendingSelector: '.create-panel .create-actions button.primary-button:has-text("Başlatılıyor…")',
      mutationMethod: 'POST',
      mutationPath: '/api/messaging/conversations',
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Konuşma geçici olarak başlatılamadı.' },
      serverErrorReadySelector: '.create-panel .inline-error',
      rejectedStatus: 409,
      rejectedJson: { code: 'JOB_NOT_OPERATIONAL', error: 'Geçersiz kılınmış JobCard için yeni konuşma başlatılamaz.' },
      rejectedReadySelector: '.create-panel .inline-error',
      dismissAct: async (page) => {
        await page.locator('.create-panel-header button[aria-label="Mesajlara dön"]').click();
        await page.locator('.create-panel').waitFor({ state: 'detached' });
      },
      dismissReadySelector: 'button.messaging-new-button',
    }),
  },
  // R06: /settings (SettingsLandingPage)
  {
    rowBase: 'R06',
    route: '/settings',
    roleRows: [['R06-A', 'ADMIN'], ['R06-M', 'MANAGER'], ['R06-S', 'STAFF']],
    readySelector: 'main.settings-workspace nav.settings-card-grid a.settings-card-link',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'error',
        apiState: 'error',
        notApplicableReason: 'SettingsLandingPage (web/src/settings/SettingsPages.tsx:41-71) renders navigation cards from the authenticated user prop passed by AppRouter (web/src/AppRouter.tsx:416) without a page-specific API GET request.',
      },
      {
        state: 'saving',
        apiState: 'populated',
        notApplicableReason: 'SettingsLandingPage (web/src/settings/SettingsPages.tsx:41-71) is a read-only navigation hub of Link cards with no form or save mutation for any role (ADMIN, MANAGER, STAFF).',
      },
    ],
  },
  // R07: /settings/profile (ProfileSettingsPage) + SettingsTabs Ant arrow-key probe
  {
    rowBase: 'R07',
    route: '/settings/profile',
    roleRows: [['R07-A', 'ADMIN'], ['R07-M', 'MANAGER'], ['R07-S', 'STAFF']],
    // C2a: settings navigation is a named nav of real links (no role=tab).
    readySelector: 'main.settings-workspace nav.servora-route-nav a[aria-current="page"]',
    high: false,
    states: [
      {
        state: 'populated',
        apiState: 'populated',
        runKeyboard: true,
        settingsTabsProbeRoles: ['MANAGER'],
      },
      {
        state: 'error',
        apiState: 'error',
        notApplicableReason: 'ProfileSettingsPage (web/src/settings/SettingsPages.tsx:73-97) renders the authenticated user prop passed from App without a page-specific API GET request.',
      },
      {
        state: 'saving',
        apiState: 'populated',
        notApplicableReason: 'ProfileSettingsPage (web/src/settings/SettingsPages.tsx:73-97) is a read-only profile summary with no form or save action.',
      },
    ],
  },
  // R08: /settings/security (SecuritySettingsPage) + reverse Tab probe
  {
    rowBase: 'R08',
    route: '/settings/security',
    roleRows: [['R08-A', 'ADMIN'], ['R08-M', 'MANAGER'], ['R08-S', 'STAFF']],
    readySelector: 'main.settings-workspace form input#settings-current-password',
    high: false,
    states: [
      {
        state: 'populated',
        apiState: 'populated',
        runKeyboard: true,
        settingsReverseProbeRoles: ['ADMIN', 'MANAGER', 'STAFF'],
      },
      {
        state: 'error',
        apiState: 'error',
        notApplicableReason: 'SecuritySettingsPage (web/src/settings/SettingsPages.tsx:99-156) renders the password-change form from static UI state without an initial API GET request; submit server errors belong to surface F14 (Low, S3-B3, not captured in S3-B2).',
      },
    ],
  },
  // F14: Security settings password form on /settings/security (R08)
  {
    kind: 'surface',
    rowBase: 'F14',
    hostRoute: '/settings/security',
    hostApiState: 'populated',
    readySelector: 'main.settings-workspace form input#settings-current-password',
    roleRows: [['F14-A', 'ADMIN'], ['F14-M', 'MANAGER'], ['F14-S', 'STAFF']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('main.settings-workspace form input#settings-current-password').waitFor();
    },
    surfaceSelector: 'main.settings-workspace form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#settings-current-password').fill('OldPass1!');
        await page.locator('#settings-new-password').fill('NewPass1!');
        await page.locator('#settings-password-confirmation').fill('NewPass2!');
        await page.locator('main.settings-workspace form button[type="submit"]').click();
      },
      validationReadySelector: 'main.settings-workspace .form-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('#settings-current-password').fill('OldPass1!');
        await page.locator('#settings-new-password').fill('NewPass1!');
        await page.locator('#settings-password-confirmation').fill('NewPass1!');
        await page.locator('main.settings-workspace form button[type="submit"]').click();
      },
      pendingSelector: 'main.settings-workspace form button[type="submit"]:has-text("Değiştiriliyor…")',
      mutationMethod: 'POST',
      mutationPath: '/api/auth/change-password',
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Parola geçici olarak değiştirilemedi.' },
      serverErrorReadySelector: 'main.settings-workspace .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'PASSWORD_CHANGE_CONFLICT', error: 'Parola başka bir işlem tarafından değiştirildi. Yeniden giriş yapın.' },
      rejectedReadySelector: 'main.settings-workspace .form-error[role="alert"]',
      dismissReason: 'Page-mounted security password form (SecuritySettingsPage, web/src/settings/SettingsPages.tsx:139-155) has no trigger or dismiss control.',
      extraStates: [
        {
          state: 'validation-error-too-short',
          act: async (page) => {
            await page.locator('#settings-current-password').fill('OldPass1!');
            await page.locator('#settings-new-password').fill('Ab1!');
            await page.locator('#settings-password-confirmation').fill('Ab1!');
            await page.locator('main.settings-workspace form button[type="submit"]').click();
          },
          waitSelector: '#settings-new-password:invalid',
        },
      ],
    }),
  },
  // R09: /settings/notifications (NotificationSettingsPage)
  {
    rowBase: 'R09',
    route: '/settings/notifications',
    roleRows: [['R09-A', 'ADMIN'], ['R09-M', 'MANAGER'], ['R09-S', 'STAFF']],
    readySelector: 'main.settings-workspace dl.profile-details',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.settings-workspace .form-error[role="alert"]',
      },
      {
        state: 'saving',
        apiState: 'populated',
        notApplicableReason: 'NotificationSettingsPage (web/src/settings/SettingsPages.tsx:170-195) has no settings save form; Web Push subscription creation requires ServiceWorker and PushManager APIs (BrowserWebPushAdapter.ts:200-245).',
      },
    ],
  },
  // R10: /settings/application (ApplicationSettingsPage)
  {
    rowBase: 'R10',
    route: '/settings/application',
    roleRows: [['R10-A', 'ADMIN'], ['R10-M', 'MANAGER'], ['R10-S', 'STAFF']],
    readySelector: 'main.settings-workspace .settings-panel dl.profile-details',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'error',
        apiState: 'error',
        notApplicableReason: 'ApplicationSettingsPage (web/src/settings/SettingsPages.tsx:197-256) reads client-side useInstallOpportunity() state only and performs no API GET request.',
      },
      {
        state: 'saving',
        apiState: 'populated',
        notApplicableReason: 'ApplicationSettingsPage (web/src/settings/SettingsPages.tsx:197-256) has no form or save action; browser installation depends on beforeinstallprompt.',
      },
    ],
  },
  // R11: /settings/data-management (DataManagementPage, ADMIN only)
  {
    rowBase: 'R11',
    route: '/settings/data-management',
    roleRows: [['R11-A', 'ADMIN']],
    readySelector: 'main.data-management-workspace section.data-management-grid',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.data-management-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'saving',
        apiState: 'populated',
        notApplicableReason: 'DataManagementPage (web/src/settings/DataManagementPage.tsx:44-155) is a read-only lifecycle summary and navigation overview for ADMIN with no form or save mutation.',
      },
    ],
  },
  {
    rowBase: 'R11-X',
    route: '/settings/data-management',
    roleRows: [['R11-X-M', 'MANAGER'], ['R11-X-S', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // R12: /settings/data-management/backup-recovery (BackupRecoveryPage, ADMIN + backup capability)
  {
    rowBase: 'R12',
    route: '/settings/data-management/backup-recovery',
    roleRows: [['R12-A', 'ADMIN']],
    readySelector: 'main.backup-recovery-workspace .backup-overview-grid',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
      {
        state: 'empty',
        apiState: 'empty',
        path: '/settings/data-management/backup-recovery?section=backups',
        readySelector: 'main.backup-recovery-workspace [data-servora-empty-state="true"]',
      },
      {
        state: 'loading',
        apiState: 'loading',
        readySelector: 'main.backup-recovery-workspace [aria-busy="true"]',
        skipAriaBusy: true,
      },
      {
        state: 'error',
        apiState: 'error',
        readySelector: 'main.backup-recovery-workspace [data-servora-result-state="true"][data-result-status="error"]',
      },
      {
        state: 'capability-off',
        apiState: 'populated',
        capabilities: { backup: false },
        readySelector: 'main.workspace h1',
      },
    ],
  },
  {
    rowBase: 'R12-X',
    route: '/settings/data-management/backup-recovery',
    roleRows: [['R12-X-M', 'MANAGER'], ['R12-X-S', 'STAFF']],
    readySelector: 'main.workspace h1',
    high: false,
    states: [
      { state: 'denied', apiState: 'populated' },
    ],
  },
  // F15: Backup policy form on /settings/data-management/backup-recovery?section=schedule (R12, ADMIN only)
  {
    kind: 'surface',
    rowBase: 'F15',
    hostRoute: '/settings/data-management/backup-recovery?section=schedule',
    hostApiState: 'populated',
    readySelector: 'form.backup-policy-form',
    roleRows: [['F15-A', 'ADMIN']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('form.backup-policy-form').waitFor();
    },
    surfaceSelector: 'form.backup-policy-form',
    isModal: false,
    states: surfaceStates({
      validationAct: async (page) => {
        await page.locator('#backup-schedule-timezone').fill('   ');
        await page.locator('form.backup-policy-form button[type="submit"]').click();
      },
      validationReadySelector: 'form.backup-policy-form .form-error[role="alert"]',
      pendingAct: async (page) => {
        await page.locator('form.backup-policy-form button[type="submit"]').click();
      },
      pendingSelector: 'form.backup-policy-form button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'PUT',
      mutationPath: '/api/admin/backup-policy',
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Zamanlama politikası geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: 'form.backup-policy-form .form-error[role="alert"]',
      rejectedReason: 'BackupService.updatePolicy (server/src/modules/backup/service.ts:240-263, normalizePolicyUpdate :436-451; handlers.ts:122-137) only raises 403 FORBIDDEN and 400 VALIDATION_ERROR; it has no 409/422 business-rule rejection code.',
      dismissReason: 'Page-mounted backup policy form (ScheduleSection, web/src/settings/BackupRecoveryPage.tsx:354-433) has no trigger or dismiss control.',
    }),
  },
  // F23: "Şimdi yedekle" action on /settings/data-management/backup-recovery (R12, ADMIN only)
  {
    kind: 'surface',
    rowBase: 'F23',
    hostRoute: '/settings/data-management/backup-recovery',
    hostApiState: 'populated',
    readySelector: 'main.backup-recovery-workspace .backup-action-card',
    roleRows: [['F23-A', 'ADMIN']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('.backup-action-card button.primary-button').waitFor();
    },
    surfaceSelector: '.backup-action-card',
    isModal: false,
    states: surfaceStates({
      hasValidation: false,
      validationReason: '"Şimdi yedekle" action (web/src/settings/BackupRecoveryPage.tsx:244-258) uses a constrained <select id="backup-now-scope"> initialized from policy.defaultScope and has no client-side validation error state.',
      pendingAct: async (page) => {
        await page.locator('.backup-action-card button.primary-button').click();
      },
      pendingSelector: '.backup-action-card button.primary-button:has-text("Sıraya alınıyor…")',
      mutationMethod: 'POST',
      mutationPath: '/api/admin/backups',
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Yedekleme isteği geçici olarak sıraya alınamadı.' },
      serverErrorReadySelector: '.backup-action-card .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: { code: 'BACKUP_RUN_ACTIVE', error: 'Zaten aktif bir yedek çalışması var.' },
      rejectedReadySelector: '.backup-action-card .form-error[role="alert"]',
      dismissReason: 'Inline "Şimdi yedekle" card (OverviewSection, web/src/settings/BackupRecoveryPage.tsx:242-258) is always mounted on the overview section; it has no trigger or dismiss control.',
    }),
  },
  // ── UI-009 P-05 packet, step A limited capture (8 Low routes, populated + keyboard only) ──
  // R02: /calendar (CalendarPage)
  {
    rowBase: 'R02',
    route: '/calendar',
    roleRows: [['R02-A', 'ADMIN'], ['R02-M', 'MANAGER'], ['R02-S', 'STAFF']],
    readySelector: 'main.calendar-workspace .calendar-layout .calendar-list',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R04: /docs (DocumentationPage)
  {
    rowBase: 'R04',
    route: '/docs',
    roleRows: [['R04-A', 'ADMIN'], ['R04-M', 'MANAGER'], ['R04-S', 'STAFF']],
    readySelector: 'main.content-workspace .content-list article',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R05: /help (HelpCenterPage)
  {
    rowBase: 'R05',
    route: '/help',
    roleRows: [['R05-A', 'ADMIN'], ['R05-M', 'MANAGER'], ['R05-S', 'STAFF']],
    readySelector: 'main.content-workspace .content-list article',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R23: /users (UserListScreen, ADMIN only)
  {
    rowBase: 'R23',
    route: '/users',
    roleRows: [['R23-A', 'ADMIN']],
    readySelector: 'main.workspace .people-list .people-list-card',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R36: /customers (CustomerListScreen)
  {
    rowBase: 'R36',
    route: '/customers',
    roleRows: [['R36-A', 'ADMIN'], ['R36-M', 'MANAGER'], ['R36-S', 'STAFF']],
    readySelector: 'main.customer-workspace .customer-list .customer-list-card',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R37: /customers/duplicate-candidates (DuplicateCustomersScreen, ADMIN & MANAGER)
  {
    rowBase: 'R37',
    route: '/customers/duplicate-candidates',
    roleRows: [['R37-A', 'ADMIN'], ['R37-M', 'MANAGER']],
    readySelector: 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R38: /customers/duplicate-reviews (DuplicateReviewRegisterScreen, ADMIN & MANAGER)
  {
    rowBase: 'R38',
    route: '/customers/duplicate-reviews',
    roleRows: [['R38-A', 'ADMIN'], ['R38-M', 'MANAGER']],
    readySelector: 'main.duplicate-workspace .duplicate-candidates .duplicate-candidate',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
  // R43: /products (ProductListScreen)
  {
    rowBase: 'R43',
    route: '/products',
    roleRows: [['R43-A', 'ADMIN'], ['R43-M', 'MANAGER'], ['R43-S', 'STAFF']],
    readySelector: 'main.product-workspace .product-list .product-list-card',
    high: false,
    states: [
      { state: 'populated', apiState: 'populated', runKeyboard: true },
    ],
  },
];

function expandSurfaceRow(rowDef) {
  const cases = [];
  for (const roleEntry of rowDef.roleRows) {
    const [rowId, role, roleNotApplicableReason] = roleEntry;
    if (roleNotApplicableReason) {
      cases.push({
        kind: 'surface',
        caseId: `${rowId}-surface-not-shown`,
        row: rowId,
        route: rowDef.hostRoute,
        role,
        state: 'surface-not-shown',
        apiState: rowDef.hostApiState,
        viewport: null,
        notApplicableReason: roleNotApplicableReason,
      });
      continue;
    }
    rowDef.states.forEach((stateDef, idx) => {
      const buildSurfaceCase = (caseId, state, viewport, { textScale = 0, runKeyboard = false } = {}) => ({
        kind: 'surface',
        caseId,
        row: rowId,
        route: stateDef.hostRoute ?? rowDef.hostRoute,
        role,
        state,
        apiState: stateDef.hostApiState ?? rowDef.hostApiState,
        viewport,
        ...(textScale ? { textScale } : {}),
        readySelector: stateDef.readySelector ?? rowDef.readySelector,
        surfaceSelector: stateDef.surfaceSelector ?? rowDef.surfaceSelector,
        isModal: stateDef.isModal ?? rowDef.isModal ?? false,
        skipAriaBusy: Boolean(stateDef.skipAriaBusy),
        triggerInfo: stateDef.triggerInfo ?? rowDef.triggerInfo ?? null,
        open: stateDef.open ?? rowDef.open,
        act: stateDef.act ?? null,
        waitSelector: stateDef.waitSelector ?? null,
        pendingSelector: stateDef.pendingSelector ?? null,
        scrollToSelector: stateDef.scrollToSelector ?? null,
        caseHandler: stateDef.caseHandlerFactory ? stateDef.caseHandlerFactory() : (stateDef.caseHandler ?? null),
        isDismissed: Boolean(stateDef.isDismissed),
        runKeyboard,
      });
      for (const vp of BASE_VIEWPORTS) {
        if (stateDef.notApplicableReason) {
          cases.push({
            kind: 'surface',
            caseId: `${rowId}-${stateDef.state}-${vp.width}x${vp.height}`,
            row: rowId,
            route: stateDef.hostRoute ?? rowDef.hostRoute,
            role,
            state: stateDef.state,
            apiState: stateDef.hostApiState ?? rowDef.hostApiState,
            viewport: vp,
            notApplicableReason: stateDef.notApplicableReason,
          });
          continue;
        }
        cases.push(buildSurfaceCase(
          `${rowId}-${stateDef.state}-${vp.width}x${vp.height}`,
          stateDef.state,
          vp,
          { runKeyboard: Boolean(stateDef.runKeyboard) },
        ));
      }
      if (rowDef.high && idx === 0 && !stateDef.notApplicableReason) {
        cases.push(buildSurfaceCase(
          `${rowId}-${stateDef.state}-320x800`,
          stateDef.state,
          { width: 320, height: 800 },
        ));
        cases.push(buildSurfaceCase(
          `${rowId}-${stateDef.state}-text200-390x844`,
          `${stateDef.state}-text200`,
          { width: 390, height: 844 },
          { textScale: 200 },
        ));
      }
    });
  }
  return cases;
}

function expandRow(rowDef) {
  if (rowDef.kind === 'surface') return expandSurfaceRow(rowDef);
  const cases = [];
  const viewports = rowDef.viewports ?? BASE_VIEWPORTS;
  for (const [rowId, role] of rowDef.roleRows) {
    rowDef.states.forEach((stateDef, idx) => {
      const route = stateDef.path ?? rowDef.route;
      const readySelector = stateDef.readySelector ?? rowDef.readySelector;
      const skipAriaBusy = Boolean(stateDef.skipAriaBusy);
      const capabilities = stateDef.capabilities;
      const notApplicableReason = stateDef.notApplicableReason ?? stateDef.notApplicableRoles?.[role] ?? null;
      const isPrimaryHighState = rowDef.high && idx === 0;
      const runSettingsTabsProbe = Boolean(stateDef.settingsTabsProbeRoles?.includes(role));
      const runSettingsReverseProbeFlag = Boolean(stateDef.settingsReverseProbeRoles?.includes(role));

      if (notApplicableReason) {
        for (const vp of viewports) {
          cases.push({
            caseId: `${rowId}-${stateDef.state}-${vp.width}x${vp.height}`,
            row: rowId,
            route,
            role,
            state: stateDef.state,
            apiState: stateDef.apiState,
            viewport: vp,
            notApplicableReason,
          });
        }
        return;
      }

      const routeEffects = {
        ...(stateDef.act ? { act: stateDef.act } : {}),
        ...(stateDef.waitSelector ? { waitSelector: stateDef.waitSelector } : {}),
        ...(stateDef.pendingSelector ? { pendingSelector: stateDef.pendingSelector } : {}),
        ...(stateDef.scrollToSelector ? { scrollToSelector: stateDef.scrollToSelector } : {}),
        ...(stateDef.caseHandlerFactory
          ? { caseHandler: stateDef.caseHandlerFactory(role) }
          : (stateDef.caseHandler ? { caseHandler: stateDef.caseHandler } : {})),
      };

      for (const vp of viewports) {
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
          ...routeEffects,
          runKeyboard: isPrimaryHighState || Boolean(stateDef.runKeyboard),
          ...(runSettingsTabsProbe ? { runSettingsTabsProbe: true } : {}),
          ...(runSettingsReverseProbeFlag ? { runSettingsReverseProbe: true } : {}),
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
          ...routeEffects,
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
          ...routeEffects,
          runKeyboard: false,
        });
      }
    });
  }
  return cases;
}

const allCases = ROWS.flatMap(expandRow);
// --keyboard-only keeps the cases that run a keyboard probe (re-capture after a
// probe change); their case ids are unchanged, so the newest run supersedes them.
const keyboardOnly = process.argv.includes('--keyboard-only');
const selectedCases = allCases.filter((c) => requestedRows.some(
  (token) => c.row === token || c.row.startsWith(`${token}-`) || c.row.startsWith(`${token}.`),
) && (!keyboardOnly || (c.runKeyboard && !c.notApplicableReason)));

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
import '@fontsource-variable/source-sans-3';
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

const MUTATION_HOLD_TIMEOUT_MS = 15000;

/** Bounded wait for a declared mutation to reach the API; a miss throws so the case is recorded BLOCKED. */
async function waitForMutationHold(holdPromise, caseId) {
  let timer;
  try {
    await Promise.race([
      holdPromise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${caseId}: declared mutation was not requested within ${MUTATION_HOLD_TIMEOUT_MS} ms`)),
          MUTATION_HOLD_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function runKeyboardProbe(page, options = {}) {
  const {
    maxSteps = 60,
    isModal = false,
    surfaceSelector = null,
    resetFocus = !isModal,
  } = options;
  // Record what held focus before the probe (autofocus, a restored trigger).
  // Non-modal probes then start from the top of the document: body is not
  // focusable, so document.body.focus() would leave an autofocused field in
  // place and skip every control before it. A tabindex=-1 sentinel as the first
  // body child is focusable but outside the Tab order, so the first Tab lands
  // on the first tabbable control. Modal probes start from the current focus
  // inside the modal; that is recorded as start.mode 'current-focus'.
  const start = await page.evaluate((reset) => {
    window.__s3bSeen = new WeakSet();
    const el = document.activeElement;
    const initialFocus = !el || el === document.body || el === document.documentElement
      ? null
      : {
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || null,
          accessibleName: (el.getAttribute('aria-label') || el.innerText || el.getAttribute('name') || '')
            .trim().replace(/\s+/g, ' ').slice(0, 60),
        };
    if (!reset) return { mode: 'current-focus', initialFocus };
    const sentinel = document.createElement('span');
    sentinel.tabIndex = -1;
    sentinel.setAttribute('data-s3b-keyboard-start', 'true');
    document.body.prepend(sentinel);
    sentinel.focus();
    return { mode: 'document-start', initialFocus, sentinelFocused: document.activeElement === sentinel };
  }, resetFocus);
  const steps = [];
  let cycleReason = 'limit';
  for (let i = 0; i < maxSteps; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate((sel) => {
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
      const surfaceEl = sel ? document.querySelector(sel) : null;
      return {
        done: false,
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || null,
        accessibleName: name,
        ...(surfaceEl ? { insideSurface: surfaceEl.contains(el) } : {}),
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
    }, surfaceSelector);
    if (info.done) {
      cycleReason = info.reason;
      break;
    }
    const { done: _done, ...step } = info;
    steps.push(step);
  }
  await page.evaluate(() => document.querySelector('[data-s3b-keyboard-start]')?.remove());
  if (!surfaceSelector && !isModal) {
    return { start, steps, summary: null };
  }
  const summary = {
    isModal,
    surfaceSelector,
    stepCount: steps.length,
    cycleReason,
    ...(isModal
      ? {
          // Focus reaching body after a step inside the modal left the modal.
          escapedToBody: cycleReason === 'body' && steps.length > 0,
          allTabsInsideModal: steps.length > 0
            && steps.every((s) => s.insideSurface === true)
            && cycleReason !== 'body',
          escapedCount: steps.filter((s) => s.insideSurface !== true).length
            + (cycleReason === 'body' && steps.length > 0 ? 1 : 0),
        }
      : {
          reachedSurface: steps.some((s) => s.insideSurface === true),
        }),
  };
  return { start, steps, summary };
}

async function readActiveElementInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return { tag: null, role: null, accessibleName: '', isMarkedTrigger: false };
    const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '')
      .trim().replace(/\s+/g, ' ').slice(0, 80);
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || null,
      accessibleName: name,
      isMarkedTrigger: el.getAttribute('data-s3b-trigger') === 'true',
    };
  });
}

async function readKeyboardSnap(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    const url = `${window.location.pathname}${window.location.search}`;
    if (!el) return { url, activeElement: null };
    const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '')
      .trim().replace(/\s+/g, ' ').slice(0, 80);
    return {
      url,
      activeElement: {
        tag: el.tagName.toLowerCase(),
        role: el.getAttribute('role') || null,
        id: el.id || null,
        classes: typeof el.className === 'string' ? el.className.trim() : '',
        accessibleName: name,
        href: el.getAttribute('href') || el.querySelector('a')?.getAttribute('href') || null,
        ariaSelected: el.getAttribute('aria-selected') || null,
        insideTablist: Boolean(el.closest('[role="tablist"]')),
      },
    };
  });
}

async function runSettingsTabsArrowProbe(page) {
  const activeTab = page.locator('.servora-settings-tabs [role="tab"][aria-selected="true"]').first();
  // C2a replaced the settings tablist with a nav of links; the tab-key probe then has nothing to measure.
  if (await activeTab.count() === 0) return { notApplicable: 'no role="tab" in settings navigation (route nav links since UI-009 P-05 C2a)' };
  await activeTab.waitFor();

  async function runSequence(keys) {
    await activeTab.focus();
    await page.waitForTimeout(50);
    const seqInitial = await readKeyboardSnap(page);
    const seqPresses = [];
    for (const key of keys) {
      await page.keyboard.press(key);
      await page.waitForTimeout(50);
      seqPresses.push({ key, ...(await readKeyboardSnap(page)) });
    }
    return { initial: seqInitial, presses: seqPresses };
  }

  const arrowSequence = await runSequence(['ArrowRight', 'ArrowRight', 'ArrowLeft', 'Tab']);
  const shiftTab3 = await runSequence(['Shift+Tab', 'Shift+Tab', 'Shift+Tab']);
  const tab3 = await runSequence(['Tab', 'Tab', 'Tab']);
  const endThenTab = await runSequence(['End', 'Tab']);
  const escapeThenTab = await runSequence(['Escape', 'Tab']);

  return {
    initial: arrowSequence.initial,
    presses: arrowSequence.presses,
    sequences: {
      shiftTab3,
      tab3,
      endThenTab,
      escapeThenTab,
    },
  };
}

async function runSettingsReverseProbe(page) {
  const firstPassword = page.locator('main.settings-workspace form input[type="password"]').first();
  await firstPassword.waitFor();
  await firstPassword.focus();
  await page.waitForTimeout(50);
  const initial = await readKeyboardSnap(page);
  const presses = [];
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(50);
    const snap = await readKeyboardSnap(page);
    presses.push({ step: i + 1, key: 'Shift+Tab', ...snap });
    if (!snap.activeElement || snap.activeElement.tag === 'body' || snap.activeElement.tag === 'html') {
      break;
    }
  }
  return { initial, presses };
}

function sha256File(absPath) {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex');
}

function describeCaseFile(relPath) {
  const absPath = resolve(outDir, relPath);
  const buf = readFileSync(absPath);
  return {
    path: relPath,
    sha256: createHash('sha256').update(buf).digest('hex'),
    bytes: buf.length,
  };
}

const manifest = [];

for (const caseDef of selectedCases) {
  if (caseDef.notApplicableReason) {
    manifest.push({
      caseId: caseDef.caseId,
      row: caseDef.row,
      route: caseDef.route,
      role: caseDef.role,
      state: caseDef.state,
      viewport: caseDef.viewport ? `${caseDef.viewport.width}x${caseDef.viewport.height}` : null,
      files: [],
      pageErrors: [],
      unexpectedRequests: [],
      status: 'NOT_APPLICABLE_FOR_HARNESS',
      blockedReason: null,
      reason: caseDef.notApplicableReason,
    });
    continue;
  }

  const {
    kind, caseId, row, route, role, state, apiState, viewport, textScale,
    readySelector, skipAriaBusy, runKeyboard,
  } = caseDef;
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

    const apiHandler = createApi({
      role,
      state: apiState,
      row,
      capabilities: caseDef.capabilities || {},
      caseHandler: caseDef.caseHandler ?? null,
    });
    let resolveMutationHold = null;
    const mutationHoldPromise = new Promise((r) => { resolveMutationHold = r; });

    await page.route('**/api/**', async (routeObj) => {
      const req = routeObj.request();
      const urlObj = new URL(req.url());
      const result = apiHandler(req.method(), urlObj.pathname, urlObj.searchParams, req);
      if (result === null) {
        unexpectedRequests.push(`${req.method()} ${urlObj.pathname}`);
        await routeObj.fulfill({
          status: 500,
          json: { error: { code: 'UNEXPECTED_FIXTURE_REQUEST', message: 'Unexpected fixture request' } },
        }).catch(() => {});
        return;
      }
      if (result.hold) {
        if (req.method() !== 'GET') resolveMutationHold?.();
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
    await settle(page, { skipAriaBusy: (kind === 'surface' || caseDef.act) ? false : skipAriaBusy });

    let triggerSnapshot = null;
    let focusAfterDismiss = null;

    if (kind === 'surface') {
      if (caseDef.triggerInfo) {
        const triggerLoc = caseDef.triggerInfo.selector
          ? page.locator(caseDef.triggerInfo.selector).first()
          : page.getByRole(caseDef.triggerInfo.role, {
              name: caseDef.triggerInfo.name,
              ...(caseDef.triggerInfo.exact ? { exact: true } : {}),
            }).first();
        await triggerLoc.waitFor();
        triggerSnapshot = await triggerLoc.evaluate((el) => {
          el.setAttribute('data-s3b-trigger', 'true');
          const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '')
            .trim().replace(/\s+/g, ' ').slice(0, 80);
          return {
            tag: el.tagName.toLowerCase(),
            role: el.getAttribute('role') || null,
            accessibleName: name,
          };
        });
      }

      await caseDef.open(page);
      await settle(page, { skipAriaBusy: false });
      if (!triggerSnapshot) {
        const marked = page.locator('[data-s3b-trigger="true"]').first();
        if ((await marked.count()) > 0) {
          triggerSnapshot = await marked.evaluate((el) => {
            const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '')
              .trim().replace(/\s+/g, ' ').slice(0, 80);
            return {
              tag: el.tagName.toLowerCase(),
              role: el.getAttribute('role') || null,
              accessibleName: name,
            };
          });
        }
      }

      if (caseDef.act) {
        await caseDef.act(page);
        if (caseDef.pendingSelector) {
          await waitForMutationHold(mutationHoldPromise, caseDef.caseId);
          await page.locator(caseDef.pendingSelector).first().waitFor();
        } else if (caseDef.waitSelector) {
          await page.locator(caseDef.waitSelector).first().waitFor();
        }
        await settle(page, { skipAriaBusy });
      }

      if (caseDef.isDismissed) {
        await page.waitForTimeout(50);
        const active = await readActiveElementInfo(page);
        const matchesTriggerMeta = Boolean(
          triggerSnapshot
          && active.tag === triggerSnapshot.tag
          && active.accessibleName === triggerSnapshot.accessibleName,
        );
        focusAfterDismiss = {
          tag: active.tag,
          role: active.role,
          accessibleName: active.accessibleName,
          isTrigger: active.isMarkedTrigger || matchesTriggerMeta,
          trigger: triggerSnapshot,
        };
      }

      if (!caseDef.isModal && !caseDef.isDismissed) {
        const targetSel = caseDef.scrollToSelector || caseDef.surfaceSelector;
        if (targetSel) {
          await page.locator(targetSel).first().scrollIntoViewIfNeeded().catch(() => {});
        }
      } else if (caseDef.isDismissed) {
        await page.locator('[data-s3b-trigger="true"]').first().scrollIntoViewIfNeeded().catch(() => {});
      }
    } else {
      if (caseDef.act) {
        await caseDef.act(page, caseDef);
        if (caseDef.pendingSelector) {
          await waitForMutationHold(mutationHoldPromise, caseDef.caseId);
          await page.locator(caseDef.pendingSelector).first().waitFor();
        } else if (caseDef.waitSelector) {
          await page.locator(caseDef.waitSelector).first().waitFor();
        }
        await settle(page, { skipAriaBusy });
      }
      if (caseDef.scrollToSelector) {
        await page.locator(caseDef.scrollToSelector).first().scrollIntoViewIfNeeded().catch(() => {});
      } else {
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }

    await page.screenshot({ path: viewportPath, animations: 'disabled' });
    await page.screenshot({ path: fullPath, fullPage: true, animations: 'disabled' });

    const domProbes = await runDomProbes(page);
    const minText = await page.evaluate(collectSubMinimumText, { min: MIN_READABLE_TEXT_PX });
    const keyboardProbe = runKeyboard
      ? await runKeyboardProbe(page, kind === 'surface'
          ? { maxSteps: caseDef.isModal ? 30 : 100, isModal: caseDef.isModal, surfaceSelector: caseDef.surfaceSelector }
          : {})
      : null;
    const settingsTabsProbe = caseDef.runSettingsTabsProbe
      ? await runSettingsTabsArrowProbe(page)
      : null;
    const settingsReverseProbe = caseDef.runSettingsReverseProbe
      ? await runSettingsReverseProbe(page)
      : null;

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
          keyboard: keyboardProbe ? keyboardProbe.steps : null,
          ...(keyboardProbe ? { keyboardStart: keyboardProbe.start } : {}),
          ...(keyboardProbe?.summary ? { keyboardSummary: keyboardProbe.summary } : {}),
          ...(focusAfterDismiss ? { focusAfterDismiss } : {}),
          ...(settingsTabsProbe ? { settingsTabsProbe } : {}),
          ...(settingsReverseProbe ? { settingsReverseProbe } : {}),
        },
        null,
        2,
      ),
    );

    const filePaths = [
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
      filePaths.push(`${row}/${prefix}-failure.png`);
    }

    manifest.push({
      caseId,
      row,
      route,
      role,
      state,
      viewport: `${viewport.width}x${viewport.height}`,
      files: filePaths.map(describeCaseFile),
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
    const failureRelPath = `${row}/${prefix}-failure.png`;
    manifest.push({
      caseId,
      row,
      route,
      role,
      state,
      viewport: `${viewport.width}x${viewport.height}`,
      files: page && existsSync(failurePath) ? [describeCaseFile(failureRelPath)] : [],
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

const chromiumVersion = browser.version();
const playwrightVersion = require('playwright/package.json').version;
let gitHead = null;
let gitDirty = null;
try {
  gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: webRoot, encoding: 'utf8' }).trim();
  gitDirty = execFileSync('git', ['status', '--porcelain'], { cwd: webRoot, encoding: 'utf8' }).trim().length > 0;
} catch {
  gitHead = null;
  gitDirty = null;
}

await browser.close();
await vite.close();
await new Promise((done) => server.close(done));

const manifestDoc = {
  run: {
    createdAt: new Date().toISOString(),
    gitHead,
    gitDirty,
    harnessSha256: {
      audit: sha256File(resolve(webRoot, 'scripts/ui-009-s3b-audit.mjs')),
      fixtures: sha256File(resolve(webRoot, 'scripts/ui-009-s3b-fixtures.mjs')),
    },
    node: process.version,
    playwright: playwrightVersion,
    chromium: chromiumVersion,
    viewportsUsed: [...new Set(manifest.map((m) => m.viewport).filter(Boolean))],
  },
  cases: manifest,
};

writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify(manifestDoc, null, 2));

const capturedCount = manifest.filter((m) => m.status === 'CAPTURED').length;
const naCount = manifest.filter((m) => m.status === 'NOT_APPLICABLE_FOR_HARNESS').length;
const blockedCount = manifest.filter((m) => m.status === 'BLOCKED').length;
console.log(`S3-B capture complete: ${capturedCount} CAPTURED, ${naCount} NOT_APPLICABLE_FOR_HARNESS, ${blockedCount} BLOCKED (out: ${outDir})`);
if (blockedCount > 0) {
  for (const item of manifest.filter((m) => m.status === 'BLOCKED')) {
    console.error(`BLOCKED ${item.caseId}: ${item.blockedReason}`);
  }
  process.exit(1);
}
