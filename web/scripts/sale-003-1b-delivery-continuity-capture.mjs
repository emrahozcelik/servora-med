/**
 * SALE-003.1B / UI-003 rendered evidence for the read-only "Teslimat" section.
 *
 * Real entry (index.html → src/main.tsx, AppShell, production CSS,
 * ServoraAntProvider), deterministic synthetic dental data and a mocked API
 * boundary that fails on any request the script did not declare. No write is
 * ever mocked: a non-GET request fails the run.
 *
 * Run from web/:
 *   FLEET_EVIDENCE_DIR=/absolute/output node scripts/sale-003-1b-delivery-continuity-capture.mjs
 *
 * Baseline (pre-feature) run, from the baseline checkout's web/:
 *   SALE_003_1B_BASELINE=1 SALE_003_1B_SOURCE=<sha> \
 *   FLEET_EVIDENCE_DIR=/absolute/output/baseline node scripts/sale-003-1b-delivery-continuity-capture.mjs
 *
 * The baseline surface has no continuity read: it renders the legacy
 * "Bağlı teslimat" panel. Baseline mode therefore captures the legacy cases at
 * 390/1440 only, never requires the continuity endpoint, and skips every
 * continuity-only check. Geometry (document/section overflow, clipping) is
 * still enforced there; interactive-target sizes are measured and reported,
 * and a pre-feature inline text link is recorded as a finding instead of
 * failing the before/after reference run (the current section renders that
 * link as a 44 px control).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '../..');
const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/sale-003-1b-delivery');
mkdirSync(evidence, { recursive: true });

const baselineMode = process.env.SALE_003_1B_BASELINE === '1';

const fixedClock = '2026-12-15T10:00:00.000Z';
const saleId = '11111111-1111-4111-8111-111111111111';
const deliveryId = '22222222-2222-4222-8222-222222222222';
const customerId = '55555555-5555-4555-8555-555555555555';
const staffId = '33333333-3333-4333-8333-333333333333';
const jobPath = '/api/job-cards/' + saleId;
const deliveryPath = '/api/job-cards/' + deliveryId;

const manager = {
  id: '44444444-4444-4444-8444-444444444444',
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Murat Yönetici',
  email: 'murat@example.invalid',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};

const staff = { id: staffId, name: 'Ayşe Personel' };

const staffUser = {
  ...manager,
  id: staffId,
  name: staff.name,
  email: 'ayse@example.invalid',
  role: 'STAFF',
};

const customer = {
  id: customerId,
  organizationId: manager.organizationId,
  name: 'Örnek Diş Kliniği',
  customerType: 'clinic',
  taxNumber: null,
  phone: '+905551112233',
  email: null,
  city: 'İstanbul',
  district: 'Kadıköy',
  address: null,
  assignedStaffUserId: staffId,
  status: 'active',
  version: 1,
  assignedStaffName: staff.name,
  primaryContact: null,
  contacts: [],
  hasOperationHistory: false,
  openJobCount: 1,
  completedJobCount: 0,
};

const lifecycle = {
  createdAt: '2026-12-01T08:00:00.000Z',
  acceptedAt: '2026-12-01T09:00:00.000Z',
  acceptedBy: staff,
  startedAt: '2026-12-01T09:30:00.000Z',
  submittedAt: '2026-12-01T10:00:00.000Z',
  submittedBy: staff,
  submissionNote: null,
  approvedAt: '2026-12-01T11:00:00.000Z',
  approvedBy: manager,
  approvalNote: null,
  revisionRequestedAt: null,
  revisionRequestedBy: null,
  revisionReason: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  cancelledFromStatus: null,
};

const saleJob = {
  id: saleId,
  organizationId: manager.organizationId,
  organizationTimezone: 'Europe/Istanbul',
  type: 'SALE',
  status: 'COMPLETED',
  version: 7,
  engagementKind: null,
  title: 'Örnek Diş Kliniği · Aralık anlaşması',
  description: null,
  customerId,
  contactId: null,
  customer: { id: customerId, name: customer.name },
  contact: null,
  assignedTo: staffId,
  assignee: staff,
  createdBy: manager.id,
  priority: 'normal',
  dueDate: null,
  scheduledAt: null,
  scheduledEndsAt: null,
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
  linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' },
  workflowContext: {
    allowedCommands: [],
    allowedActions: ['VIEW_NOTES'],
    lifecycle,
    submissionReadiness: null,
  },
};

const saleDetails = {
  jobCardId: saleId,
  jobCardVersion: saleJob.version,
  soldAt: '2026-12-01T09:30:00.000Z',
  saleContact: null,
  sourceVisit: { kind: 'STANDALONE' },
  items: [
    {
      id: 'line-1', productId: 'product-1', name: 'Dental implant seti', sku: 'IMP-01',
      brand: 'Servora', model: 'S1', unit: 'set', quantity: '20',
    },
  ],
};

const deliveryJob = {
  ...saleJob,
  id: deliveryId,
  type: 'PRODUCT_DELIVERY',
  status: 'NEW',
  version: 3,
  title: 'Örnek Diş Kliniği · Aralık teslimatı',
  scheduledAt: '2026-12-18T09:00:00.000Z',
  scheduledEndsAt: '2026-12-18T09:30:00.000Z',
  deliverySourceSaleId: saleId,
  linkedDelivery: undefined,
  workflowContext: {
    allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
    allowedActions: ['VIEW_NOTES', 'EDIT_JOB_FIELDS'],
    lifecycle: {
      ...lifecycle,
      acceptedAt: null,
      acceptedBy: null,
      startedAt: null,
      submittedAt: null,
      submittedBy: null,
      approvedAt: null,
      approvedBy: null,
    },
    submissionReadiness: null,
  },
};
delete deliveryJob.linkedDelivery;

function continuity(overrides = {}) {
  return {
    saleId,
    saleVersion: saleJob.version,
    chainStatus: 'VALID',
    current: null,
    previous: [],
    evidenceClass: 'NONE',
    reconciliationRequired: false,
    availableAction: 'NONE',
    blockedReason: 'FEATURE_DISABLED',
    confirmationRequired: false,
    ...overrides,
  };
}

const INVALID_CHAIN_WARNING = 'Teslimat geçmişi doğrulanamıyor. Bağlı teslimat kayıtları tutarlı bir '
  + 'sıra oluşturmuyor; kayıtların yönetici tarafından incelenmesi gerekiyor.';
const RECONCILIATION_DECLARED = 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel '
  + 'teslimat beyanı bulunuyor. Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.';

/** Every case of the current (post-feature) surface. */
const cases = [
  {
    id: 'no-delivery',
    label: 'Sale without any delivery attempt',
    linkedDelivery: null,
    continuity: continuity(),
  },
  {
    id: 'one-completed',
    label: 'One completed delivery attempt',
    linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' },
    continuity: continuity({
      current: {
        attemptNumber: 1,
        id: 'delivery-1',
        version: 4,
        status: 'COMPLETED',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
      evidenceClass: 'DECLARED',
    }),
  },
  {
    id: 'three-attempts',
    label: 'Three attempts: two cancelled, one completed (history expanded)',
    linkedDelivery: { id: 'delivery-3', status: 'COMPLETED' },
    expandHistory: true,
    continuity: continuity({
      current: {
        attemptNumber: 3,
        id: 'delivery-3',
        version: 9,
        status: 'COMPLETED',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
      previous: [
        {
          attemptNumber: 1,
          id: 'delivery-1',
          status: 'CANCELLED',
          scheduledAt: '2026-12-08T09:00:00.000Z',
          reason: 'Araç arızası',
        },
        {
          attemptNumber: 2,
          id: 'delivery-2',
          status: 'CANCELLED',
          scheduledAt: '2026-12-10T09:00:00.000Z',
          reason: 'Müşteri yerinde bulunamadı',
        },
      ],
      evidenceClass: 'DECLARED',
    }),
  },
  {
    id: 'reconciliation',
    label: 'Cancelled attempt with a declared physical delivery',
    linkedDelivery: { id: 'delivery-1', status: 'CANCELLED' },
    warningCount: 1,
    reconciliation: true,
    continuity: continuity({
      current: {
        attemptNumber: 1,
        id: 'delivery-1',
        version: 5,
        status: 'CANCELLED',
        scheduledAt: '2026-12-10T09:00:00.000Z',
      },
      evidenceClass: 'DECLARED',
      reconciliationRequired: true,
    }),
  },
  {
    id: 'invalid-chain',
    label: 'Stored predecessor links do not form one trustworthy history',
    linkedDelivery: { id: 'delivery-1', status: 'CANCELLED' },
    warningCount: 1,
    chainStatus: 'INVALID',
    continuity: continuity({
      chainStatus: 'INVALID',
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      reconciliationRequired: true,
      blockedReason: 'RECONCILIATION',
    }),
  },
  {
    id: 'read-error',
    label: 'Continuity read failure with the linked-delivery fallback',
    linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' },
    continuityError: true,
    // The mocked retry answer; the first read fails on purpose.
    continuity: continuity({
      current: {
        attemptNumber: 1,
        id: 'delivery-1',
        version: 4,
        status: 'COMPLETED',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
      evidenceClass: 'DECLARED',
    }),
  },
  {
    id: 'staff-other-assignee',
    label: 'STAFF sale owner; the delivery is carried by someone else (id hidden)',
    role: 'STAFF',
    modes: ['390', '1440'],
    linkedDelivery: { id: null, status: 'IN_PROGRESS' },
    continuity: continuity({
      current: {
        attemptNumber: 1,
        id: null,
        version: null,
        status: 'IN_PROGRESS',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
      evidenceClass: 'STARTED',
    }),
  },
];

/**
 * Cases that exist before SALE-003.1B: the legacy "Bağlı teslimat" panel.
 * `three-attempts`, `reconciliation`, `invalid-chain` and `read-error` have no
 * pre-feature equivalent, so the baseline never claims them.
 */
const baselineCases = [
  cases.find((entry) => entry.id === 'no-delivery'),
  cases.find((entry) => entry.id === 'one-completed'),
  cases.find((entry) => entry.id === 'staff-other-assignee'),
];

/** The required evidence matrix (Connected Workflows UI gate). */
const modes = [
  { mode: '320', width: 320, height: 800 },
  { mode: '390', width: 390, height: 844 },
  { mode: '768', width: 768, height: 1024 },
  { mode: '1440', width: 1440, height: 900 },
  { mode: 'text-200', width: 390, height: 844, textScale: 200 },
  { mode: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4, reflow: true },
  { mode: 'reduced-motion', width: 390, height: 844, motion: 'reduce' },
];

const regressionModes = [
  { mode: '390', width: 390, height: 844 },
  { mode: '1440', width: 1440, height: 900 },
];

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };

const saleRow = {
  id: saleId,
  type: 'SALE',
  status: 'COMPLETED',
  version: saleJob.version,
  title: saleJob.title,
  priority: 'normal',
  dueDate: null,
  scheduledAt: null,
  scheduledEndsAt: null,
  engagementKind: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T11:00:00.000Z',
  staffCompletedAt: null,
  customer: { id: customerId, name: customer.name },
  contact: null,
  assignee: staff,
  deliveryItemCount: 0,
  allowedCommands: [],
};

const board = {
  columns: {
    NEW: { items: [], count: 0 },
    ACCEPTED: { items: [], count: 0 },
    IN_PROGRESS: { items: [], count: 0 },
    WAITING_APPROVAL: { items: [], count: 0 },
    REVISION_REQUESTED: { items: [], count: 0 },
  },
  closedCounts: { COMPLETED: 1, CANCELLED: 0 },
};

function gitValue(args) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const gitStatus = gitValue(['status', '--porcelain', '--', 'web', 'server']);
const sourceSha = process.env.SALE_003_1B_SOURCE ?? gitValue(['rev-parse', 'HEAD']);

const report = {
  mode: baselineMode ? 'baseline' : 'current',
  feature: 'SALE-003.1B read-only Teslimat section',
  fixedClock,
  timezone: 'Europe/Istanbul',
  locale: 'tr-TR',
  runner: 'web/scripts/sale-003-1b-delivery-continuity-capture.mjs',
  provenance: {
    sourceSha,
    sourceDirty: gitStatus.length > 0,
    gitStatus,
    browser: null,
    reflowMethod:
      'reflow-400-equivalent: 320x225 CSS viewport at deviceScaleFactor 4 — a calibrated '
      + 'CSS-viewport equivalent of 400% zoom, not real browser zoom',
    textScaleMethod: 'html { font-size: 200%; } injected after first paint',
    reducedMotionMethod: 'Playwright context prefers-reduced-motion: reduce',
  },
  roles: ['MANAGER', 'STAFF (staff-other-assignee only)'],
  mockedServices: [
    'auth', 'job detail', 'sale details', 'delivery continuity', 'job list', 'job board',
    'job attention lists', 'notifications', 'web push', 'realtime (EventSource disabled)',
  ],
  screenshots: [],
  measurements: [],
  keyboard: null,
  regression: [],
  limitations: [
    'Chromium emulation only: no physical device, no Safari/WebKit, no screen reader run.',
    'reflow-400-equivalent is a calibrated 320x225 CSS viewport at dpr 4, not real browser zoom.',
    'Text enlargement is html { font-size: 200%; }, not OS text scaling.',
    'Realtime is disabled (EventSource removed); the P2-01 refresh is covered by vitest.',
    'Screenshots are verified with geometry and ARIA snapshots; pixel-level visual inspection is a reviewer step.',
  ],
  failures: [],
};

const failures = report.failures;
function check(condition, message) {
  if (!condition) failures.push(message);
}

/**
 * API boundary. Every request must be declared; a non-GET request fails the
 * run except the shell's read-notification acknowledgement (no domain state).
 */
async function installApiRoutes(page, scenario, counters) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    const send = (json, status = 200) => route.fulfill({ json, status });

    if (method !== 'GET') {
      if (method === 'POST' && path === '/api/notifications/read-by-entity') {
        return send({ markedCount: 0 });
      }
      counters.mutations.push(method + ' ' + path);
      return send({ error: 'Write paths are not mocked in slice B evidence.' }, 500);
    }
    if (path === '/api/auth/me') return send({ user: scenario.user });
    if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
    if (path === '/api/web-push/status') {
      return send({ enabled: false, subscribed: false, vapidPublicKey: null });
    }
    if (path === jobPath) {
      const linkedDelivery = 'linkedDelivery' in scenario
        ? scenario.linkedDelivery
        : saleJob.linkedDelivery;
      return send({ ...saleJob, linkedDelivery });
    }
    if (path === jobPath + '/sale-details') return send(saleDetails);
    if (path === jobPath + '/delivery-continuity') {
      counters.continuityCalls += 1;
      // The read-error case fails every read until the runner opens the gate,
      // so a dev StrictMode double effect cannot turn the first failure into a
      // silent success. The keyboard reload pass opens the gate at the exact
      // moment the user would.
      if (scenario.continuityError && !counters.continuityOpen) {
        return send({ code: 'INTERNAL_ERROR', error: 'Teslimat sürekliliği alınamadı.' }, 500);
      }
      return send(scenario.continuity);
    }
    if (path === jobPath + '/sales') return send({ ...emptyPage, limit: 20 });
    if (path === jobPath + '/activity') return send({ ...emptyPage, limit: 50 });
    if (path === jobPath + '/notes') return send({ ...emptyPage, nextCursor: null });
    if (path === jobPath + '/overdue-incidents') return send(emptyPage);
    if (path === jobPath + '/follow-ups') return send({ ...emptyPage, limit: 100 });
    if (path === jobPath + '/delivery-items') return send({ items: [] });
    if (path === jobPath + '/submission-lateness') return send({ open: null });

    if (path === deliveryPath) return send(deliveryJob);
    if (path === deliveryPath + '/delivery-items') return send({ items: [] });
    if (path === deliveryPath + '/activity') return send({ ...emptyPage, limit: 50 });
    if (path === deliveryPath + '/notes') return send({ ...emptyPage, nextCursor: null });
    if (path === deliveryPath + '/overdue-incidents') return send(emptyPage);
    if (path === deliveryPath + '/follow-ups') return send({ ...emptyPage, limit: 100 });
    if (path === deliveryPath + '/submission-lateness') return send({ open: null });

    if (path === '/api/job-cards/board') return send(board);
    if (path === '/api/job-cards') {
      return send({ items: [saleRow], total: 1, limit: 25, offset: 0 });
    }
    if (path === '/api/job-cards/change-requests/open') return send(emptyPage);
    if (path === '/api/job-cards/assignment-offers/needs-action') return send(emptyPage);
    if (path === '/api/job-cards/pending-acceptance/past-start') return send(emptyPage);

    if (path === '/api/calendar/assignees') return send({ items: [] });
    if (path === '/api/staff') return send([staff]);
    if (path === '/api/customers') return send({ ...emptyPage, items: [customer], total: 1, limit: 20 });
    if (path === '/api/customers/' + customerId) return send(customer);

    counters.unexpected.push(method + ' ' + path);
    return send({ error: 'Unexpected test request' }, 404);
  });
}

async function openPage(browser, url, options) {
  const context = await browser.newContext({
    viewport: { width: options.width, height: options.height },
    deviceScaleFactor: options.dpr ?? 1,
    locale: report.locale,
    timezoneId: report.timezone,
    reducedMotion: options.motion ?? 'no-preference',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const counters = {
    unexpected: [], mutations: [], errors: [], continuityCalls: 0,
    continuityOpen: false,
  };
  const scenario = {
    user: options.user ?? manager,
    linkedDelivery: options.linkedDelivery,
    continuity: options.continuity,
    continuityError: options.continuityError === true,
  };
  page.on('pageerror', (error) => counters.errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
  });
  await page.clock.setFixedTime(new Date(fixedClock));
  await installApiRoutes(page, scenario, counters);
  await page.goto(url + options.path);
  if (options.textScale) {
    await page.addStyleTag({ content: `html { font-size: ${options.textScale}%; }` });
  }
  return { page, context, counters };
}

function sectionSelector(scenario) {
  if (baselineMode) return '[data-sale-delivery-link="true"]';
  if (scenario.continuityError) return '[data-sale-delivery-section="error"]';
  return '[data-sale-delivery-section="ready"]';
}

async function openSale(browser, url, entry, variant) {
  const opened = await openPage(browser, url, {
    ...variant,
    path: '/jobs/' + saleId,
    user: entry.role === 'STAFF' ? staffUser : manager,
    linkedDelivery: entry.linkedDelivery,
    continuity: entry.continuity,
    continuityError: entry.continuityError === true,
  });
  const { page } = opened;
  await page.locator('[data-job-detail="true"]').waitFor();
  await page.locator(sectionSelector(entry)).waitFor();
  if (entry.expandHistory) {
    await page.locator('[data-delivery-history="true"] summary').click();
  }
  await page.evaluate(() => document.fonts.ready);
  return opened;
}

/**
 * Section geometry. `interactive` carries every link, summary and button; the
 * overflow offender list is computed for the section and all of its children.
 */
async function measureSection(page, selector) {
  return page.evaluate((sectionSelectorValue) => {
    const section = document.querySelector(sectionSelectorValue);
    const box = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Math.round(rect.left * 100) / 100,
        right: Math.round(rect.right * 100) / 100,
        top: Math.round(rect.top * 100) / 100,
        bottom: Math.round(rect.bottom * 100) / 100,
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      };
    };
    if (!section) {
      return { present: false, viewport: [window.innerWidth, window.innerHeight] };
    }
    const style = (element) => getComputedStyle(element);
    const interactive = [...section.querySelectorAll('a, summary, button')].map((element) => {
      const rect = element.getBoundingClientRect();
      const computed = style(element);
      return {
        tag: element.tagName,
        text: (element.textContent ?? '').trim().slice(0, 80),
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
        display: computed.display,
        /** Pre-feature legacy panel renders the delivery link as inline text. */
        inlineTextLink: element.tagName === 'A' && computed.display === 'inline',
      };
    });
    const buttons = [...section.querySelectorAll('button')].map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        label: (button.textContent ?? '').trim(),
        disabled: button.disabled,
        ariaDisabled: button.getAttribute('aria-disabled'),
        ariaDescribedBy: button.getAttribute('aria-describedby'),
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      };
    });
    const offenders = [];
    for (const element of [section, ...section.querySelectorAll('*')]) {
      if (element.scrollWidth > element.clientWidth + 1) {
        offenders.push({
          tag: element.tagName,
          className: typeof element.className === 'string' ? element.className : '',
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        });
      }
    }
    // Smallest body line proves the 200% text check covers the whole section,
    // not only one lucky paragraph.
    const bodyLines = [...section.querySelectorAll('p, li, summary, button')]
      .filter((element) => (element.textContent ?? '').trim().length > 0);
    const fontSizes = bodyLines.map((element) => parseFloat(style(element).fontSize));
    const sectionRect = section.getBoundingClientRect();
    return {
      present: true,
      viewport: [window.innerWidth, window.innerHeight],
      documentWidth: document.documentElement.scrollWidth,
      documentHeight: document.documentElement.scrollHeight,
      rootFontSize: style(document.documentElement).fontSize,
      bodyFontSize: fontSizes.length > 0 ? Math.min(...fontSizes) : null,
      motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      sectionTag: section.tagName,
      sectionBox: box(section),
      sectionInViewportWidth: sectionRect.left >= -1 && sectionRect.right <= window.innerWidth + 1,
      sectionOverflow: section.scrollWidth > section.clientWidth + 1,
      overflowOffenders: offenders,
      headingText: section.querySelector('h2, h3')?.textContent?.trim() ?? null,
      headingLevel: section.querySelector('h2, h3')?.tagName ?? null,
      headingTabIndex: section.querySelector('h2, h3')?.getAttribute('tabindex') ?? null,
      chainStatus: section.getAttribute('data-delivery-chain'),
      state: section.getAttribute('data-sale-delivery-section'),
      warningCount: section.querySelectorAll('.sale-delivery-warning').length,
      warningText: section.querySelector('.sale-delivery-warning')?.textContent?.trim() ?? null,
      errorText: section.querySelector('.sale-delivery-error')?.textContent?.trim() ?? null,
      errorRole: section.querySelector('.sale-delivery-error')?.getAttribute('role') ?? null,
      historyOpen: section.querySelector('details')?.open ?? null,
      historyRowCount: section.querySelectorAll('.sale-delivery-history-row').length,
      historyRows: [...section.querySelectorAll('.sale-delivery-history-row')]
        .map((row) => (row.textContent ?? '').replace(/\s+/g, ' ').trim()),
      hasAttemptNumbering: /\d+\.\s*(teslimat\s*)?deneme/i.test(section.textContent ?? ''),
      hasHistoryDisclosure: /Önceki denemeler/.test(section.textContent ?? ''),
      sectionText: (section.textContent ?? '').replace(/\s+/g, ' ').trim(),
      interactive,
      buttons,
    };
  }, selector);
}

async function reflowProbe(page, selector) {
  await page.locator(selector).scrollIntoViewIfNeeded();
  return page.evaluate((sectionSelectorValue) => {
    const section = document.querySelector(sectionSelectorValue);
    if (!section) return { reachable: false };
    const rect = section.getBoundingClientRect();
    const visibleTop = Math.max(rect.top, 0);
    const visibleBottom = Math.min(rect.bottom, window.innerHeight);
    return {
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      visibleHeight: Math.round((visibleBottom - visibleTop) * 100) / 100,
      sectionHeight: Math.round(rect.height * 100) / 100,
      reachable: visibleBottom - visibleTop > 0,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  }, selector);
}

/** Shared geometry checks for a captured section. */
function assertSectionGeometry(name, metrics, variant) {
  check(metrics.present, `${name}: delivery section not rendered`);
  if (!metrics.present) return;
  check(metrics.sectionTag === 'SECTION', `${name}: delivery root is not a <section>`);
  check(metrics.sectionInViewportWidth, `${name}: delivery section exceeds the viewport width`);
  check(metrics.documentWidth <= variant.width + 1,
    `${name}: page horizontal overflow (${metrics.documentWidth} > ${variant.width})`);
  check(metrics.sectionOverflow !== true, `${name}: delivery section horizontal overflow`);
  check(metrics.overflowOffenders.length === 0,
    `${name}: clipped content inside the section (${JSON.stringify(metrics.overflowOffenders)})`);
  check(metrics.headingText === 'Teslimat' || metrics.headingText === 'Bağlı teslimat',
    `${name}: unexpected heading "${metrics.headingText}"`);
}

/** Interactive-target checks; baseline records the pre-feature inline link. */
function assertTargets(name, metrics, { baseline }) {
  const below = metrics.interactive.filter((entry) => entry.width < 44 || entry.height < 44);
  const inlineFindings = below.filter((entry) => entry.inlineTextLink);
  const violations = below.filter((entry) => !entry.inlineTextLink);
  for (const entry of violations) {
    check(false, `${name}: target below 44x44 (${entry.tag} "${entry.text}" ${entry.width}x${entry.height})`);
  }
  if (baseline && inlineFindings.length > 0) {
    report.baselineTargetFindings ??= [];
    report.baselineTargetFindings.push({
      name,
      note: 'pre-feature inline text link below 44x44 (current section renders it as a 44px control)',
      targets: inlineFindings,
    });
  } else {
    for (const entry of inlineFindings) {
      check(false, `${name}: target below 44x44 (${entry.tag} "${entry.text}" ${entry.width}x${entry.height})`);
    }
  }
}

async function captureCase(browser, url, entry, variant) {
  const test = await openSale(browser, url, entry, variant);
  const { page, context, counters } = test;
  const selector = sectionSelector(entry);
  const metrics = await measureSection(page, selector);
  const reflow = variant.reflow ? await reflowProbe(page, selector) : null;
  const name = `${entry.id}-${variant.mode}`;
  const aria = await page.locator(selector).ariaSnapshot();

  await page.locator(selector).scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(evidence, name + '.png'), fullPage: true, animations: 'disabled' });

  assertSectionGeometry(name, metrics, variant);
  if (metrics.present) {
    assertTargets(name, metrics, { baseline: baselineMode });
    if (!baselineMode) {
      check(metrics.headingLevel === 'H2', `${name}: heading is ${metrics.headingLevel}`);
      check(aria.includes('heading "Teslimat" [level=2]'),
        `${name}: accessible level-2 heading missing`);
      check(metrics.state === (entry.continuityError ? 'error' : 'ready'),
        `${name}: unexpected section state ${metrics.state}`);
      check(counters.continuityCalls >= 1, `${name}: continuity endpoint was never read`);
    }
    if (variant.textScale) {
      check(parseFloat(metrics.rootFontSize) >= 30, `${name}: 200% text scale not applied`);
      check(metrics.bodyFontSize !== null && metrics.bodyFontSize >= 26,
        `${name}: body text stays at ${metrics.bodyFontSize}px at 200% text`);
    }
    if (variant.motion === 'reduce') {
      check(metrics.motion === true, `${name}: reduced motion not applied`);
    }
    if (reflow) {
      check(reflow.scrollX === 0, `${name}: horizontal scroll at the reflow probe (${reflow.scrollX})`);
      check(reflow.documentWidth <= reflow.viewportWidth + 1,
        `${name}: reflow document overflow (${reflow.documentWidth} > ${reflow.viewportWidth})`);
      check(reflow.reachable, `${name}: section not reachable by vertical scroll`);
    }
  }

  if (!baselineMode) {
    if (entry.continuityError) {
      check(metrics.errorRole === 'status', `${name}: error line is not a polite status`);
      check(metrics.errorText === 'Teslimat geçmişi yüklenemedi. Bağlı teslimat özeti aşağıda; '
        + 'yeniden deneyebilirsiniz.', `${name}: error line text mismatch (${metrics.errorText})`);
      check(metrics.buttons.length === 1, `${name}: expected exactly one reload button`);
      const button = metrics.buttons[0];
      check(button?.label === 'Yeniden yükle', `${name}: reload button label ${button?.label}`);
      check(button?.disabled === false, `${name}: reload button is disabled`);
      check(aria.includes('button "Yeniden yükle"'), `${name}: accessible reload button missing`);
    } else {
      // SALE-003.1C: the only action a read-only continuity case may render is
      // the disabled reconciliation button. Every other blocked reason and the
      // STAFF answer render no button at all.
      if (entry.chainStatus === 'INVALID') {
        check(metrics.buttons.length === 1,
          `${name}: expected the disabled reconciliation button (${JSON.stringify(metrics.buttons)})`);
        const action = metrics.buttons[0];
        check(action?.label === 'Yeni teslimat denemesi oluştur',
          `${name}: reconciliation button label ${action?.label}`);
        check(action?.disabled === false,
          `${name}: reconciliation button is natively disabled instead of aria-disabled`);
        check(action?.ariaDisabled === 'true', `${name}: reconciliation button is not aria-disabled`);
        check(typeof action?.ariaDescribedBy === 'string' && action.ariaDescribedBy.length > 0,
          `${name}: reconciliation button has no associated description`);
      } else {
        check(metrics.buttons.length === 0,
          `${name}: write or disabled buttons rendered in a read-only continuity case (${JSON.stringify(metrics.buttons)})`);
      }
    }
    if (entry.warningCount !== undefined) {
      check(metrics.warningCount === entry.warningCount,
        `${name}: expected exactly ${entry.warningCount} warning, found ${metrics.warningCount}`);
    } else {
      check(metrics.warningCount === 0, `${name}: unexpected warning`);
    }
    if (entry.reconciliation) {
      check(metrics.warningText === RECONCILIATION_DECLARED,
        `${name}: reconciliation warning text mismatch`);
    }
    if (entry.chainStatus === 'INVALID') {
      check(metrics.chainStatus === 'invalid', `${name}: data-delivery-chain is not "invalid"`);
      check(metrics.warningText === INVALID_CHAIN_WARNING, `${name}: invalid-chain warning text mismatch`);
      check(metrics.historyOpen === null, `${name}: invalid chain rendered a history disclosure`);
      check(metrics.hasHistoryDisclosure === false, `${name}: invalid chain rendered "Önceki denemeler"`);
      check(metrics.hasAttemptNumbering === false, `${name}: invalid chain numbered an attempt`);
      check(metrics.sectionText.includes('Teslim işini aç'),
        `${name}: invalid chain hid the legacy delivery link`);
    }
    if (entry.expandHistory) {
      check(metrics.historyOpen === true, `${name}: history did not expand`);
      check(metrics.historyRowCount === 2, `${name}: expected two previous attempts`);
    }
    check(counters.unexpected.length === 0,
      `${name}: unexpected requests ${counters.unexpected.join(', ')}`);
    check(counters.mutations.length === 0,
      `${name}: unexpected mutations ${counters.mutations.join(', ')}`);
    check(counters.errors.length === 0, `${name}: page errors ${counters.errors.join(', ')}`);
  } else {
    check(counters.unexpected.length === 0,
      `${name}: unexpected requests ${counters.unexpected.join(', ')}`);
    check(counters.mutations.length === 0,
      `${name}: unexpected mutations ${counters.mutations.join(', ')}`);
    check(counters.errors.length === 0, `${name}: page errors ${counters.errors.join(', ')}`);
    check(counters.continuityCalls === 0,
      `${name}: the baseline surface must not call the continuity endpoint`);
  }

  report.screenshots.push(name + '.png');
  report.measurements.push({
    case: entry.id,
    label: entry.label,
    mode: variant.mode,
    width: variant.width,
    height: variant.height,
    dpr: variant.dpr ?? 1,
    textScale: variant.textScale ?? 100,
    motionPreference: variant.motion ?? 'no-preference',
    screenshot: name + '.png',
    continuityReads: counters.continuityCalls,
    ariaSnapshot: aria,
    reflow,
    ...metrics,
  });
  await context.close();
}

/**
 * Keyboard acceptance at 390x844. Focus walks with real Tab presses from the
 * page start; the summary must show a visible indicator and expand on Enter.
 */
async function keyboardSummaryPass(browser, url) {
  const entry = cases.find((item) => item.id === 'three-attempts');
  // The disclosure must start collapsed so Enter is the only thing that opens it.
  const test = await openSale(
    browser,
    url,
    { ...entry, expandHistory: false },
    { mode: '390', width: 390, height: 844 },
  );
  const { page, context, counters } = test;
  const result = {
    viewport: [390, 844],
    tabsToLink: null,
    tabsLinkToSummary: null,
    focusIndicator: null,
    expandedByEnter: null,
    screenshot: 'keyboard-summary-focus-390.png',
  };

  let linkAt = null;
  for (let index = 1; index <= 400; index += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element) return null;
      const computed = getComputedStyle(element);
      return {
        tag: element.tagName,
        href: element.getAttribute('href'),
        className: typeof element.className === 'string' ? element.className : '',
        outlineStyle: computed.outlineStyle,
        outlineWidth: computed.outlineWidth,
        boxShadow: computed.boxShadow,
      };
    });
    if (linkAt === null && focused?.href === '/jobs/delivery-3') linkAt = index;
    if (linkAt !== null && focused?.tag === 'SUMMARY') {
      result.tabsToLink = linkAt;
      result.tabsLinkToSummary = index - linkAt;
      result.focusIndicator = {
        outlineStyle: focused.outlineStyle,
        outlineWidth: focused.outlineWidth,
        boxShadow: focused.boxShadow,
      };
      await page.screenshot({
        path: resolve(evidence, 'keyboard-summary-focus-390.png'),
        fullPage: true,
        animations: 'disabled',
      });
      await page.keyboard.press('Enter');
      result.expandedByEnter = await page.evaluate(
        () => document.querySelector('[data-delivery-history="true"]')?.open === true,
      );
      break;
    }
  }

  check(result.tabsToLink !== null, 'keyboard: Tab never reached "Teslim işini aç"');
  check(result.tabsLinkToSummary === 1,
    `keyboard: Tab from the delivery link to the summary took ${result.tabsLinkToSummary} presses`);
  check(result.focusIndicator !== null
    && (result.focusIndicator.outlineStyle !== 'none' || result.focusIndicator.boxShadow !== 'none')
    && (parseFloat(result.focusIndicator.outlineWidth ?? '0') > 0
      || result.focusIndicator.boxShadow !== 'none'),
  `keyboard: summary focus indicator missing (${JSON.stringify(result.focusIndicator)})`);
  check(result.expandedByEnter === true, 'keyboard: Enter did not expand the history summary');
  check(counters.unexpected.length === 0,
    `keyboard summary: unexpected requests ${counters.unexpected.join(', ')}`);
  await context.close();
  return result;
}

/**
 * Keyboard reload at 390x844: the first continuity read fails, Tab reaches
 * "Yeniden yükle", Enter triggers exactly one new read and focus lands on the
 * "Teslimat" heading once the mocked success renders.
 */
async function keyboardReloadPass(browser, url) {
  const entry = cases.find((item) => item.id === 'read-error');
  const test = await openSale(browser, url, entry, { mode: '390', width: 390, height: 844 });
  const { page, context, counters } = test;
  const result = {
    viewport: [390, 844],
    tabsToReload: null,
    focusIndicator: null,
    continuityReadsBefore: counters.continuityCalls,
    continuityReadsAfter: null,
    focusAfterSuccess: null,
    screenshot: 'keyboard-reload-focus-390.png',
  };

  let reached = false;
  for (let index = 1; index <= 400; index += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element) return null;
      const computed = getComputedStyle(element);
      return {
        tag: element.tagName,
        text: (element.textContent ?? '').trim(),
        outlineStyle: computed.outlineStyle,
        outlineWidth: computed.outlineWidth,
        boxShadow: computed.boxShadow,
      };
    });
    if (focused?.tag === 'BUTTON' && focused.text === 'Yeniden yükle') {
      result.tabsToReload = index;
      result.focusIndicator = {
        outlineStyle: focused.outlineStyle,
        outlineWidth: focused.outlineWidth,
        boxShadow: focused.boxShadow,
      };
      reached = true;
      break;
    }
  }
  check(reached, 'keyboard reload: Tab never reached "Yeniden yükle"');

  if (reached) {
    // The user's activation is what makes the retry read succeed.
    counters.continuityOpen = true;
    const before = counters.continuityCalls;
    await page.keyboard.press('Enter');
    await page.locator('[data-sale-delivery-section="ready"]').waitFor();
    result.continuityReadsAfter = counters.continuityCalls;
    check(counters.continuityCalls === before + 1,
      `keyboard reload: expected exactly one new continuity read, got ${counters.continuityCalls - before}`);
    result.focusAfterSuccess = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element) return null;
      return {
        tag: element.tagName,
        text: (element.textContent ?? '').trim(),
        insideSection: Boolean(element.closest('[data-sale-delivery-section]')),
      };
    });
    check(result.focusAfterSuccess?.tag === 'H2'
      && result.focusAfterSuccess?.text === 'Teslimat',
    `keyboard reload: focus did not move to the heading (${JSON.stringify(result.focusAfterSuccess)})`);
    await page.screenshot({
      path: resolve(evidence, 'keyboard-reload-focus-390.png'),
      fullPage: true,
      animations: 'disabled',
    });
  }
  check(counters.unexpected.length === 0,
    `keyboard reload: unexpected requests ${counters.unexpected.join(', ')}`);
  await context.close();
  return result;
}

/** Jobs panel regression: the jobs list route with the fictional sale row. */
async function captureJobsPanel(browser, url, variant) {
  const test = await openPage(browser, url, {
    ...variant,
    path: '/jobs',
    user: manager,
  });
  const { page, context, counters } = test;
  await page.locator('[data-job-list-card="true"]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const name = `jobs-panel-${variant.mode}`;
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    rowCount: document.querySelectorAll('[data-job-list-card="true"]').length,
    rowText: (document.querySelector('[data-job-list-card="true"]')?.textContent ?? '')
      .replace(/\s+/g, ' ').trim(),
  }));
  await page.screenshot({ path: resolve(evidence, name + '.png'), fullPage: true, animations: 'disabled' });
  check(metrics.rowCount >= 1, `${name}: fictional sale row missing`);
  check(metrics.documentWidth <= variant.width + 1,
    `${name}: page horizontal overflow (${metrics.documentWidth})`);
  check(counters.unexpected.length === 0, `${name}: unexpected requests ${counters.unexpected.join(', ')}`);
  check(counters.errors.length === 0, `${name}: page errors ${counters.errors.join(', ')}`);
  report.screenshots.push(name + '.png');
  report.regression.push({ case: 'jobs-panel', mode: variant.mode, screenshot: name + '.png', ...metrics });
  await context.close();
}

/** PRODUCT_DELIVERY detail regression: the "Satış kaydını aç" provenance line. */
async function captureDeliveryDetail(browser, url, variant) {
  const test = await openPage(browser, url, {
    ...variant,
    path: '/jobs/' + deliveryId,
    user: manager,
  });
  const { page, context, counters } = test;
  await page.locator('[data-job-detail="true"]').waitFor();
  await page.locator('[data-delivery-provenance="true"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const name = `delivery-detail-${variant.mode}`;
  const metrics = await page.evaluate(() => ({
    documentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    provenanceText: (document.querySelector('[data-delivery-provenance="true"]')?.textContent ?? '')
      .replace(/\s+/g, ' ').trim(),
    provenanceHref: document.querySelector('[data-delivery-provenance="true"] a')?.getAttribute('href')
      ?? null,
    saleDeliverySection: document.querySelectorAll('[data-sale-delivery-section]').length,
  }));
  await page.screenshot({ path: resolve(evidence, name + '.png'), fullPage: true, animations: 'disabled' });
  check(metrics.provenanceText.includes('Satış kaydından oluşturuldu'),
    `${name}: provenance line missing`);
  check(metrics.provenanceHref === '/jobs/' + saleId, `${name}: provenance link ${metrics.provenanceHref}`);
  check(metrics.documentWidth <= variant.width + 1,
    `${name}: page horizontal overflow (${metrics.documentWidth})`);
  check(counters.unexpected.length === 0, `${name}: unexpected requests ${counters.unexpected.join(', ')}`);
  check(counters.errors.length === 0, `${name}: page errors ${counters.errors.join(', ')}`);
  report.screenshots.push(name + '.png');
  report.regression.push({ case: 'delivery-detail', mode: variant.mode, screenshot: name + '.png', ...metrics });
  await context.close();
}

const viteAllowDirs = [repoRoot];
const webNodeModules = resolve(scriptDir, '../node_modules');
if (existsSync(webNodeModules)) viteAllowDirs.push(realpathSync(webNodeModules));

const vite = await createServer({
  server: { host: '127.0.0.1', port: 0, fs: { allow: viteAllowDirs } },
  logLevel: 'error',
});
let browser;
try {
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  browser = await chromium.launch();
  report.provenance.browser = browser.version();

  if (baselineMode) {
    for (const entry of baselineCases) {
      for (const variant of regressionModes) {
        await captureCase(browser, url, entry, variant);
      }
    }
  } else {
    for (const entry of cases) {
      for (const variant of modes) {
        if (entry.modes && !entry.modes.includes(variant.mode)) continue;
        await captureCase(browser, url, entry, variant);
      }
    }
    report.keyboard = {
      summary: await keyboardSummaryPass(browser, url),
      reload: await keyboardReloadPass(browser, url),
    };
  }

  for (const variant of regressionModes) {
    await captureJobsPanel(browser, url, variant);
    await captureDeliveryDetail(browser, url, variant);
  }
} finally {
  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await vite.close();
}

assert.deepEqual(failures, [], 'SALE-003.1B delivery continuity evidence failures:\n' + failures.join('\n'));
