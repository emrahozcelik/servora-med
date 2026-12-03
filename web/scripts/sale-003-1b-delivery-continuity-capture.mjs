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
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '../..');
const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/sale-003-1b-delivery');
mkdirSync(evidence, { recursive: true });

const fixedClock = '2026-12-15T10:00:00.000Z';
const saleId = '11111111-1111-4111-8111-111111111111';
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

function continuity(overrides = {}) {
  return {
    saleId,
    saleVersion: saleJob.version,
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
    label: 'Three attempts: two cancelled, one completed',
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
    id: 'read-error',
    label: 'Continuity read failure with the linked-delivery fallback',
    linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' },
    continuityError: true,
  },
];

const widths = [
  { width: 320, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };

const report = {
  fixedClock,
  timezone: 'Europe/Istanbul',
  locale: 'tr-TR',
  source: process.env.CONNECTED_VISUAL_SOURCE ?? 'working tree',
  runner: 'web/scripts/sale-003-1b-delivery-continuity-capture.mjs',
  role: 'MANAGER',
  mockedServices: ['auth', 'job detail', 'sale details', 'delivery continuity', 'notifications', 'web push'],
  screenshots: [],
  measurements: [],
  failures: [],
};

const failures = report.failures;
function check(condition, message) {
  if (!condition) failures.push(message);
}

async function openSale(browser, url, entry) {
  const context = await browser.newContext({
    viewport: { width: entry.width, height: entry.height },
    locale: report.locale,
    timezoneId: report.timezone,
    reducedMotion: entry.motion ?? 'no-preference',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const unexpected = [];
  const mutations = [];
  const errors = [];
  let continuityCalls = 0;

  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
  });
  await page.clock.setFixedTime(new Date(fixedClock));

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    const send = (json, status = 200) => route.fulfill({ json, status });

    if (method !== 'GET') {
      // The shell acknowledges read notifications on open; it is not a
      // delivery write and carries no domain state.
      if (method === 'POST' && path === '/api/notifications/read-by-entity') {
        return send({ markedCount: 0 });
      }
      mutations.push(method + ' ' + path);
      return send({ error: 'Write paths are not mocked in slice B evidence.' }, 500);
    }
    if (path === '/api/auth/me') return send({ user: manager });
    if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
    if (path === '/api/web-push/status') {
      return send({ enabled: false, subscribed: false, vapidPublicKey: null });
    }
    if (path === jobPath) {
      // Keep the legacy `linkedDelivery` projection consistent with the
      // continuity fixture: the fallback and the section describe one sale.
      const linkedDelivery = 'linkedDelivery' in entry ? entry.linkedDelivery : saleJob.linkedDelivery;
      return send({ ...saleJob, linkedDelivery });
    }
    if (path === jobPath + '/sale-details') return send(saleDetails);
    if (path === jobPath + '/delivery-continuity') {
      continuityCalls += 1;
      if (entry.continuityError) {
        return send({ code: 'INTERNAL_ERROR', error: 'Teslimat sürekliliği alınamadı.' }, 500);
      }
      return send(entry.continuity);
    }
    if (path === jobPath + '/sales') return send({ ...emptyPage, limit: 20 });
    if (path === jobPath + '/activity') return send({ ...emptyPage, limit: 50 });
    if (path === jobPath + '/notes') return send({ ...emptyPage, nextCursor: null });
    if (path === jobPath + '/overdue-incidents') return send(emptyPage);
    if (path === jobPath + '/follow-ups') return send({ ...emptyPage, limit: 100 });
    if (path === jobPath + '/delivery-items') return send({ items: [] });
    if (path === jobPath + '/submission-lateness') return send({ open: null });
    if (path === '/api/calendar/assignees') return send({ items: [] });
    if (path === '/api/staff') return send([]);
    if (path === '/api/customers') return send({ ...emptyPage, items: [customer], total: 1, limit: 20 });
    if (path === '/api/customers/' + customerId) return send(customer);

    unexpected.push(method + ' ' + path);
    return send({ error: 'Unexpected test request' }, 404);
  });

  await page.goto(url + '/jobs/' + saleId);
  if (entry.textScale) {
    await page.addStyleTag({ content: `html { font-size: ${entry.textScale}%; }` });
  }
  await page.locator('[data-job-detail="true"]').waitFor();
  const selector = entry.continuityError
    ? '[data-sale-delivery-section="error"]'
    : '[data-sale-delivery-section="ready"]';
  await page.locator(selector).waitFor();
  if (entry.expandHistory) {
    await page.locator('[data-delivery-history="true"] summary').click();
  }
  await page.evaluate(() => document.fonts.ready);
  return { page, context, unexpected, mutations, errors, continuityCalls };
}

async function measure(page, entry) {
  return page.evaluate(({ errorCase }) => {
    const section = document.querySelector(
      errorCase ? '[data-sale-delivery-section="error"]' : '[data-sale-delivery-section="ready"]',
    );
    const root = document.querySelector('[data-sale-delivery-section]');
    const buttons = [...(root?.querySelectorAll('button') ?? [])].map((button) => {
      const rect = button.getBoundingClientRect();
      return { label: button.textContent?.trim() ?? '', width: rect.width, height: rect.height };
    });
    const sectionRect = section?.getBoundingClientRect();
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
    const part = (selector) => box(section?.querySelector(selector));
    // One representative body line: the attempt line in the ready state, the
    // error line in the read-error state. Its computed size proves the section
    // root keeps a rem base instead of the Ant App's fixed px reset.
    const bodyLine = section?.querySelector('.sale-delivery-attempt, .sale-delivery-error')
      ?? section;
    return {
      viewport: [window.innerWidth, window.innerHeight],
      documentWidth: document.documentElement.scrollWidth,
      rootFontSize: getComputedStyle(document.documentElement).fontSize,
      bodyFontSize: bodyLine === null ? null : getComputedStyle(bodyLine).fontSize,
      bodyFontSizeSelector: bodyLine?.className ?? null,
      motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      sectionPresent: Boolean(section),
      sectionTag: section?.tagName ?? null,
      sectionLeft: sectionRect?.left ?? null,
      sectionWidth: sectionRect?.width ?? null,
      sectionHeight: sectionRect?.height ?? null,
      sectionInViewportWidth: sectionRect
        ? sectionRect.left >= -1 && sectionRect.right <= window.innerWidth + 1
        : false,
      sectionScrollOverflow: section ? section.scrollWidth > section.clientWidth + 1 : null,
      headingText: section?.querySelector('h2')?.textContent?.trim() ?? null,
      headingLevel: section?.querySelector('h2')?.tagName ?? null,
      headingFontSize: section?.querySelector('h2')
        ? getComputedStyle(section.querySelector('h2')).fontSize
        : null,
      // "Satış anlaşması" is the accepted peer section heading.
      siblingHeadingFontSize: document.querySelector('.sale-details h2')
        ? getComputedStyle(document.querySelector('.sale-details h2')).fontSize
        : null,
      errorText: section?.querySelector('.sale-delivery-error')?.textContent?.trim() ?? null,
      errorRole: section?.querySelector('.sale-delivery-error')?.getAttribute('role') ?? null,
      historyOpen: section?.querySelector('details')?.open ?? null,
      historyRowCount: section?.querySelectorAll('.sale-delivery-history-row').length ?? 0,
      historyRows: [...(section?.querySelectorAll('.sale-delivery-history-row') ?? [])]
        .map((row) => (row.textContent ?? '').replace(/\s+/g, ' ').trim()),
      reconciliationText: section?.querySelector('[data-delivery-reconciliation="true"]')?.textContent?.trim() ?? null,
      sectionText: (section?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      parts: {
        heading: part('h2'),
        status: part('.sale-delivery-status'),
        attempt: part('.sale-delivery-attempt'),
        scheduled: part('.sale-delivery .sale-pair-status'),
        link: part('.sale-delivery-link'),
        warning: part('[data-delivery-reconciliation="true"]'),
        summary: part('.sale-delivery-history-summary'),
      },
      buttons,
    };
  }, { errorCase: Boolean(entry.continuityError) });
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
  report.browser = browser.version();

  const variants = [
    ...widths.map((entry) => ({ ...entry, suffix: String(entry.width) })),
    { width: 390, height: 844, textScale: 200, suffix: '390-text-200' },
    { width: 390, height: 844, motion: 'reduce', suffix: '390-reduced-motion' },
  ];

  for (const testCase of cases) {
    for (const variant of variants) {
      const entry = { ...testCase, ...variant };
      const test = await openSale(browser, url, entry);
      const { page, context } = test;
      const metrics = await measure(page, entry);
      const name = `${testCase.id}-${variant.suffix}`;
      const aria = await page.locator('[data-sale-delivery-section]').ariaSnapshot();

      await page.locator('[data-sale-delivery-section]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(evidence, name + '.png'), fullPage: true, animations: 'disabled' });

      check(metrics.sectionPresent, `${name}: delivery section not rendered`);
      check(metrics.sectionTag === 'SECTION', `${name}: delivery root is not a <section>`);
      check(metrics.sectionInViewportWidth, `${name}: delivery section exceeds the viewport width`);
      check(metrics.documentWidth <= entry.width + 1, `${name}: page horizontal overflow`);
      check(metrics.sectionScrollOverflow !== true, `${name}: delivery section horizontal overflow`);
      for (const [part, box] of Object.entries(metrics.parts)) {
        if (box === null || metrics.sectionLeft === null || metrics.sectionWidth === null) continue;
        check(box.left >= metrics.sectionLeft - 1
          && box.right <= metrics.sectionLeft + metrics.sectionWidth + 1,
        `${name}: ${part} escapes the section bounds`);
      }
      if (metrics.parts.summary !== null) {
        check(metrics.parts.summary.height >= 44,
          `${name}: history summary below 44px (${metrics.parts.summary.height})`);
      }
      // Every state (ready and read-error) keeps the one "Teslimat" h2.
      check(metrics.headingText === 'Teslimat' && metrics.headingLevel === 'H2',
        `${name}: unexpected heading ${metrics.headingLevel} "${metrics.headingText}"`);
      check(aria.includes('heading "Teslimat" [level=2]'),
        `${name}: accessible level-2 heading missing`);
      // Peer-heading parity is a base-text check: at 200% this section scales
      // by design while the Ant-reset peer headings stay at their fixed size.
      if (!variant.textScale) {
        check(metrics.headingFontSize !== null
          && metrics.headingFontSize === metrics.siblingHeadingFontSize,
        `${name}: Teslimat heading ${metrics.headingFontSize} differs from the peer section ${metrics.siblingHeadingFontSize}`);
      }
      if (metrics.parts.link !== null) {
        check(metrics.parts.link.height >= 44,
          `${name}: "Teslim işini aç" link below 44px (${metrics.parts.link.height})`);
      }
      if (testCase.continuityError) {
        check(metrics.errorRole === 'status', `${name}: error line is not a polite status`);
        check(
          metrics.errorText
            === 'Teslimat geçmişi yüklenemedi. Bağlı teslimat özeti aşağıda; yeniden deneyebilirsiniz.',
          `${name}: error line text mismatch (${metrics.errorText})`,
        );
        check(aria.includes('button "Yeniden yükle"'), `${name}: accessible reload button missing`);
      }
      check(test.unexpected.length === 0, `${name}: unexpected requests ${test.unexpected.join(', ')}`);
      check(test.mutations.length === 0, `${name}: unexpected mutations ${test.mutations.join(', ')}`);
      check(test.errors.length === 0, `${name}: page errors ${test.errors.join(', ')}`);
      check(test.continuityCalls >= 1, `${name}: continuity endpoint was never read`);

      if (testCase.continuityError) {
        check(metrics.buttons.length === 1, `${name}: expected exactly one reload button`);
        const button = metrics.buttons[0];
        check(button?.label === 'Yeniden yükle', `${name}: reload button label ${button?.label}`);
        check(Boolean(button && button.width >= 44 && button.height >= 44),
          `${name}: reload button below 44x44 (${button?.width}x${button?.height})`);
      } else {
        check(metrics.buttons.length === 0, `${name}: write or disabled buttons rendered in slice B`);
      }

      if (testCase.expandHistory) {
        check(metrics.historyOpen === true, `${name}: history did not expand`);
        check(metrics.historyRowCount === 2, `${name}: expected two previous attempts`);
      }
      if (testCase.id === 'reconciliation') {
        check(
          metrics.reconciliationText
            === 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel teslimat beyanı bulunuyor. '
              + 'Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.',
          `${name}: reconciliation warning text mismatch`,
        );
      }
      if (variant.textScale) {
        check(parseFloat(metrics.rootFontSize) >= 30, `${name}: 200% text scale not applied`);
        check(metrics.bodyFontSize !== null && parseFloat(metrics.bodyFontSize) >= 26,
          `${name}: body line stays at ${metrics.bodyFontSize} at 200% text`);
      }
      if (variant.motion === 'reduce') {
        check(metrics.motion === true, `${name}: reduced motion not applied`);
      }

      report.screenshots.push(name + '.png');
      report.measurements.push({
        case: testCase.id,
        label: testCase.label,
        width: entry.width,
        height: entry.height,
        textScale: entry.textScale ?? 100,
        motionPreference: entry.motion ?? 'no-preference',
        screenshot: name + '.png',
        continuityReads: test.continuityCalls,
        ariaSnapshot: aria,
        ...metrics,
      });
      await context.close();
    }
  }
} finally {
  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await vite.close();
}

assert.deepEqual(failures, [], 'SALE-003.1B delivery continuity evidence failures:\n' + failures.join('\n'));
