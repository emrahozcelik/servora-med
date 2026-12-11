/**
 * SALE-003.1C / UI-003 rendered evidence for the manager's delivery-attempt
 * action on the SALE "Teslimat" section.
 *
 * Real entry (index.html → src/main.tsx, AppShell, production CSS,
 * ServoraAntProvider), deterministic synthetic dental data and a mocked API
 * boundary that fails on any request the script did not declare. Only the
 * delivery-attempt POST is mocked as a write; every other non-GET fails.
 *
 * Run from web/:
 *   FLEET_EVIDENCE_DIR=/absolute/output node scripts/sale-003-1c-delivery-attempt-capture.mjs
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
const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/sale-003-1c-delivery-attempt');
mkdirSync(evidence, { recursive: true });

const fixedClock = '2026-12-15T10:00:00.000Z';
const saleId = '11111111-1111-4111-8111-111111111111';
const deliveryId = '22222222-2222-4222-8222-222222222222';
const customerId = '55555555-5555-4555-8555-555555555555';
const staffId = '33333333-3333-4333-8333-333333333333';
const jobPath = '/api/job-cards/' + saleId;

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
  linkedDelivery: null,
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

function continuity(overrides = {}) {
  return {
    saleId,
    saleVersion: 7,
    chainStatus: 'VALID',
    current: null,
    previous: [],
    evidenceClass: 'NONE',
    reconciliationRequired: false,
    availableAction: 'NONE',
    blockedReason: null,
    confirmationRequired: false,
    ...overrides,
  };
}

const cancelledCurrent = {
  attemptNumber: 1,
  id: 'delivery-1',
  version: 4,
  status: 'CANCELLED',
  scheduledAt: '2026-12-10T09:00:00.000Z',
};

const RECONCILIATION_WARNING = 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel '
  + 'teslimat beyanı bulunuyor. Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.';
const CONFIRMATION_TEXT = 'Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.';
const CONFIRMATION_INFO = 'Önceki teslimata başlanmış · Teslim edilmiş ürün kaydı bulunmuyor';

/** MANAGER cases. Drawer cases run every required mode; the rest 390/1440. */
const cases = [
  {
    id: 'open-first',
    label: 'First late delivery: the primary "Teslimat oluştur" action',
    continuity: continuity({ availableAction: 'OPEN_FIRST' }),
    modes: ['390', '1440'],
  },
  {
    id: 'drawer-first',
    label: 'Open-first drawer with the sale items prefilled',
    continuity: continuity({ availableAction: 'OPEN_FIRST' }),
    openDrawer: true,
    drawer: true,
  },
  {
    id: 'replacement-confirmation',
    label: 'Class-2 replacement: reason, confirmation unchecked, submit disabled',
    continuity: continuity({
      current: cancelledCurrent,
      evidenceClass: 'STARTED',
      availableAction: 'OPEN_REPLACEMENT',
      confirmationRequired: true,
    }),
    openDrawer: true,
    drawer: true,
    fillReason: 'Müşteri yerinde bulunamadı',
    expectSubmitDisabled: true,
  },
  {
    id: 'replacement-confirmation-actions',
    label: 'Class-2 footer at 200%: the gating checkbox directly above the disabled submit',
    continuity: continuity({
      current: cancelledCurrent,
      evidenceClass: 'STARTED',
      availableAction: 'OPEN_REPLACEMENT',
      confirmationRequired: true,
    }),
    openDrawer: true,
    drawer: true,
    fillReason: 'Müşteri yerinde bulunamadı',
    expectSubmitDisabled: true,
    focusActions: true,
    modes: ['text-200'],
  },
  {
    id: 'reconciliation-disabled',
    label: 'Reconciliation: disabled replacement action with the warning as reason',
    continuity: continuity({
      current: cancelledCurrent,
      evidenceClass: 'DECLARED',
      reconciliationRequired: true,
      availableAction: 'NONE',
      blockedReason: 'RECONCILIATION',
    }),
    modes: ['390', '1440'],
  },
  {
    id: 'receipt',
    label: 'Successful commit: page receipt after the mocked 201',
    continuity: continuity({ availableAction: 'OPEN_FIRST' }),
    openDrawer: true,
    drawer: true,
    postOutcome: 'success',
    modes: ['390', '1440'],
  },
  {
    id: 'conflict',
    label: '409 VERSION_CONFLICT: input kept, one message in the drawer',
    continuity: continuity({ availableAction: 'OPEN_FIRST' }),
    openDrawer: true,
    drawer: true,
    postOutcome: 'conflict',
    fillNote: 'Kapıda bırakıldı',
    modes: ['390', '1440'],
  },
  {
    id: 'past-start-ack',
    label: '409 PAST_START_ACKNOWLEDGEMENT_REQUIRED: acknowledgement controls, planned time focused',
    continuity: continuity({ availableAction: 'OPEN_FIRST' }),
    openDrawer: true,
    drawer: true,
    postOutcome: 'past-start',
    modes: ['390', '1440'],
  },
];

const modes = [
  { mode: '320', width: 320, height: 800 },
  { mode: '390', width: 390, height: 844 },
  { mode: '768', width: 768, height: 1024 },
  { mode: '1440', width: 1440, height: 900 },
  { mode: 'text-200', width: 390, height: 844, textScale: 200 },
  { mode: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4, reflow: true },
  { mode: 'reduced-motion', width: 390, height: 844, motion: 'reduce' },
];

function gitValue(args) {
  try {
    return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const gitStatus = gitValue(['status', '--porcelain', '--', 'web', 'server']);
const sourceSha = process.env.SALE_003_1C_SOURCE ?? gitValue(['rev-parse', 'HEAD']);

const report = {
  feature: 'SALE-003.1C delivery-attempt action on the SALE Teslimat section',
  fixedClock,
  timezone: 'Europe/Istanbul',
  locale: 'tr-TR',
  runner: 'web/scripts/sale-003-1c-delivery-attempt-capture.mjs',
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
  roles: ['MANAGER'],
  mockedServices: [
    'auth', 'job detail', 'sale details', 'delivery continuity', 'staff list', 'product search',
    'job list', 'job board', 'job attention lists', 'notifications', 'web push',
    'realtime (EventSource disabled)', 'POST delivery-attempts (the only mocked write)',
  ],
  screenshots: [],
  measurements: [],
  keyboard: null,
  limitations: [
    'Chromium emulation only: no physical device, no Safari/WebKit, no screen reader run.',
    'reflow-400-equivalent is a calibrated 320x225 CSS viewport at dpr 4, not real browser zoom.',
    'Text enlargement is html { font-size: 200%; }, not OS text scaling.',
    'Realtime is disabled (EventSource removed); the receipt read is the canonical reload.',
    'Screenshots are verified with geometry and ARIA snapshots; pixel-level visual inspection is a reviewer step.',
    'The 409 and 201 answers are mocked at the API boundary; this proves rendered UI behavior only.',
  ],
  failures: [],
};

const failures = report.failures;
function check(condition, message) {
  if (!condition) failures.push(message);
}

/**
 * API boundary. Only the delivery-attempt POST is a declared write; every other
 * non-GET fails the run.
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
      if (method === 'POST' && path === jobPath + '/delivery-attempts') {
        const body = request.postDataJSON();
        counters.posts.push(body);
        if (scenario.postOutcome === 'success') {
          // The command moved the sale version and opened a live attempt.
          counters.server.job = {
            ...counters.server.job,
            version: 8,
            linkedDelivery: { id: 'delivery-2', status: 'NEW' },
          };
          counters.server.saleDetails = {
            ...counters.server.saleDetails,
            jobCardVersion: 8,
          };
          counters.server.continuity = continuity({
            saleVersion: 8,
            current: {
              attemptNumber: 1,
              id: 'delivery-2',
              version: 1,
              status: 'NEW',
              scheduledAt: '2026-12-16T10:30:00.000Z',
            },
            availableAction: 'NONE',
            blockedReason: 'LIVE_ATTEMPT',
          });
          return send({
            saleId,
            saleVersion: 8,
            deliveryId: 'delivery-2',
            deliveryVersion: 1,
            attemptNumber: 1,
          }, 201);
        }
        if (scenario.postOutcome === 'past-start') {
          // The planned time is in the past: the server asks for the
          // acknowledgement before it will open the delivery.
          return send({
            code: 'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
            error: 'Planlanan başlangıç geçti; müşteri onayı veya bekleme açıklaması zorunludur.',
            details: { fieldErrors: { 'delivery.scheduledAt': 'Planlanan başlangıç geçti.' } },
          }, 409);
        }
        return send({ code: 'VERSION_CONFLICT', error: 'Satış başka bir işlem tarafından güncellendi.' }, 409);
      }
      counters.mutations.push(method + ' ' + path);
      return send({ error: 'Unexpected write path.' }, 500);
    }

    if (path === '/api/auth/me') return send({ user: scenario.user });
    if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
    if (path === '/api/web-push/status') {
      return send({ enabled: false, subscribed: false, vapidPublicKey: null });
    }
    if (path === jobPath) return send(counters.server.job);
    if (path === jobPath + '/sale-details') return send(counters.server.saleDetails);
    if (path === jobPath + '/delivery-continuity') {
      counters.continuityCalls += 1;
      return send(counters.server.continuity);
    }
    if (path === jobPath + '/sales') return send({ ...emptyPage, limit: 20 });
    if (path === jobPath + '/activity') return send({ ...emptyPage, limit: 50 });
    if (path === jobPath + '/notes') return send({ ...emptyPage, nextCursor: null });
    if (path === jobPath + '/overdue-incidents') return send(emptyPage);
    if (path === jobPath + '/follow-ups') return send({ ...emptyPage, limit: 100 });
    if (path === jobPath + '/delivery-items') return send({ items: [] });
    if (path === jobPath + '/submission-lateness') return send({ open: null });

    if (path === '/api/job-cards/board') return send(board);
    if (path === '/api/job-cards') return send({ items: [saleRow], total: 1, limit: 25, offset: 0 });
    if (path === '/api/job-cards/change-requests/open') return send(emptyPage);
    if (path === '/api/job-cards/assignment-offers/needs-action') return send(emptyPage);
    if (path === '/api/job-cards/pending-acceptance/past-start') return send(emptyPage);

    if (path === '/api/calendar/assignees') return send({ items: [] });
    if (path === '/api/staff') {
      return send([{
        id: 'profile-' + staffId,
        user: {
          id: staffId, organizationId: manager.organizationId, name: staff.name,
          email: 'ayse@example.invalid', role: 'STAFF', mustChangePassword: false,
          isActive: true, version: 1, lastLoginAt: null,
          createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
        },
        title: null, phone: null, region: null, managerUserId: null, managerName: null,
        version: 1,
        counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
      }]);
    }
    if (path === '/api/products') {
      return send({ items: [], total: 0, limit: 25, offset: 0 });
    }
    if (path === '/api/customers') return send({ ...emptyPage, items: [customer], total: 1, limit: 20 });
    if (path === '/api/customers/' + customerId) return send(customer);

    counters.unexpected.push(method + ' ' + path);
    return send({ error: 'Unexpected test request' }, 404);
  });
}

async function openScenario(browser, url, entry, variant) {
  const context = await browser.newContext({
    viewport: { width: variant.width, height: variant.height },
    deviceScaleFactor: variant.dpr ?? 1,
    locale: report.locale,
    timezoneId: report.timezone,
    reducedMotion: variant.motion ?? 'no-preference',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const counters = {
    unexpected: [], mutations: [], errors: [], posts: [], continuityCalls: 0,
    server: {
      job: { ...saleJob },
      saleDetails: { ...saleDetails },
      continuity: entry.continuity,
    },
  };
  page.on('pageerror', (error) => counters.errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
  });
  await page.clock.setFixedTime(new Date(fixedClock));
  await installApiRoutes(page, {
    user: manager,
    postOutcome: entry.postOutcome ?? null,
  }, counters);
  await page.goto(url + '/jobs/' + saleId);
  await page.locator('[data-job-detail="true"]').waitFor();
  await page.locator('[data-sale-delivery-section="ready"]').waitFor();
  if (variant.textScale) {
    await page.addStyleTag({ content: `html { font-size: ${variant.textScale}%; }` });
  }
  await page.evaluate(() => document.fonts.ready);
  return { page, context, counters };
}

function actionButton(page) {
  return page.locator('[data-sale-delivery-section="ready"] .sale-delivery-action');
}

async function openDrawer(page) {
  await actionButton(page).click();
  await page.locator('[data-sale-delivery-attempt-form="true"]').waitFor();
  // The assignee list is an independent read; the prefill check must see it.
  await page.locator('[data-sale-delivery-attempt-form="true"] select option[value="' + staffId + '"]')
    .waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
}

async function submitDrawer(page) {
  await page.locator('[data-sale-delivery-attempt-form="true"] button[type="submit"]').click();
}

/** Geometry, targets and typography of the open drawer. */
async function measureDrawer(page) {
  return page.evaluate(() => {
    const drawer = document.querySelector('.form-drawer');
    const form = document.querySelector('[data-sale-delivery-attempt-form="true"]');
    const box = (element) => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: Math.round(rect.left * 100) / 100,
        right: Math.round(rect.right * 100) / 100,
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      };
    };
    if (!drawer || !form) {
      return { present: false, viewport: [window.innerWidth, window.innerHeight] };
    }
    const style = (element) => getComputedStyle(element);
    // Visually hidden helpers (`.sr-only` text, the wheel field's clipped
    // form-carrier input) are not content and are not controls.
    const isHiddenHelper = (element) => element.closest('.sr-only') !== null
      || element.classList.contains('wheel-field-proxy')
      || element.getAttribute('aria-hidden') === 'true';
    const targets = [...drawer.querySelectorAll('button, a, select, textarea, input')]
      .filter((element) => !(element instanceof HTMLInputElement && element.type === 'checkbox'))
      .filter((element) => !isHiddenHelper(element))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName,
          type: element instanceof HTMLInputElement ? element.type : null,
          text: (element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 60),
          width: Math.round(rect.width * 100) / 100,
          height: Math.round(rect.height * 100) / 100,
        };
      });
    const checkbox = drawer.querySelector('input[type="checkbox"]');
    const checkboxRow = checkbox?.closest('.form-checkbox-row');
    const offenders = [];
    const truncated = [];
    for (const element of [drawer, ...drawer.querySelectorAll('*')]) {
      if (isHiddenHelper(element)) continue;
      if (element.scrollWidth > element.clientWidth + 1) {
        const computed = style(element);
        // A designed ellipsis is truncation, not clipped layout; it is
        // recorded separately instead of failing the overflow check.
        if (computed.textOverflow === 'ellipsis') {
          truncated.push({
            tag: element.tagName,
            className: typeof element.className === 'string' ? element.className : '',
            text: (element.textContent ?? '').trim().slice(0, 60),
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
          });
          continue;
        }
        offenders.push({
          tag: element.tagName,
          className: typeof element.className === 'string' ? element.className : '',
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        });
      }
    }
    const bodyLines = [...drawer.querySelectorAll('p, li, label, button')]
      .filter((element) => (element.textContent ?? '').trim().length > 0);
    const fontSizes = bodyLines.map((element) => parseFloat(style(element).fontSize));
    const submit = form.querySelector('button[type="submit"]');
    const message = form.querySelector('.sale-delivery-attempt-message');
    const reasonEl = form.querySelector('textarea[id$="-reason"]');
    const noteEl = form.querySelector('textarea[id$="-note"]');
    const ack = drawer.querySelector('.sale-delivery-ack');
    const actions = form.querySelector('.form-actions');
    const confirmBlock = drawer.querySelector('.sale-delivery-attempt-confirm');
    const active = document.activeElement;
    const actionsRect = actions ? actions.getBoundingClientRect() : null;
    const confirmRect = confirmBlock ? confirmBlock.getBoundingClientRect() : null;
    const rect = drawer.getBoundingClientRect();
    return {
      present: true,
      viewport: [window.innerWidth, window.innerHeight],
      documentWidth: document.documentElement.scrollWidth,
      rootFontSize: style(document.documentElement).fontSize,
      bodyFontSize: fontSizes.length > 0 ? Math.min(...fontSizes) : null,
      motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      drawerBox: box(drawer),
      drawerInViewportWidth: rect.left >= -1 && rect.right <= window.innerWidth + 1,
      drawerOverflow: drawer.scrollWidth > drawer.clientWidth + 1,
      drawerScrollable: drawer.scrollHeight > drawer.clientHeight,
      overflowOffenders: offenders,
      truncated,
      title: drawer.querySelector('h2')?.textContent?.trim() ?? null,
      titleLevel: drawer.querySelector('h2')?.tagName ?? null,
      targets,
      checkboxPresent: checkbox !== null,
      checkboxChecked: checkbox?.checked ?? null,
      checkboxRowHeight: checkboxRow
        ? Math.round(checkboxRow.getBoundingClientRect().height * 100) / 100
        : null,
      submitLabel: submit?.textContent?.trim() ?? null,
      submitDisabled: submit?.disabled ?? null,
      messageText: message?.textContent?.trim() ?? null,
      messageRole: message?.getAttribute('role') ?? null,
      ackPresent: ack !== null,
      ackText: ack ? (ack.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) : null,
      activeElement: active instanceof HTMLElement
        ? {
            tag: active.tagName,
            id: active.id,
            className: typeof active.className === 'string' ? active.className : '',
            inDrawer: drawer.contains(active),
          }
        : null,
      confirmToActionsGap: confirmRect && actionsRect
        ? Math.round((actionsRect.top - confirmRect.bottom) * 100) / 100
        : null,
      footerInViewport: confirmRect && actionsRect
        ? confirmRect.top >= 0 && actionsRect.bottom <= window.innerHeight + 1
        : null,
      reasonValue: reasonEl?.value ?? null,
      noteValue: noteEl?.value ?? null,
      formText: (form.textContent ?? '').replace(/\s+/g, ' ').trim(),
    };
  });
}

/** Geometry of the section (button / reconciliation cases). */
async function measureSection(page) {
  return page.evaluate(() => {
    const section = document.querySelector('[data-sale-delivery-section="ready"]');
    if (!section) return { present: false, viewport: [window.innerWidth, window.innerHeight] };
    const style = (element) => getComputedStyle(element);
    const targets = [...section.querySelectorAll('a, summary, button')].map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        text: (element.textContent ?? '').trim().slice(0, 80),
        width: Math.round(rect.width * 100) / 100,
        height: Math.round(rect.height * 100) / 100,
      };
    });
    const action = section.querySelector('.sale-delivery-action');
    const offenders = [];
    for (const element of [section, ...section.querySelectorAll('*')]) {
      if (element.scrollWidth > element.clientWidth + 1) {
        offenders.push({ tag: element.tagName, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth });
      }
    }
    const bodyLines = [...section.querySelectorAll('p, li, summary, button')]
      .filter((element) => (element.textContent ?? '').trim().length > 0);
    const fontSizes = bodyLines.map((element) => parseFloat(style(element).fontSize));
    const rect = section.getBoundingClientRect();
    return {
      present: true,
      viewport: [window.innerWidth, window.innerHeight],
      documentWidth: document.documentElement.scrollWidth,
      rootFontSize: style(document.documentElement).fontSize,
      bodyFontSize: fontSizes.length > 0 ? Math.min(...fontSizes) : null,
      motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      sectionInViewportWidth: rect.left >= -1 && rect.right <= window.innerWidth + 1,
      sectionOverflow: section.scrollWidth > section.clientWidth + 1,
      overflowOffenders: offenders,
      warningText: section.querySelector('.sale-delivery-warning')?.textContent?.trim() ?? null,
      actionLabel: action?.textContent?.trim() ?? null,
      actionDisabled: action?.disabled ?? null,
      actionAriaDisabled: action?.getAttribute('aria-disabled') ?? null,
      actionDescribedBy: action?.getAttribute('aria-describedby') ?? null,
      actionStyle: action
        ? {
            background: style(action).backgroundColor,
            color: style(action).color,
            borderColor: style(action).borderColor,
            opacity: style(action).opacity,
            cursor: style(action).cursor,
          }
        : null,
      warningId: section.querySelector('.sale-delivery-warning')?.id ?? null,
      sectionText: (section.textContent ?? '').replace(/\s+/g, ' ').trim(),
      targets,
    };
  });
}

function assertTargets(name, targets, scope) {
  for (const entry of targets) {
    check(entry.width >= 44 && entry.height >= 44,
      `${name}: ${scope} target below 44x44 (${entry.tag} "${entry.text}" ${entry.width}x${entry.height})`);
  }
}

async function captureCase(browser, url, entry, variant) {
  const { page, context, counters } = await openScenario(browser, url, entry, variant);
  const name = `${entry.id}-${variant.mode}`;
  const isDrawer = entry.drawer === true;

  if (isDrawer) {
    await openDrawer(page);
    if (entry.fillReason) {
      await page.locator('[data-sale-delivery-attempt-form="true"] textarea').first()
        .fill(entry.fillReason);
    }
    if (entry.fillNote) {
      await page.locator('[data-sale-delivery-attempt-form="true"] textarea[id$="-note"]')
        .fill(entry.fillNote);
    }
    if (entry.postOutcome) {
      await submitDrawer(page);
      if (entry.postOutcome === 'success') {
        await page.locator('[data-job-detail-section="feedback"].detail-feedback-confirmed').waitFor();
      } else if (entry.postOutcome === 'past-start') {
        await page.locator('.sale-delivery-ack').waitFor();
      } else {
        await page.locator('.sale-delivery-attempt-message').waitFor();
      }
    }
  }

  // The success case ends with the drawer closed and the page receipt in place,
  // so it is measured on the section like the non-drawer cases.
  const drawerOpen = isDrawer && entry.postOutcome !== 'success';

  // Scroll the case's decisive control into view before measuring, so the
  // viewport-relative checks (footer, focus) describe what the screenshot shows.
  if (entry.postOutcome === 'success') {
    await page.locator('[data-job-detail-section="feedback"]').scrollIntoViewIfNeeded();
  } else if (isDrawer) {
    // The acknowledgement fields, the conflict message, the footer with the
    // gating checkbox, or the form top.
    const focus = entry.postOutcome === 'conflict'
      ? page.locator('.sale-delivery-attempt-message')
      : entry.postOutcome === 'past-start'
        ? page.locator('.sale-delivery-ack')
        : entry.focusActions
          ? page.locator('[data-sale-delivery-attempt-form="true"] button[type="submit"]')
          : entry.expectSubmitDisabled
            ? page.locator('[data-sale-delivery-attempt-form="true"] .sale-delivery-attempt-confirm')
            : page.locator('.form-drawer');
    await focus.scrollIntoViewIfNeeded();
  } else {
    await page.locator('[data-sale-delivery-section="ready"]').scrollIntoViewIfNeeded();
  }

  const metrics = drawerOpen ? await measureDrawer(page) : await measureSection(page);
  const aria = drawerOpen
    ? await page.locator('.form-drawer').ariaSnapshot()
    : await page.locator('[data-sale-delivery-section="ready"]').ariaSnapshot();

  await page.screenshot({
    path: resolve(evidence, name + '.png'),
    // The success case is the only drawer case without a drawer: the full page
    // shows the refreshed "Teslimat" section below the receipt banner.
    fullPage: !isDrawer || entry.postOutcome === 'success',
    animations: 'disabled',
  });

  // Supplemental evidence: the disabled submit is below the fold at phone
  // heights, so capture it separately at the two baseline widths.
  if (entry.expectSubmitDisabled && (variant.mode === '390' || variant.mode === '1440')) {
    await page.locator('[data-sale-delivery-attempt-form="true"] button[type="submit"]')
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: resolve(evidence, `${entry.id}-actions-${variant.mode}.png`),
      animations: 'disabled',
    });
    report.screenshots.push(`${entry.id}-actions-${variant.mode}.png`);
  }

  check(metrics.present, `${name}: surface not rendered`);
  check(metrics.documentWidth <= variant.width + 1,
    `${name}: page horizontal overflow (${metrics.documentWidth} > ${variant.width})`);
  if (variant.textScale) {
    check(parseFloat(metrics.rootFontSize) >= 30, `${name}: 200% text scale not applied`);
    check(metrics.bodyFontSize !== null && metrics.bodyFontSize >= 26,
      `${name}: body text stays at ${metrics.bodyFontSize}px at 200% text`);
  }
  if (variant.motion === 'reduce') {
    check(metrics.motion === true, `${name}: reduced motion not applied`);
  }

  if (drawerOpen) {
    check(metrics.titleLevel === 'H2', `${name}: drawer title is ${metrics.titleLevel}`);
    check(metrics.drawerInViewportWidth, `${name}: drawer exceeds the viewport width`);
    check(metrics.drawerOverflow !== true, `${name}: drawer horizontal overflow`);
    check(metrics.overflowOffenders.length === 0,
      `${name}: clipped content in the drawer (${JSON.stringify(metrics.overflowOffenders)})`);
    assertTargets(name, metrics.targets, 'drawer');
    if (metrics.checkboxPresent) {
      check(metrics.checkboxRowHeight !== null && metrics.checkboxRowHeight >= 44,
        `${name}: confirmation row is ${metrics.checkboxRowHeight}px`);
    }
    if (variant.reflow) {
      check(metrics.drawerBox !== null && metrics.drawerBox.height > 0,
        `${name}: drawer not reachable at the reflow probe`);
    }
    if (entry.id === 'drawer-first') {
      check(metrics.title === 'Teslimat oluştur', `${name}: drawer title ${metrics.title}`);
      check(metrics.formText.includes('Dental implant seti'), `${name}: sale item not prefilled`);
      check(metrics.formText.includes('Ayşe Personel'), `${name}: assignee not prefilled`);
      check(metrics.submitDisabled === false, `${name}: prefilled submit is disabled`);
      check(metrics.activeElement?.inDrawer === true,
        `${name}: focus did not stay in the drawer (${JSON.stringify(metrics.activeElement)})`);
    }
    if (entry.id === 'replacement-confirmation') {
      check(metrics.formText.includes(CONFIRMATION_INFO), `${name}: class-2 info line missing`);
      check(metrics.formText.includes(CONFIRMATION_TEXT), `${name}: confirmation text missing`);
      check(metrics.checkboxChecked === false, `${name}: confirmation starts checked`);
      check(metrics.submitDisabled === true, `${name}: submit is not gated by the confirmation`);
      check(metrics.reasonValue === entry.fillReason, `${name}: reason not kept`);
    }
    if (entry.id === 'conflict') {
      check(metrics.present === true, `${name}: drawer closed after the conflict`);
      check((metrics.messageText ?? '').includes('Satış başka bir işlemle güncellendi'),
        `${name}: conflict message missing (${metrics.messageText})`);
      check(metrics.noteValue === entry.fillNote, `${name}: user input was lost`);
      check(metrics.messageRole === 'alert', `${name}: conflict message is not an alert`);
      check((metrics.activeElement?.className ?? '').includes('sale-delivery-attempt-message'),
        `${name}: conflict message did not take focus (${JSON.stringify(metrics.activeElement)})`);
      check(counters.posts.length === 1, `${name}: unexpected automatic retry`);
    }
    if (entry.id === 'past-start-ack') {
      check(metrics.ackPresent === true, `${name}: acknowledgement controls missing`);
      check((metrics.ackText ?? '').includes('Neden')
        && (metrics.ackText ?? '').includes('Onay açıklaması'),
      `${name}: acknowledgement labels missing (${metrics.ackText})`);
      check((metrics.activeElement?.id ?? '').endsWith('-scheduled-at'),
        `${name}: first invalid control is not the planned time (${JSON.stringify(metrics.activeElement)})`);
      check(metrics.submitDisabled === false, `${name}: submit stayed disabled after the field answer`);
      check(counters.posts.length === 1, `${name}: unexpected automatic retry`);
    }
    if (entry.id === 'replacement-confirmation-actions') {
      check(metrics.checkboxPresent === true, `${name}: confirmation checkbox missing`);
      check(metrics.submitDisabled === true, `${name}: submit is not gated by the confirmation`);
      check(metrics.confirmToActionsGap !== null && metrics.confirmToActionsGap <= 48,
        `${name}: confirmation is ${metrics.confirmToActionsGap}px from the actions`);
      check(metrics.footerInViewport === true,
        `${name}: the checkbox and the submit are not in the viewport together`);
    }
  } else {
    check(metrics.sectionInViewportWidth, `${name}: section exceeds the viewport width`);
    check(metrics.sectionOverflow !== true, `${name}: section horizontal overflow`);
    check(metrics.overflowOffenders.length === 0,
      `${name}: clipped content in the section (${JSON.stringify(metrics.overflowOffenders)})`);
    assertTargets(name, metrics.targets, 'section');
    if (entry.id === 'open-first') {
      check(metrics.actionLabel === 'Teslimat oluştur', `${name}: action label ${metrics.actionLabel}`);
      check(metrics.actionAriaDisabled === null, `${name}: action is aria-disabled`);
    }
    if (entry.id === 'reconciliation-disabled') {
      check(metrics.actionLabel === 'Yeni teslimat denemesi oluştur',
        `${name}: action label ${metrics.actionLabel}`);
      check(metrics.actionAriaDisabled === 'true', `${name}: action is not aria-disabled`);
      check(metrics.actionDisabled === false, `${name}: action is natively disabled`);
      check(metrics.actionDescribedBy === metrics.warningId,
        `${name}: action description is not the warning`);
      check(metrics.warningText === RECONCILIATION_WARNING, `${name}: warning text mismatch`);
      check(metrics.sectionText.includes('Mutabakat gerekiyor'), `${name}: reconciliation reason missing`);
      check(metrics.actionStyle?.opacity === '1', `${name}: disabled action is faded, not neutral`);
      check(metrics.actionStyle?.cursor === 'not-allowed', `${name}: disabled action has no blocked cursor`);
    }
    if (entry.id === 'receipt') {
      check(metrics.actionLabel === null, `${name}: action still offered after the commit`);
      check(metrics.sectionText.includes('Teslim işi'),
        `${name}: canonical reload did not show the live attempt (${metrics.sectionText})`);
    }
  }

  if (entry.postOutcome === 'success') {
    const receipt = await page.locator('[data-job-detail-section="feedback"]').textContent();
    check((receipt ?? '').includes('Teslimat oluşturuldu'),
      `${name}: page receipt missing (${receipt})`);
    check((receipt ?? '').includes('1. teslimat denemesi'),
      `${name}: receipt does not name the attempt number`);
    check(await page.locator('[data-sale-delivery-attempt-form="true"]').count() === 0,
      `${name}: drawer did not close after the commit`);
  }

  check(counters.unexpected.length === 0,
    `${name}: unexpected requests ${counters.unexpected.join(', ')}`);
  check(counters.mutations.length === 0,
    `${name}: unexpected mutations ${counters.mutations.join(', ')}`);
  check(counters.errors.length === 0, `${name}: page errors ${counters.errors.join(', ')}`);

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
    posts: counters.posts,
    ariaSnapshot: aria,
    ...metrics,
  });
  await context.close();
}

/**
 * Keyboard acceptance at 390x844: Tab reaches the primary action, Enter opens
 * the drawer with focus inside, Escape closes it and returns focus to the
 * trigger.
 */
async function keyboardPass(browser, url) {
  const entry = cases.find((item) => item.id === 'open-first');
  const { page, context, counters } = await openScenario(browser, url, entry, {
    mode: '390', width: 390, height: 844,
  });
  const result = {
    viewport: [390, 844],
    tabsToAction: null,
    focusIndicator: null,
    focusInsideDrawer: null,
    escapeReturnsFocus: null,
    screenshot: 'keyboard-focus-390.png',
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
        className: typeof element.className === 'string' ? element.className : '',
        outlineStyle: computed.outlineStyle,
        outlineWidth: computed.outlineWidth,
        boxShadow: computed.boxShadow,
      };
    });
    if (focused?.tag === 'BUTTON' && focused.text === 'Teslimat oluştur') {
      result.tabsToAction = index;
      result.focusIndicator = {
        outlineStyle: focused.outlineStyle,
        outlineWidth: focused.outlineWidth,
        boxShadow: focused.boxShadow,
      };
      await page.screenshot({
        path: resolve(evidence, 'keyboard-focus-390.png'),
        fullPage: true,
        animations: 'disabled',
      });
      reached = true;
      break;
    }
  }
  check(reached, 'keyboard: Tab never reached "Teslimat oluştur"');
  check(result.focusIndicator !== null
    && (result.focusIndicator.outlineStyle !== 'none'
      || result.focusIndicator.boxShadow !== 'none')
    && (parseFloat(result.focusIndicator.outlineWidth ?? '0') > 0
      || result.focusIndicator.boxShadow !== 'none'),
  `keyboard: action focus indicator missing (${JSON.stringify(result.focusIndicator)})`);

  if (reached) {
    await page.keyboard.press('Enter');
    await page.locator('[data-sale-delivery-attempt-form="true"]').waitFor();
    result.focusInsideDrawer = await page.evaluate(() => {
      const element = document.activeElement;
      return {
        tag: element?.tagName ?? null,
        text: (element?.textContent ?? '').trim(),
        insideDrawer: Boolean(element?.closest('.form-drawer')),
      };
    });
    check(result.focusInsideDrawer?.insideDrawer === true,
      `keyboard: focus did not move inside the drawer (${JSON.stringify(result.focusInsideDrawer)})`);

    await page.keyboard.press('Escape');
    await page.locator('[data-sale-delivery-attempt-form="true"]').waitFor({ state: 'detached' });
    await page.waitForTimeout(50);
    result.escapeReturnsFocus = await page.evaluate(() => {
      const element = document.activeElement;
      return {
        tag: element?.tagName ?? null,
        text: (element?.textContent ?? '').trim(),
        isAction: element?.classList?.contains('sale-delivery-action') ?? false,
      };
    });
    check(result.escapeReturnsFocus?.isAction === true,
      `keyboard: Escape did not return focus to the action (${JSON.stringify(result.escapeReturnsFocus)})`);
  }

  check(counters.unexpected.length === 0,
    `keyboard: unexpected requests ${counters.unexpected.join(', ')}`);
  await context.close();
  return result;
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

  for (const entry of cases) {
    const variants = entry.modes
      ? modes.filter((variant) => entry.modes.includes(variant.mode))
      : modes;
    for (const variant of variants) {
      await captureCase(browser, url, entry, variant);
    }
  }
  report.keyboard = await keyboardPass(browser, url);
} finally {
  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  // The 1B script writes the same file name; keep this run's data addressable.
  writeFileSync(resolve(evidence, 'sale-003-1c-measurements.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await vite.close();
}

assert.deepEqual(failures, [], 'SALE-003.1C delivery attempt evidence failures:\n' + failures.join('\n'));
