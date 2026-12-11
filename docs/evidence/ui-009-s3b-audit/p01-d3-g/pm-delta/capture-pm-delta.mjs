/**
 * Targeted D3-G + PM / F40 / UI-010 cross-engine (Chromium + WebKit) delta harness.
 *
 * Measures the 4 new compact-button JSX sites introduced by PM (#662), plus PM flag-off
 * parity and related F40 / UI-010 actions, across normal (100%, 44px floor) and enlarged
 * (200%, 88px floor) text on phone and desktop viewports in Chromium and WebKit.
 *
 * Usage (from repo root):
 *   PM_DELTA_OUT=/tmp/d3g-pm-delta-after \
 *   PM_DELTA_PHASE=after \
 *   PM_DELTA_WEB_ROOT="$PWD/web" \
 *   node docs/evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/capture-pm-delta.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const webRoot = resolve(process.env.PM_DELTA_WEB_ROOT || resolve(process.cwd(), 'web'));
const outDir = resolve(process.env.PM_DELTA_OUT || '/tmp/d3g-pm-delta');
const phase = process.env.PM_DELTA_PHASE || 'after';
const enginesRequested = (process.env.PM_DELTA_ENGINES || 'chromium,webkit')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const require = createRequire(resolve(webRoot, 'package.json'));
const { chromium, webkit } = require('playwright');
const { preview } = await import(require.resolve('vite'));

function resolveGitSha(cwd) {
  if (process.env.PM_DELTA_SHA) return process.env.PM_DELTA_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

const sourceSha = resolveGitSha(webRoot);

const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Yılmaz' };
const manager = { id: '44444444-4444-4444-8444-444444444444', name: 'Murat Demir' };
const customerId = '55555555-5555-4555-8555-555555555555';
const contactId = '66666666-6666-4666-8666-666666666666';
const jobId = '11111111-1111-4111-8111-111111111111';
const crId = '77777777-7777-4777-8777-777777777777';

const createdAt = '2026-12-01T07:00:00.000Z';
const acceptedAt = '2026-12-01T08:00:00.000Z';
const scheduledAt = '2026-12-01T09:00:00.000Z';
const scheduledEndsAt = '2026-12-01T10:00:00.000Z';
const requestedAt = '2026-12-01T10:30:00.000Z';
const retrospectiveRecordedAt = '2026-12-01T12:10:00.000Z';
const managerDeclaredAt = '2026-12-01T11:20:00.000Z';
const clock = '2026-12-01T13:00:00.000Z';

const emptyPage = { items: [], total: 0, limit: 25, offset: 0, nextCursor: null };

const customer = {
  id: customerId,
  organizationId,
  name: 'Anadolu Dental Polikliniği',
  customerType: 'clinic',
  taxNumber: null,
  phone: '+905551112233',
  email: null,
  city: 'İstanbul',
  district: 'Kadıköy',
  address: null,
  assignedStaffUserId: staff.id,
  assignedStaffName: staff.name,
  version: 1,
  status: 'active',
  primaryContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
  contacts: [{
    id: contactId,
    customerId,
    organizationId,
    name: 'Dr. Deniz Kaya',
    title: 'Başhekim',
    phone: '+905551112244',
    email: 'deniz@anadoludental.example.test',
    isActive: true,
    isPrimary: true,
    version: 1,
    hasOperationHistory: true,
  }],
  hasOperationHistory: true,
  openJobCount: 1,
  completedJobCount: 0,
};

const staffMembers = [
  {
    user: {
      id: staff.id,
      organizationId,
      name: staff.name,
      email: 'ayse@example.invalid',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-1', phone: null, jobTitle: 'Satış Temsilcisi', notes: null },
  },
];

function makeLifecycle(overrides = {}) {
  return {
    createdAt,
    acceptedAt,
    acceptedBy: staff,
    startedAt: null,
    submittedAt: null,
    submittedBy: null,
    submissionNote: null,
    approvedAt: null,
    approvedBy: null,
    approvalNote: null,
    revisionRequestedAt: null,
    revisionRequestedBy: null,
    revisionReason: null,
    cancelledAt: null,
    cancelledBy: null,
    cancelReason: null,
    cancelledFromStatus: null,
    followUpCycleEndReason: null,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    invalidatedFromStatus: null,
    ...overrides,
  };
}

function makeChangeRequest(overrides = {}) {
  return {
    id: crId,
    reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Klinik müdürü saat değişikliği talep etti.',
    requestedAt,
    requestedBy: staff,
    ...overrides,
  };
}

function makeJob(overrides = {}) {
  const { workflowContext: wfOverrides, ...rest } = overrides;
  return {
    id: jobId,
    organizationId,
    organizationTimezone: 'Europe/Istanbul',
    type: 'SALES_MEETING',
    status: 'ACCEPTED',
    version: 4,
    engagementKind: 'CUSTOMER_VISIT',
    title: 'Anadolu Dental ürün sunumu',
    description: 'İmplant seti ve dijital ölçü cihazı değerlendirme görüşmesi.',
    customerId,
    contactId,
    assignedTo: staff.id,
    createdBy: manager.id,
    priority: 'normal',
    dueDate: null,
    scheduledAt,
    scheduledEndsAt,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    assignee: staff,
    customer: { id: customerId, name: customer.name },
    contact: { id: contactId, name: 'Dr. Deniz Kaya' },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: makeChangeRequest(),
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    workflowContext: {
      allowedCommands: ['START'],
      allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
      startLocationCaptureEnabled: false,
      submitLocationCaptureEnabled: false,
      lifecycle: makeLifecycle(),
      submissionReadiness: null,
      ...wfOverrides,
    },
    ...rest,
  };
}

function makeMeetingDetails(overrides = {}) {
  return {
    jobCardId: jobId,
    meetingAt: null,
    outcome: null,
    unsuccessfulReason: null,
    meetingSummary: null,
    nextFollowUpAt: null,
    metContactId: null,
    metContact: null,
    jobCardVersion: 4,
    ...overrides,
  };
}

const VIEWPORTS = [
  { width: 390, height: 844, textScale: 100, touch: true },
  { width: 390, height: 540, textScale: 200, touch: true },
  { width: 1440, height: 960, textScale: 100, touch: false },
  { width: 1440, height: 960, textScale: 200, touch: false },
];

async function measureTarget(locator) {
  return locator.evaluate((element) => {
    const root = document.documentElement;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const rootFont = parseFloat(getComputedStyle(root).fontSize);
    const dialog = element.closest('[role="dialog"]');
    const midX = (rect.left + rect.right) / 2;
    const midY = (rect.top + rect.bottom) / 2;
    const points = [
      [midX, midY],
      [midX, rect.top + 6],
      [midX, rect.bottom - 6],
      [rect.left + 6, midY],
      [rect.right - 6, midY],
    ];
    const hit = points.every(([x, y]) => {
      const topEl = document.elementFromPoint(x, y);
      return Boolean(topEl && element.contains(topEl));
    });
    const group = element.parentElement;
    const groupStyle = getComputedStyle(group);
    const groupRect = group.getBoundingClientRect();
    const peers = [...group.children].filter((peer) => peer !== element && peer.matches('button,a,input,select'));
    const siblingOverlap = peers.some((peer) => {
      const box = peer.getBoundingClientRect();
      return box.width > 0 && box.height > 0
        && Math.min(box.right, rect.right) - Math.max(box.left, rect.left) > 1
        && Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) > 1;
    });
    const chrome = dialog || element.closest('.mobile-bottom-nav,.mobile-top-bar')
      ? []
      : [...document.querySelectorAll('.mobile-bottom-nav,.mobile-top-bar')];
    const outsideChrome = chrome.every((bar) => {
      const box = bar.getBoundingClientRect();
      return box.height === 0 || rect.bottom <= box.top + 0.5 || rect.top >= box.bottom - 0.5;
    });
    const drawerBody = dialog?.querySelector('.form-drawer-body, .ant-drawer-body') || dialog;
    const drawerOverflow = drawerBody ? Math.max(0, drawerBody.scrollWidth - drawerBody.clientWidth) : 0;
    return {
      label: (element.innerText || element.getAttribute('aria-label') || '').trim(),
      height: Math.round(rect.height * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      rootFont,
      floor: 2.75 * rootFont,
      minHeight: parseFloat(style.minHeight),
      disabled: element.matches(':disabled'),
      focus: document.activeElement === element,
      focusVisible: element.matches(':focus-visible'),
      outline: style.outlineStyle,
      hit,
      outsideChrome,
      fullyInViewport: rect.top >= -0.5 && rect.left >= -0.5
        && rect.bottom <= innerHeight + 0.5 && rect.right <= innerWidth + 0.5,
      overflow: Math.max(0, root.scrollWidth - root.clientWidth),
      drawerOverflow,
      compact: element.matches('.compact-button'),
      siblingOverlap,
      group: {
        width: Math.round(groupRect.width * 100) / 100,
        height: Math.round(groupRect.height * 100) / 100,
        overflow: Math.max(0, group.scrollWidth - group.clientWidth),
        display: groupStyle.display,
        direction: groupStyle.flexDirection,
        wrap: groupStyle.flexWrap,
      },
    };
  });
}

async function d3MeasureWithKeyboard(page, target, engineName, { singleFocusableInDialog = false } = {}) {
  await target.waitFor({ state: 'visible' });
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const geometry = await measureTarget(target);
  const tab = engineName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const back = engineName === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';

  if (singleFocusableInDialog) {
    // When unknownOutcome locks all other dialog controls (Şimdi, Vazgeç, input, close),
    // arrive from the dialog container (tabIndex=-1) via forward and reverse keyboard Tab,
    // then verify Tab/Shift+Tab keep focus trapped on the sole enabled retry button.
    const dialog = target.locator('xpath=ancestor::*[@role="dialog"][1]');
    await dialog.focus();
    await page.keyboard.press(tab);
    const forward = await measureTarget(target);
    await dialog.focus();
    await page.keyboard.press(back);
    const reverse = await measureTarget(target);
    await page.keyboard.press(tab);
    const trapForwardFocused = await target.evaluate((el) => document.activeElement === el);
    await page.keyboard.press(back);
    const trapReverseFocused = await target.evaluate((el) => document.activeElement === el);
    return {
      geometry,
      forward,
      reverse,
      singleFocusableInDialog: true,
      trapForwardFocused,
      trapReverseFocused,
    };
  }

  async function arrive(leaveKey, travelKey) {
    await target.focus();
    await page.keyboard.press(leaveKey);
    const visited = [];
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press(travelKey);
      const focused = await page.evaluate(() => {
        const active = document.activeElement;
        return active ? (active.getAttribute('aria-label') || active.innerText || active.tagName).trim().slice(0, 50) : null;
      });
      visited.push(focused);
      const sample = await measureTarget(target);
      if (sample.focus || step === 39) return { ...sample, visited };
    }
  }
  const forward = await arrive(back, tab);
  const reverse = await arrive(tab, back);
  return { geometry, forward, reverse, singleFocusableInDialog: false };
}

function evaluateCase(measured) {
  const { geometry, forward, reverse } = measured;
  const floor = geometry.floor;
  const minHeightMeetsFloor = geometry.minHeight >= floor - 0.05;
  const heightMeetsFloor = geometry.height >= floor - 0.05;
  const hitPass = Boolean(geometry.hit && forward?.hit && reverse?.hit);
  const keyboardForwardPass = Boolean(forward?.focus && forward?.focusVisible);
  const keyboardReversePass = Boolean(reverse?.focus && reverse?.focusVisible);
  const chromePass = Boolean(geometry.outsideChrome && forward?.outsideChrome && reverse?.outsideChrome);
  const siblingPass = !geometry.siblingOverlap && !forward?.siblingOverlap && !reverse?.siblingOverlap;
  const overflowPass = geometry.overflow === 0 && geometry.drawerOverflow === 0 && geometry.group.overflow === 0;
  return {
    floor,
    minHeightMeetsFloor,
    heightMeetsFloor,
    hitPass,
    keyboardForwardPass,
    keyboardReversePass,
    chromePass,
    siblingPass,
    overflowPass,
    pass: minHeightMeetsFloor && heightMeetsFloor && hitPass
      && keyboardForwardPass && keyboardReversePass && chromePass && siblingPass,
  };
}

async function openPage(browser, baseUrl, viewport, role, handlers, { enableSse = false } = {}) {
  const page = await browser.newPage({
    viewport: { width: viewport.width, height: viewport.height },
    hasTouch: viewport.touch,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(new Date(clock));

  const pageErrors = [];
  const consoleErrors = [];
  const unexpectedRequests = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.addInitScript(({ scale, sse }) => {
    if (scale === 200) {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = '200%';
      });
    }
    if (sse) {
      window.EventSource = class extends EventTarget {
        constructor() {
          super();
          window.deltaEvents = this;
          queueMicrotask(() => this.dispatchEvent(new Event('open')));
        }
        close() {}
      };
    } else {
      Object.defineProperty(window, 'EventSource', { value: undefined });
    }
  }, { scale: viewport.textScale, sse: enableSse });

  const actor = role === 'STAFF'
    ? {
        ...staff,
        role: 'STAFF',
        organizationId,
        email: 'ayse@example.invalid',
        mustChangePassword: false,
        isActive: true,
        version: 1,
        capabilities: { overviewDashboard: false, calendar: false, messaging: false },
      }
    : {
        ...manager,
        role: 'MANAGER',
        organizationId,
        email: 'murat@example.invalid',
        mustChangePassword: false,
        isActive: true,
        version: 1,
        capabilities: { overviewDashboard: true, calendar: true, messaging: false },
      };

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method().toUpperCase();
    const send = (json, status = 200) => route.fulfill({ json, status });

    if (method === 'POST' && path === `/api/job-cards/${jobId}/record-past-meeting`) {
      if (handlers.onRecordPastMeeting) {
        return handlers.onRecordPastMeeting({ route, send, body: req.postDataJSON() });
      }
    }
    if (method === 'POST' && path === `/api/job-cards/${jobId}/change-requests/${crId}/resolve`) {
      if (handlers.onResolveChangeRequest) {
        return handlers.onResolveChangeRequest({ route, send, body: req.postDataJSON() });
      }
    }
    if (method === 'POST' && path === '/api/job-cards/available-slots') {
      const body = req.postDataJSON() ?? {};
      return send({ slots: [], ...(body.expectedJobVersion !== undefined ? { jobVersion: body.expectedJobVersion } : {}) });
    }
    if (method === 'POST' && path === '/api/job-cards/customer-schedule/evaluate') {
      return send({ level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null });
    }
    if (method === 'POST' && path === '/api/notifications/read-by-entity') {
      return send({ markedCount: 0 });
    }

    if (method === 'GET') {
      if (path === '/api/auth/me') return send({ user: actor });
      if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/messaging/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/web-push/status') return send({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (path === '/api/staff') return send(staffMembers);
      if (path === '/api/calendar/assignees') return send({ items: [staff] });
      if (path === `/api/customers/${customerId}`) return send(customer);
      if (path === `/api/customers/${customerId}/enrichment`) return send({ canEnrich: false, canCreateContact: false });
      if (path === `/api/job-cards/${jobId}`) return send(handlers.getJob());
      if (path === `/api/job-cards/${jobId}/meeting-details`) {
        return send(handlers.getMeetingDetails ? handlers.getMeetingDetails() : makeMeetingDetails({ jobCardVersion: handlers.getJob().version }));
      }
      if (path === `/api/job-cards/${jobId}/sales`) return send({ items: [], total: 0, limit: 20, offset: 0 });
      if (path === `/api/job-cards/${jobId}/sale-create-context`) {
        const j = handlers.getJob();
        return send({
          sourceVisitId: jobId,
          sourceVersion: j.version,
          eligible: j.status === 'IN_PROGRESS',
          blockedReason: j.status === 'IN_PROGRESS' ? null : 'SOURCE_NOT_ELIGIBLE',
          customer: j.customer,
          assignee: j.assignee,
          plannedContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
          metContact: null,
          activeSale: null,
        });
      }
      if (path === `/api/job-cards/${jobId}/recovery-staff-candidates`) {
        const j = handlers.getJob();
        return send({
          jobCardId: jobId,
          jobVersion: j.version,
          scheduledAt: j.scheduledAt,
          scheduledEndsAt: j.scheduledEndsAt,
          items: [],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (path === `/api/job-cards/${jobId}/submission-lateness`) return send({ open: null });
      if (path === `/api/job-cards/${jobId}/follow-up-suggestion`) {
        return send({
          scheduledAt: '2026-12-08T09:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: staff.id,
          followUpInstructions: 'Teklif değerlendirme takibi.',
          evaluation: { level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null },
        });
      }
      if (path === `/api/job-cards/${jobId}/activity`) return send(handlers.getActivity ? handlers.getActivity() : emptyPage);
      if ([
        `/api/job-cards/${jobId}/notes`,
        `/api/job-cards/${jobId}/follow-ups`,
        `/api/job-cards/${jobId}/overdue-incidents`,
        '/api/notifications',
        '/api/job-cards/change-requests/open',
        '/api/job-cards/assignment-offers/needs-action',
        '/api/job-cards/pending-acceptance/past-start',
        '/api/job-cards/submission-late/open',
      ].includes(path)) {
        return send(emptyPage);
      }
    }

    unexpectedRequests.push(`${method} ${path}`);
    return send({ error: 'Unexpected fixture request' }, 500);
  });

  await page.goto(`${baseUrl}/jobs/${jobId}`);
  await page.locator('[data-job-detail="true"]').waitFor({ state: 'visible' });
  await page.evaluate(() => document.fonts.ready);

  return {
    page,
    assertClean({ allowNetworkAbortConsole = false } = {}) {
      assert.deepEqual(unexpectedRequests, [], `Unexpected API requests: ${JSON.stringify(unexpectedRequests)}`);
      assert.deepEqual(pageErrors, [], `Page errors: ${JSON.stringify(pageErrors)}`);
      const filteredConsole = allowNetworkAbortConsole
        ? consoleErrors.filter((line) => !/Failed to load resource|Load failed|net::ERR_FAILED|TypeError/i.test(line))
        : consoleErrors;
      assert.deepEqual(filteredConsole, [], `Console errors: ${JSON.stringify(filteredConsole)}`);
    },
  };
}

await mkdir(outDir, { recursive: true });
const vite = await preview({
  root: webRoot,
  configFile: false,
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 0 },
});
const address = vite.httpServer.address();
assert(address && typeof address !== 'string');
const baseUrl = `http://127.0.0.1:${address.port}`;

const allResults = [];

try {
  for (const engineName of enginesRequested) {
    const engine = engineName === 'webkit' ? webkit : chromium;
    const browser = await engine.launch({ headless: true });
    const browserVersion = browser.version();
    try {
      for (const vp of VIEWPORTS) {
        const vpTag = `${vp.width}x${vp.height}-${vp.textScale}`;
        const record = async (scenarioId, page, measured, behaviorChecks) => {
          const shotName = `${phase}-${engineName}-${scenarioId}-${vpTag}.png`;
          const shotPath = resolve(outDir, shotName);
          await page.screenshot({ path: shotPath, animations: 'disabled' });
          const shotMeta = await sha256File(shotPath);
          const evaluation = evaluateCase(measured);
          allResults.push({
            phase,
            sourceSha,
            engine: engineName,
            browserVersion,
            scenarioId,
            viewport: { width: vp.width, height: vp.height },
            textScale: vp.textScale,
            screenshot: shotName,
            screenshotSha256: shotMeta.sha256,
            screenshotBytes: shotMeta.bytes,
            measured,
            evaluation,
            behaviorChecks,
          });
        };

        // 1. PM-FLAG-OFF-DECISION
        {
          const job = makeJob({ pastMeetingRecordAvailable: false, meetingHeldDecisionAvailable: false });
          const ctx = await openPage(browser, baseUrl, vp, 'STAFF', { getJob: () => job });
          try {
            const triggerCount = await ctx.page.locator('[data-past-meeting-record-trigger="true"]').count();
            assert.equal(triggerCount, 0, 'PM flag-off must not render past-meeting trigger');
            const startBtn = ctx.page.locator('[data-job-decision-panel="true"] button.primary-button.compact-button').first();
            const measured = await d3MeasureWithKeyboard(ctx.page, startBtn, engineName);
            await record('PM-FLAG-OFF-DECISION', ctx.page, measured, { triggerHidden: triggerCount === 0 });
            ctx.assertClean();
          } finally {
            await ctx.page.close();
          }
        }

        // 2, 3, 4. PM-FLAG-ON-TRIGGER, PM-DRAWER-NOW, PM-DRAWER-SUBMIT (normal save)
        {
          let currentJob = makeJob({ pastMeetingRecordAvailable: true });
          let currentDetails = makeMeetingDetails({ jobCardVersion: 4 });
          const posts = [];
          const ctx = await openPage(browser, baseUrl, vp, 'STAFF', {
            getJob: () => currentJob,
            getMeetingDetails: () => currentDetails,
            onRecordPastMeeting: ({ send, body }) => {
              posts.push(body);
              assert.deepEqual(Object.keys(body).sort(), ['clientActionId', 'expectedVersion', 'meetingAt']);
              assert.equal(body.expectedVersion, 4);
              currentJob = makeJob({
                status: 'IN_PROGRESS',
                version: 5,
                retrospectiveRecordedAt,
                pastMeetingRecordAvailable: false,
                pastMeetingResultPending: true,
                workflowContext: {
                  allowedCommands: ['SUBMIT_FOR_APPROVAL'],
                  allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
                  startLocationCaptureEnabled: false,
                  submitLocationCaptureEnabled: true,
                  lifecycle: makeLifecycle(),
                  submissionReadiness: { evaluatedAt: retrospectiveRecordedAt, ready: false, items: [] },
                },
              });
              currentDetails = makeMeetingDetails({ meetingAt: body.meetingAt, jobCardVersion: 5 });
              return send({ ...currentJob, linkedSaleJobCardId: null });
            },
          });
          try {
            // Site 1: JobDecisionPanel trigger
            const startPrimaryVisible = await ctx.page.locator('[data-job-decision-panel="true"] button.primary-button').isVisible();
            assert.ok(startPrimaryVisible, 'START must remain primary when PM flag is on');
            const trigger = ctx.page.locator('[data-past-meeting-record-trigger="true"]');
            const trigMeasured = await d3MeasureWithKeyboard(ctx.page, trigger, engineName);
            await record('PM-FLAG-ON-TRIGGER', ctx.page, trigMeasured, {
              startRemainsPrimary: startPrimaryVisible,
            });

            // Open drawer -> Site 2: Şimdi
            await trigger.click();
            const drawer = ctx.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
            await drawer.waitFor({ state: 'visible' });
            const nowBtn = drawer.locator('.meeting-actual-at-row button.compact-button:has-text("Şimdi")');
            const nowMeasured = await d3MeasureWithKeyboard(ctx.page, nowBtn, engineName);
            await nowBtn.click();
            const populatedText = await drawer.locator('#past-meeting-at').evaluate((el) =>
              el instanceof HTMLInputElement ? el.value : (el.textContent || '').trim(),
            );
            assert.ok(populatedText.length > 0, 'Şimdi must populate past-meeting-at');
            await record('PM-DRAWER-NOW', ctx.page, nowMeasured, {
              populatedAfterNow: populatedText.length > 0,
            });

            // Site 3: Normal save submit
            const submitBtn = drawer.locator('.review-buttons button[type="submit"].compact-button');
            const submitMeasured = await d3MeasureWithKeyboard(ctx.page, submitBtn, engineName);
            await record('PM-DRAWER-SUBMIT', ctx.page, submitMeasured, {
              preSubmitPostCount: posts.length,
            });
            await submitBtn.click();
            await ctx.page.locator('[data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
            assert.equal(posts.length, 1, 'Normal save must POST exactly once');
            allResults[allResults.length - 1].behaviorChecks.settledPostCount = posts.length;
            allResults[allResults.length - 1].behaviorChecks.settledPendingBadge = true;
            ctx.assertClean();
          } finally {
            await ctx.page.close();
          }
        }

        // 5. PM-DRAWER-RETRY (uncertain outcome -> manual replay with identical clientActionId)
        {
          let currentJob = makeJob({ pastMeetingRecordAvailable: true });
          let currentDetails = makeMeetingDetails({ jobCardVersion: 4 });
          const posts = [];
          let attempt = 0;
          const ctx = await openPage(browser, baseUrl, vp, 'STAFF', {
            getJob: () => currentJob,
            getMeetingDetails: () => currentDetails,
            onRecordPastMeeting: async ({ route, send, body }) => {
              attempt += 1;
              posts.push(body);
              if (attempt === 1) {
                return route.abort('failed');
              }
              currentJob = makeJob({
                status: 'IN_PROGRESS',
                version: 5,
                retrospectiveRecordedAt,
                pastMeetingRecordAvailable: false,
                pastMeetingResultPending: true,
                workflowContext: {
                  allowedCommands: ['SUBMIT_FOR_APPROVAL'],
                  allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
                  startLocationCaptureEnabled: false,
                  submitLocationCaptureEnabled: true,
                  lifecycle: makeLifecycle(),
                  submissionReadiness: { evaluatedAt: retrospectiveRecordedAt, ready: false, items: [] },
                },
              });
              currentDetails = makeMeetingDetails({ meetingAt: body.meetingAt, jobCardVersion: 5 });
              return send({ ...currentJob, linkedSaleJobCardId: null });
            },
          });
          try {
            await ctx.page.locator('[data-past-meeting-record-trigger="true"]').click();
            const drawer = ctx.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
            await drawer.waitFor({ state: 'visible' });
            await drawer.locator('.meeting-actual-at-row button.compact-button:has-text("Şimdi")').click();
            await drawer.locator('.review-buttons button[type="submit"].compact-button').click();
            await drawer.locator('.meeting-result-unknown').waitFor({ state: 'visible' });
            assert.equal(posts.length, 1, 'Uncertain outcome must not auto-retry');
            const nowDisabled = await drawer.locator('.meeting-actual-at-row button.compact-button:has-text("Şimdi")').isDisabled();
            const cancelDisabled = await drawer.getByRole('button', { name: 'Vazgeç', exact: true }).isDisabled();
            assert.ok(nowDisabled && cancelDisabled, 'Inputs and dismiss must lock during uncertain outcome');

            const retryBtn = drawer.locator('.review-buttons button[type="submit"].compact-button:has-text("Özgün isteği tekrar dene")');
            const retryMeasured = await d3MeasureWithKeyboard(ctx.page, retryBtn, engineName, {
              singleFocusableInDialog: true,
            });
            await record('PM-DRAWER-RETRY', ctx.page, retryMeasured, {
              noAutoRetry: posts.length === 1,
              controlsLocked: nowDisabled && cancelDisabled,
            });

            await retryBtn.click();
            await ctx.page.locator('[data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
            assert.equal(posts.length, 2, 'Manual retry must replay once');
            assert.deepEqual(posts[1], posts[0], 'ARC-001: replay must reuse identical clientActionId and payload');
            allResults[allResults.length - 1].behaviorChecks.replayedIdenticalPayload = true;
            ctx.assertClean({ allowNetworkAbortConsole: true });
          } finally {
            await ctx.page.close();
          }
        }

        // 6. PM-F40-MEETING-HELD-SUBMIT (Manager F40 recovery with PM MEETING_HELD)
        {
          let currentJob = makeJob({
            pastMeetingRecordAvailable: false,
            meetingHeldDecisionAvailable: true,
            workflowContext: {
              allowedCommands: ['START', 'CANCEL'],
              allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle(),
              submissionReadiness: null,
            },
          });
          const resolves = [];
          const ctx = await openPage(browser, baseUrl, vp, 'MANAGER', {
            getJob: () => currentJob,
            onResolveChangeRequest: ({ send, body }) => {
              resolves.push(body);
              assert.equal(body.resolution, 'MEETING_HELD');
              currentJob = makeJob({
                version: 5,
                changeRequest: null,
                pastMeetingRecordAvailable: false,
                pastMeetingResultPending: true,
                meetingHeldDecisionAvailable: false,
                meetingHeldDeclaration: {
                  changeRequestId: crId,
                  reportedMeetingAt: body.reportedMeetingAt,
                  declaredBy: manager,
                  declaredAt: managerDeclaredAt,
                  note: body.note ?? null,
                },
                workflowContext: {
                  allowedCommands: ['START', 'CANCEL'],
                  allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE'],
                  startLocationCaptureEnabled: false,
                  submitLocationCaptureEnabled: false,
                  lifecycle: makeLifecycle(),
                  submissionReadiness: null,
                },
              });
              return send({
                jobCardId: jobId,
                changeRequestId: crId,
                resolution: 'MEETING_HELD',
                resolvedAt: clock,
                reportedMeetingAt: body.reportedMeetingAt,
              });
            },
          });
          try {
            await ctx.page.locator('[data-manager-recovery-trigger="true"]').click();
            const form = ctx.page.locator('[data-manager-recovery-form="true"]');
            await form.waitFor({ state: 'visible' });
            await form.locator('[data-recovery-decision="MEETING_HELD"]').click();
            await form.locator('[data-recovery-preview="MEETING_HELD"]').waitFor({ state: 'visible' });
            const reportedField = form.locator('.manager-recovery-fieldset .wheel-field-trigger, .manager-recovery-fieldset input[name="reportedMeetingAt"]:not(.wheel-field-proxy)').first();
            const isWheel = await reportedField.evaluate((el) => el instanceof HTMLButtonElement);
            if (isWheel) {
              await reportedField.click();
              const wheel = ctx.page.locator('[data-servora-wheel-sheet="true"]');
              await wheel.waitFor({ state: 'visible' });
              await wheel.getByRole('button', { name: 'Tamam', exact: true }).click();
              await wheel.waitFor({ state: 'hidden' });
            } else {
              await reportedField.fill('2026-12-01T11:15');
            }
            const submitBtn = form.locator('[data-recovery-submit="true"]');
            const measured = await d3MeasureWithKeyboard(ctx.page, submitBtn, engineName);
            await record('PM-F40-MEETING-HELD-SUBMIT', ctx.page, measured, {
              selectedDecision: 'MEETING_HELD',
            });
            await submitBtn.click();
            await ctx.page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible' });
            assert.equal(resolves.length, 1, 'MEETING_HELD resolve must POST once');
            allResults[allResults.length - 1].behaviorChecks.resolvedOnce = true;
            ctx.assertClean();
          } finally {
            await ctx.page.close();
          }
        }

        // 7. PM-F40-UI010-RELOAD-SUBMIT (UI-010 deferred reload inside F40 with PM MEETING_HELD)
        {
          let version = 4;
          const buildMgrJob = () => makeJob({
            version,
            pastMeetingRecordAvailable: false,
            meetingHeldDecisionAvailable: true,
            workflowContext: {
              allowedCommands: ['START', 'CANCEL'],
              allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle(),
              submissionReadiness: null,
            },
          });
          const ctx = await openPage(browser, baseUrl, vp, 'MANAGER', {
            getJob: buildMgrJob,
          }, { enableSse: true });
          try {
            await ctx.page.waitForFunction(() => Boolean(window.deltaEvents));
            await ctx.page.locator('[data-manager-recovery-trigger="true"]').click();
            const form = ctx.page.locator('[data-manager-recovery-form="true"]');
            await form.waitFor({ state: 'visible' });
            await form.locator('[data-recovery-decision="MEETING_HELD"]').click();
            await form.locator('[data-recovery-preview="MEETING_HELD"]').waitFor({ state: 'visible' });
            const noteField = form.locator('textarea[name="meetingHeldNote"]');
            const noteText = 'UI-010 PM delta notu korunmalı.';
            await noteField.fill(noteText);

            version = 5;
            await ctx.page.evaluate(({ id, v }) => {
              window.deltaEvents.dispatchEvent(new MessageEvent('servora.change', {
                data: JSON.stringify({
                  id: String(v),
                  type: 'job.updated',
                  entity: { type: 'job-card', id },
                  resourceKeys: [`job-detail:${id}`],
                  occurredAt: new Date().toISOString(),
                }),
              }));
            }, { id: jobId, v: version });

            const reloadBtn = form.getByRole('button', { name: 'En güncel bilgileri yükle' });
            await reloadBtn.waitFor({ state: 'visible' });
            assert.equal(await noteField.inputValue(), noteText, 'UI-010 must keep user draft before reload');
            const reloadMeasured = await d3MeasureWithKeyboard(ctx.page, reloadBtn, engineName);
            await reloadBtn.click();
            await form.locator('[data-recovery-adopted="true"]').waitFor({ state: 'visible' });
            assert.equal(await noteField.inputValue(), noteText, 'UI-010 must preserve user draft after reload');
            const submitBtn = form.locator('[data-recovery-submit="true"]');
            const submitMeasured = await d3MeasureWithKeyboard(ctx.page, submitBtn, engineName);
            await record('PM-F40-UI010-RELOAD-SUBMIT', ctx.page, submitMeasured, {
              draftPreserved: true,
              reloadButtonMeasured: {
                height: reloadMeasured.geometry.height,
                minHeight: reloadMeasured.geometry.minHeight,
                floor: reloadMeasured.geometry.floor,
                hit: reloadMeasured.geometry.hit,
                keyboardForward: Boolean(reloadMeasured.forward?.focus && reloadMeasured.forward?.focusVisible),
                keyboardReverse: Boolean(reloadMeasured.reverse?.focus && reloadMeasured.reverse?.focusVisible),
              },
            });
            ctx.assertClean();
          } finally {
            await ctx.page.close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }

  const summary = {
    phase,
    sourceSha,
    totalCases: allResults.length,
    passedCases: allResults.filter((r) => r.evaluation.pass).length,
    belowFloorCases: allResults.filter((r) => !r.evaluation.heightMeetsFloor || !r.evaluation.minHeightMeetsFloor).length,
    overflowCases: allResults.filter((r) => !r.evaluation.overflowPass).map((r) => ({
      engine: r.engine,
      scenarioId: r.scenarioId,
      viewport: `${r.viewport.width}x${r.viewport.height}-${r.textScale}`,
      overflow: r.measured.geometry.overflow,
      drawerOverflow: r.measured.geometry.drawerOverflow,
      groupOverflow: r.measured.geometry.group.overflow,
    })),
    failures: allResults.filter((r) => !r.evaluation.pass).map((r) => ({
      engine: r.engine,
      scenarioId: r.scenarioId,
      viewport: `${r.viewport.width}x${r.viewport.height}-${r.textScale}`,
      evaluation: r.evaluation,
    })),
  };

  await writeFile(resolve(outDir, 'results.json'), JSON.stringify({ summary, results: allResults }, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} finally {
  vite.httpServer.close();
}
