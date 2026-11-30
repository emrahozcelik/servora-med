/**
 * RESCUE-005/B rendered acceptance for the active Intervention Center.
 * Runs the real Vite entry/AppShell with a deterministic JOB-016 API fixture.
 *
 * From web/: FLEET_EVIDENCE_DIR=/absolute/path node scripts/rescue-005b-intervention-acceptance.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '../..');
const sourcePaths = [
  'web/scripts/rescue-005b-intervention-acceptance.mjs',
  'web/src/App.tsx', 'web/src/AppShell.tsx',
  'web/src/jobs/InterventionCenterPage.tsx', 'web/src/jobs/intervention-center.css',
  'web/src/jobs/useInterventionQueue.ts', 'web/src/jobs/intervention-queue-api.ts',
];
const gitHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
const sourceFileHashes = Object.fromEntries(sourcePaths
  .filter((path) => existsSync(resolve(repoRoot, path)))
  .map((path) => [path, createHash('sha256').update(readFileSync(resolve(repoRoot, path))).digest('hex')]));
const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/rescue-005b-intervention');
const shots = resolve(evidence, 'screenshots');
mkdirSync(shots, { recursive: true });

const fixedClock = '2026-11-30T09:00:00.000Z';
const evaluatedAt = fixedClock;
const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const manager = {
  id: '44444444-4444-4444-8444-444444444444', organizationId,
  name: 'Murat Yönetici', email: 'murat@example.invalid', role: 'MANAGER',
  mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};
const ids = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sourceIds = (n) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function makeItem(index, kind, level, overrides = {}) {
  const appointment = kind === 'APPOINTMENT_RISK';
  const offer = kind === 'ASSIGNMENT_OFFER';
  const request = kind === 'CHANGE_REQUEST';
  const pastStart = kind === 'UNACCEPTED_PAST_START';
  const caseRows = [];
  if (appointment) caseRows.push({ kind: 'UNACCEPTED_PAST_START', sourceId: ids(index), decisionSinceAt: '2026-11-30T08:00:00.000Z' });
  if (offer) caseRows.push({ kind: 'ASSIGNMENT_OFFER', sourceId: sourceIds(index), decisionSinceAt: '2026-11-29T14:00:00.000Z', state: 'DECLINED', assigneeId: ids(90), urgency: null, acceptanceDueAt: '2026-11-30T12:00:00.000Z', closeReason: 'SCHEDULE_CONFLICT' });
  if (request) caseRows.push({ kind: 'CHANGE_REQUEST', sourceId: sourceIds(index), decisionSinceAt: '2026-11-29T15:00:00.000Z', reasonCode: 'CUSTOMER_POSTPONED' });
  if (pastStart) caseRows.push({ kind: 'UNACCEPTED_PAST_START', sourceId: ids(index), decisionSinceAt: '2026-11-30T08:00:00.000Z' });
  if (level === 'WATCH' && !caseRows.some((entry) => entry.kind === 'ASSIGNMENT_OFFER')) {
    caseRows.push({ kind: 'ASSIGNMENT_OFFER', sourceId: sourceIds(index), decisionSinceAt: '2026-11-29T14:00:00.000Z', state: 'DECLINED', assigneeId: ids(90), urgency: null, acceptanceDueAt: '2026-11-30T12:00:00.000Z', closeReason: 'SCHEDULE_CONFLICT' });
  }
  const reasons = level === 'CRITICAL'
    ? [{ code: 'APPOINTMENT_END_REACHED_UNACCEPTED', level, source: 'SCHEDULE', sourceId: ids(index), facts: { scheduledAt: '2026-11-30T07:30:00.000Z', scheduledEndsAt: '2026-11-30T08:30:00.000Z', boundaryAt: '2026-11-30T08:30:00.000Z' } }]
    : level === 'HIGH'
      ? [{ code: 'APPOINTMENT_APPROACHING_UNRESOLVED', level, source: 'SCHEDULE', sourceId: ids(index), facts: { scheduledAt: '2026-11-30T09:30:00.000Z', scheduledEndsAt: '2026-11-30T10:30:00.000Z', boundaryAt: '2026-11-30T09:30:00.000Z' } }]
      : level === 'WATCH'
        ? [{ code: 'OFFER_DECLINED', level, source: 'OFFER', sourceId: sourceIds(index), facts: { state: 'DECLINED', decisionSinceAt: '2026-11-29T14:00:00.000Z', boundaryAt: null } }]
        : level === 'UNKNOWN'
          ? [
              { code: 'MISSING_PLANNED_START', level, source: 'SCHEDULE', sourceId: ids(index), facts: { scheduledAt: null, scheduledEndsAt: null, boundaryAt: null } },
              { code: 'MISSING_PLANNED_END', level, source: 'SCHEDULE', sourceId: ids(index), facts: { scheduledAt: null, scheduledEndsAt: null, boundaryAt: null } },
              { code: 'MISSING_OFFER', level, source: 'OFFER', sourceId: null, facts: { state: null, urgentReason: null, acceptanceDueAt: null, decisionSinceAt: null, boundaryAt: null } },
            ]
          : [];
  const startsAt = level === 'HIGH' ? '2026-11-30T09:30:00.000Z'
    : level === 'CRITICAL' ? '2026-11-30T07:30:00.000Z'
      : pastStart ? '2026-11-30T08:00:00.000Z'
        : appointment ? '2026-11-30T10:00:00.000Z'
          : ['WATCH', 'NORMAL'].includes(level) ? '2026-12-02T10:00:00.000Z' : null;
  return {
    jobCardId: ids(index), jobPath: `/jobs/${ids(index)}`,
    title: appointment ? 'Anadolu Dental cihaz teslimatı' : `Anadolu Dental ${index} ${offer ? 'ekip görevlendirmesi' : request ? 'teslimat saat talebi' : 'evrak takibi'}`,
    type: appointment || ['UNKNOWN', 'WATCH', 'NORMAL'].includes(level)
      ? 'PRODUCT_DELIVERY' : kind === 'UNACCEPTED_PAST_START' ? 'SALES_MEETING' : 'GENERAL_TASK',
    status: appointment ? 'NEW' : request ? 'ACCEPTED' : 'NEW',
    priority: index % 3 === 0 ? 'urgent' : index % 3 === 1 ? 'high' : 'normal',
    customer: { id: ids(50), name: 'Anadolu Dental Polikliniği' },
    assignee: { id: ids(90), name: 'Ayşe Personel', active: true },
    scheduledAt: startsAt,
    scheduledEndsAt: startsAt === null ? null : new Date(Date.parse(startsAt) + 60 * 60_000).toISOString(),
    proposal: null,
    recoveryRisk: { policyVersion: 1, evaluatedAt, nextEvaluationAt: null, overallLevel: level, reasons },
    decisionSinceAt: '2026-11-29T14:00:00.000Z',
    cases: caseRows,
    ...overrides,
  };
}

// Single job may retain multiple source cases. Seven jobs exceed the three-row
// Jobs preview and cover each filter plus risk levels without fabricating rows
// from reasons. Counts describe the complete fixture, not current page size.
const allItems = [
  makeItem(1, 'APPOINTMENT_RISK', 'CRITICAL', { cases: [
    { kind: 'UNACCEPTED_PAST_START', sourceId: ids(1), decisionSinceAt: '2026-11-30T08:00:00.000Z' },
    { kind: 'ASSIGNMENT_OFFER', sourceId: sourceIds(1), decisionSinceAt: '2026-11-29T14:00:00.000Z', state: 'DECLINED', assigneeId: ids(90), urgency: null, acceptanceDueAt: '2026-11-30T12:00:00.000Z', closeReason: 'SCHEDULE_CONFLICT' },
  ] }),
  makeItem(2, 'CHANGE_REQUEST', 'HIGH'),
  makeItem(3, 'ASSIGNMENT_OFFER', 'WATCH'),
  makeItem(4, 'CHANGE_REQUEST', 'UNKNOWN'),
  makeItem(5, 'CHANGE_REQUEST', 'NOT_APPLICABLE'),
  makeItem(6, 'ASSIGNMENT_OFFER', 'NORMAL'),
  makeItem(7, 'APPOINTMENT_RISK', 'WATCH'),
  ...Array.from({ length: 23 }, (_, offset) => {
    const index = offset + 8;
    const kinds = ['CHANGE_REQUEST', 'ASSIGNMENT_OFFER', 'APPOINTMENT_RISK', 'UNACCEPTED_PAST_START'];
    const levels = ['WATCH', 'HIGH', 'NORMAL', 'UNKNOWN'];
    return makeItem(index, kinds[offset % kinds.length], levels[offset % levels.length]);
  }),
];
const filterValues = ['ALL', 'APPOINTMENT_RISK', 'CHANGE_REQUEST', 'ASSIGNMENT_OFFER', 'UNACCEPTED_PAST_START'];
function filteredItems(filter) {
  if (!filter || filter === 'ALL') return allItems;
  if (filter === 'APPOINTMENT_RISK') return allItems.filter((item) => ['WATCH', 'HIGH', 'CRITICAL'].includes(item.recoveryRisk.overallLevel));
  return allItems.filter((item) => item.cases.some((entry) => entry.kind === filter));
}
function responseFor(url) {
  const filter = url.searchParams.get('filter') ?? 'ALL';
  const list = filteredItems(filter);
  const limit = Number(url.searchParams.get('limit') ?? 25);
  const cursor = url.searchParams.get('cursor');
  const offset = cursor ? Number(cursor) : 0;
  const items = list.slice(offset, offset + limit);
  return {
    evaluatedAt, nextRefreshAt: '2026-11-30T09:30:00.000Z', policyVersion: 1,
    items, nextCursor: offset + limit < list.length ? String(offset + limit) : null,
    totals: { jobs: allItems.length, cases: allItems.reduce((sum, item) => sum + item.cases.length, 0) },
    filterCounts: {
      ALL: allItems.length,
      APPOINTMENT_RISK: allItems.filter((item) => ['WATCH', 'HIGH', 'CRITICAL'].includes(item.recoveryRisk.overallLevel)).length,
      CHANGE_REQUEST: allItems.filter((item) => item.cases.some((c) => c.kind === 'CHANGE_REQUEST')).length,
      ASSIGNMENT_OFFER: allItems.filter((item) => item.cases.some((c) => c.kind === 'ASSIGNMENT_OFFER')).length,
      UNACCEPTED_PAST_START: allItems.filter((item) => item.cases.some((c) => c.kind === 'UNACCEPTED_PAST_START')).length,
    },
  };
}

const matrix = [
  { name: 'small-mobile', width: 320, height: 800 },
  { name: 'standard-phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'text-200', width: 390, height: 844, textScale: 200 },
  { name: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4 },
  { name: 'reduced-motion', width: 390, height: 844, motion: 'reduce' },
];
const scenario = process.env.RESCUE_005B_SCENARIO ?? 'ready';
assert.ok(['ready', 'empty', 'error', 'stale', 'loading'].includes(scenario), `Unknown RESCUE_005B_SCENARIO: ${scenario}`);
const baselineOnly = process.env.RESCUE_005B_BASELINE_ONLY === '1';
const report = {
  feature: 'RESCUE-005/B', source: process.env.CONNECTED_VISUAL_SOURCE ?? gitHead,
  gitHead, sourceFileHashes,
  generatedAt: new Date().toISOString(), fixedClock, timezone: 'Europe/Istanbul',
  runner: 'web/scripts/rescue-005b-intervention-acceptance.mjs', scenario,
  mocked: ['GET /api/auth/me (MANAGER)', 'GET /api/job-cards/interventions (synthetic JOB-016 DTO)', 'local synthetic EventSource carrying canonical servora.change envelopes'],
  selectorContract: {
    root: '[data-intervention-center="true"]', card: '[data-intervention-card]',
    filter: '[data-intervention-filter]', phase: '[data-intervention-phase="active"]',
    state: '[data-intervention-state]', filters: ['all', 'appointment-risk', 'staff-requests', 'offers', 'unaccepted'],
    entryAction: 'İşi incele', navigation: 'Müdahale Merkezi',
  },
  fixture: { jobs: allItems.length, cases: allItems.reduce((sum, item) => sum + item.cases.length, 0), filterValues },
  captures: [], checks: [], dialogs: [], limitations: [
    'STAFF denial presentation is not authorization proof; this runner authenticates a synthetic MANAGER.',
    '400% reflow is emulated by 320×225 CSS px with deviceScaleFactor 4; it is not browser zoom.',
    'Realtime uses a local synthetic EventSource, not a live server connection.',
  ],
};

function box(rect) { return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom } : null; }
async function installApi(page) {
  const calls = [];
  let releaseLoading;
  const loadingGate = new Promise((resolve) => { releaseLoading = resolve; });
  let cursorGateArmed = false;
  let releaseCursorGate;
  let cursorGate = new Promise((resolve) => { releaseCursorGate = resolve; });
  let resolveCursorHandled;
  let cursorHandled = Promise.resolve();
  const changeRows = Array.from({ length: 3 }, (_, i) => ({
    changeRequestId: sourceIds(i + 40), jobCardId: ids(i + 40),
    jobTitle: `Anadolu Dental teslimat saat talebi ${i + 1}`, jobType: 'PRODUCT_DELIVERY',
    jobStatus: 'ACCEPTED', reasonCode: 'CUSTOMER_POSTPONED', reasonText: 'Fixture only',
    requestedAt: `2026-11-29T1${i}:00:00.000Z`, requestedBy: { id: ids(90), name: 'Ayşe Personel' },
    customer: { id: ids(50), name: 'Anadolu Dental Polikliniği' }, jobPath: `/jobs/${ids(i + 40)}`,
  }));
  const offerRows = Array.from({ length: 3 }, (_, i) => ({
    jobCardId: ids(i + 50), jobTitle: `Anadolu Dental ekip görevlendirmesi ${i + 1}`,
    jobType: 'PRODUCT_DELIVERY', offerId: sourceIds(i + 50), state: 'DECLINED',
    closeReason: 'SCHEDULE_CONFLICT', closeText: 'Fixture only', acceptanceDueAt: '2026-11-30T12:00:00.000Z',
    urgentReason: null, scheduledAt: '2026-11-30T10:00:00.000Z', proposedScheduledAt: null,
    assignee: { id: ids(90), name: 'Ayşe Personel' }, customer: { id: ids(50), name: 'Anadolu Dental Polikliniği' }, jobPath: `/jobs/${ids(i + 50)}`,
  }));
  const pastStartRows = Array.from({ length: 3 }, (_, i) => ({
    jobCardId: ids(i + 60), title: `Anadolu Dental kabul bekleyen iş ${i + 1}`,
    type: 'SALES_MEETING', jobPath: `/jobs/${ids(i + 60)}`,
    assignee: { id: ids(90), name: 'Ayşe Personel', active: true }, scheduledAt: '2026-11-30T08:00:00.000Z',
    elapsedSeconds: 3600, hasOpenChangeRequest: false,
  }));
  page.on('pageerror', (error) => report.checks.push({ name: 'pageerror', status: 'failed', detail: error.message }));
  page.on('dialog', async (dialog) => { report.dialogs.push({ type: dialog.type(), message: dialog.message() }); await dialog.dismiss(); });
  await page.addInitScript(() => {
    const sources = [];
    class SyntheticEventSource {
      listeners = new Map();
      constructor(url) { this.url = url; sources.push(this); }
      addEventListener(type, callback) { const list = this.listeners.get(type) ?? []; list.push(callback); this.listeners.set(type, list); }
      removeEventListener(type, callback) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== callback)); }
      close() {}
      emit(type, data) { for (const callback of this.listeners.get(type) ?? []) callback(new MessageEvent(type, { data })); }
    }
    Object.defineProperty(window, 'EventSource', { configurable: true, value: SyntheticEventSource });
    window.__emitServoraChange = (envelope) => sources.at(-1)?.emit('servora.change', JSON.stringify(envelope));
    window.__emitServoraOpen = () => sources.at(-1)?.emit('open', '');
  });
  await page.clock.setFixedTime(new Date(fixedClock));
  await page.route('**/api/**', async (route) => {
    const req = route.request(); const url = new URL(req.url()); const path = url.pathname;
    calls.push({ method: req.method(), path, query: url.search });
    if (req.method() === 'GET' && path === '/api/auth/me') return route.fulfill({ json: { user: manager } });
    if (req.method() === 'GET' && path === '/api/notifications/unread-count') return route.fulfill({ json: { unreadCount: 0 } });
    if (req.method() === 'GET' && path === '/api/web-push/status') return route.fulfill({ json: { enabled: false, subscribed: false, vapidPublicKey: null } });
    if (req.method() === 'GET' && path === '/api/job-cards/change-requests/open') return route.fulfill({ json: { items: changeRows, total: changeRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards/assignment-offers/needs-action') return route.fulfill({ json: { items: offerRows, total: offerRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards/pending-acceptance/past-start') return route.fulfill({ json: { items: pastStartRows, total: pastStartRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards') return route.fulfill({ json: { items: [], total: 0, limit: 25, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards/interventions') {
      if (scenario === 'loading') await loadingGate;
      if (scenario === 'error') return route.fulfill({ status: 503, json: { error: 'Müdahale listesi alınamadı.' } });
      if (url.searchParams.has('cursor') && cursorGateArmed) {
        cursorGateArmed = false;
        await cursorGate;
        resolveCursorHandled?.();
      }
      const result = responseFor(url);
      if (scenario === 'empty') result.items = [];
      return route.fulfill({ json: result, headers: { 'cache-control': 'private, no-store' } });
    }
    if (req.method() === 'GET' && /^\/api\/job-cards\/[0-9a-f-]+$/.test(path)) {
      const item = allItems.find((x) => x.jobPath === path);
      const offerCase = item?.cases.find((entry) => entry.kind === 'ASSIGNMENT_OFFER');
      return route.fulfill({ status: 200, json: item ? {
        id: item.jobCardId, organizationId, organizationTimezone: 'Europe/Istanbul',
        type: item.type, status: item.status, version: 1, engagementKind: null,
        title: item.title, description: null, customerId: item.customer?.id ?? null,
        contactId: null, customer: item.customer, contact: null,
        assignedTo: item.assignee?.id ?? null, assignee: item.assignee,
        createdBy: manager.id, priority: item.priority, dueDate: null,
        scheduledAt: item.scheduledAt, scheduledEndsAt: item.scheduledEndsAt,
        followUpContext: null, hasOpenOverdueIncident: false, correctionDueAt: null,
        assignmentOffer: offerCase ? {
          id: offerCase.sourceId, state: 'DECLINED', openedAt: '2026-11-29T13:00:00.000Z',
          acceptanceDueAt: offerCase.acceptanceDueAt, urgentReason: null,
          assignee: item.assignee, closedAt: '2026-11-29T14:00:00.000Z',
          closeReason: 'SCHEDULE_CONFLICT', closeText: 'Fixture only',
          suggestedSolution: 'REASSIGN', proposedScheduledAt: null,
          proposedScheduledEndsAt: null, proposalAcceptedAt: null,
        } : null,
        changeRequest: null,
        recoveryRisk: item.recoveryRisk,
        recoveryTiming: { evaluatedAt, proposalStatus: 'NONE', scheduledStartPassed: false, scheduledEndPassed: false, durations: { assignmentResponseDeadlineDeltaMs: null, scheduledStartDeltaMs: null, scheduledEndDeltaMs: null } },
        workflowContext: { allowedCommands: [], allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'], lifecycle: { createdAt: '2026-11-29T08:00:00.000Z', acceptedAt: null, acceptedBy: null, startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null, revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null, cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null }, submissionReadiness: null },
      } : {} });
    }
    if (req.method() === 'GET' && /^\/api\/job-cards\/[0-9a-f-]+\/recovery-staff-candidates$/.test(path)) {
      const jobId = path.split('/')[3];
      return route.fulfill({ json: {
        jobCardId: jobId, jobVersion: 1, scheduledAt: '2026-11-30T07:30:00.000Z',
        scheduledEndsAt: '2026-11-30T08:30:00.000Z', items: [{ id: ids(91), name: 'Deniz Personel', availability: 'AVAILABLE' }],
        limit: 25, offset: 0, hasMore: false,
      } });
    }
    return route.fulfill({ status: 404, json: { error: 'Unexpected API request', path } });
  });
  return {
    calls,
    releaseLoading() { releaseLoading?.(); },
    armCursorGate() {
      cursorGateArmed = true;
      cursorGate = new Promise((resolve) => { releaseCursorGate = resolve; });
      cursorHandled = new Promise((resolve) => { resolveCursorHandled = resolve; });
    },
    releaseCursorGate() { releaseCursorGate?.(); },
    waitCursorHandled() { return cursorHandled; },
  };
}

const viteAllowDirs = [repoRoot];
const webNodeModules = resolve(scriptDir, '../node_modules');
if (existsSync(webNodeModules)) viteAllowDirs.push(realpathSync(webNodeModules));
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, fs: { allow: viteAllowDirs } }, logLevel: 'error' });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch();
  report.browser = browser.version();
  const baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  if (baselineOnly) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: report.timezone, serviceWorkers: 'block' });
    const page = await context.newPage();
    const api = await installApi(page);
    await page.goto(`${baseUrl}/jobs`);
    await page.locator('[data-job-attention="true"]').waitFor({ timeout: 10_000 });
    await page.evaluate(() => document.fonts.ready);
    const jobsPanel = await page.evaluate(() => {
      const rect = (element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom }; };
      const links = [...document.querySelectorAll('a[href]')];
      const jobs = links.find((link) => new URL(link.href).pathname === '/jobs');
      const firstScreenActions = [...document.querySelectorAll('a,button,[role="button"]')]
        .filter((element) => element.getBoundingClientRect().top < innerHeight)
        .map((element) => ({ label: element.getAttribute('aria-label') || element.textContent.trim(), ...rect(element) }));
      const panel = document.querySelector('[data-job-attention="true"]');
      return { viewport: [innerWidth, innerHeight], documentWidth: document.documentElement.scrollWidth, jobsNavigation: jobs ? { label: jobs.textContent.trim(), ...rect(jobs) } : null, panel: panel ? { text: panel.innerText.slice(0, 500), ...rect(panel), disclosureOpen: panel.querySelector('details')?.open ?? null } : null, firstScreenActions };
    });
    const screenshot = 'jobs-panel-baseline-phone.png';
    await page.screenshot({ path: resolve(shots, screenshot), fullPage: false, animations: 'disabled' });
    report.jobsPanelBaseline = { screenshot: `screenshots/${screenshot}`, ...jobsPanel, apiCalls: api.calls };
    await context.close();
  }
  for (const sample of matrix) {
    if (baselineOnly) break;
    const context = await browser.newContext({
      viewport: { width: sample.width, height: sample.height }, deviceScaleFactor: sample.dpr ?? 1,
      locale: 'tr-TR', timezoneId: report.timezone, reducedMotion: sample.motion ?? 'no-preference', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const api = await installApi(page);
    await page.goto(`${baseUrl}/jobs/interventions`);
    if (sample.textScale) await page.addStyleTag({ content: `html { font-size: ${sample.textScale}%; }` });
    const root = page.locator('[data-intervention-center="true"]');
    await root.waitFor({ timeout: 15_000 });
    if (scenario === 'loading') await page.locator('[data-intervention-state="loading"]').waitFor({ timeout: 5_000 });
    else {
      await page.locator('[data-intervention-state="ready"], [data-intervention-state="empty"], [data-intervention-state="error"]').waitFor({ timeout: 15_000 });
      if (scenario === 'stale') {
        await page.evaluate(() => window.__emitServoraChange({
          id: '1', type: 'job.updated', entity: { type: 'job-card', id: '10000000-0000-4000-8000-000000000001' },
          resourceKeys: ['job-list'], occurredAt: '2026-11-30T09:01:00.000Z',
        }));
        await page.locator('[data-intervention-state="stale"]').waitFor({ timeout: 5_000 });
      }
    }
    await page.evaluate(() => document.fonts.ready);
    const geometry = await page.evaluate(() => {
      const root = document.querySelector('[data-intervention-center="true"]');
      const cards = [...document.querySelectorAll('[data-intervention-card]')];
      const buttons = [...(root?.querySelectorAll('button,a,[role="button"]') ?? [])];
      const rect = (node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return {
        viewport: [innerWidth, innerHeight], documentWidth: document.documentElement.scrollWidth,
        state: root?.getAttribute('data-intervention-state'), cards: cards.length,
        headings: [...root.querySelectorAll('h1,h2,h3')].map((x) => x.textContent.trim()),
        targets: buttons.map((x) => ({ label: x.getAttribute('aria-label') || x.textContent.trim(), ...rect(x) })),
        cardRects: cards.map(rect), rootRect: rect(root),
        filters: [...root.querySelectorAll('[data-intervention-filter]')].map((x) => ({ value: x.getAttribute('data-intervention-filter'), ...rect(x) })),
        navLinks: [...document.querySelectorAll('a[href]')].map((x) => ({ href: x.getAttribute('href'), label: x.textContent.trim() })),
        fonts: [...document.fonts].filter((x) => x.status === 'loaded').map((x) => x.family),
      };
    });
    const screenshot = `intervention-${sample.name}-${scenario}.png`;
    await page.screenshot({ path: resolve(shots, screenshot), fullPage: false, animations: 'disabled' });
    const record = { ...sample, scenario, screenshot: `screenshots/${screenshot}`, ...geometry, apiCalls: api.calls };
    report.captures.push(record);
    assert.ok(geometry.documentWidth <= sample.width + 1, `${sample.name}: horizontal page overflow (${geometry.documentWidth}px)`);
    assert.ok(geometry.navLinks.some((x) => x.href === '/jobs'), `${sample.name}: Jobs navigation missing`);
    if (scenario === 'ready') assert.ok(geometry.cards > 0, `${sample.name}: fixture did not render cards`);
    for (const target of geometry.targets) assert.ok(target.width >= 44 && target.height >= 44, `${sample.name}: target under 44px: ${target.label}`);
    assert.ok(api.calls.some((x) => x.path === '/api/job-cards/interventions'), `${sample.name}: no JOB-016 request`);
    api.releaseLoading();
    await context.close();
  }

  // Standard-phone interaction checks: filter semantics, page continuation,
  // canonical detail navigation and list return. More complex drawer behaviors
  // remain covered by the shared recovery acceptance runner.
  if (!baselineOnly && scenario === 'ready') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: report.timezone, serviceWorkers: 'block' });
  const page = await context.newPage(); const api = await installApi(page); const calls = api.calls;
  await page.goto(`${baseUrl}/jobs/interventions`);
  const root = page.locator('[data-intervention-center="true"]'); await root.waitFor();
  await page.locator('[data-intervention-state="ready"]').waitFor();
  const initialCards = await root.locator('[data-intervention-card]').count();
  const appointmentFilter = root.locator('[data-intervention-filter="appointment-risk"]');
  const appointmentResponse = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/job-cards/interventions' && new URL(response.url()).searchParams.get('filter') === 'APPOINTMENT_RISK');
  await appointmentFilter.click();
  const appointmentPayload = await (await appointmentResponse).json();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, appointmentPayload.items.length);
  const appointmentCards = await root.locator('[data-intervention-card]').count();
  assert.ok(appointmentCards < initialCards, 'appointment risk filter must narrow fixture rows');
  assert.ok(calls.some((x) => x.query.includes('filter=APPOINTMENT_RISK')), 'filter must request server-filtered JOB-016 data');
  report.checks.push({ name: 'overlapping server filter', status: 'passed', initialCards, appointmentCards });
  const allResponse = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/job-cards/interventions' && (new URL(response.url()).searchParams.get('filter') ?? 'ALL') === 'ALL' && !new URL(response.url()).searchParams.has('cursor'));
  await root.locator('[data-intervention-filter="all"]').click();
  const allPayload = await (await allResponse).json();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, allPayload.items.length);
  const loadMore = page.getByRole('button', { name: /Daha fazla yükle/i });
  assert.ok(await loadMore.isVisible(), '30-row queue fixture must expose bounded pagination');
  const firstPageCount = await root.locator('[data-intervention-card]').count();
  api.armCursorGate();
  const appendRequest = page.waitForRequest((request) => request.method() === 'GET' && new URL(request.url()).pathname === '/api/job-cards/interventions' && new URL(request.url()).searchParams.has('cursor'));
  const appendAborted = page.waitForEvent('requestfailed', (request) => request.method() === 'GET' && new URL(request.url()).pathname === '/api/job-cards/interventions' && new URL(request.url()).searchParams.has('cursor'));
  await loadMore.click();
  await appendRequest;
  await page.evaluate(() => window.__emitServoraChange({
    id: '1', type: 'job.updated', entity: { type: 'job-card', id: '10000000-0000-4000-8000-000000000001' },
    resourceKeys: ['job-list'], occurredAt: '2026-11-30T09:01:00.000Z',
  }));
  await page.getByRole('button', { name: /Listeyi yenile/ }).waitFor({ timeout: 5_000 });
  const rowsWhileStale = await root.locator('[data-intervention-card]').count();
  assert.equal(rowsWhileStale, firstPageCount, 'realtime invalidation must preserve current rows while append is pending');
  assert.equal(await loadMore.isDisabled(), true, 'stale queue must disable further paging');
  await page.screenshot({ path: resolve(shots, 'intervention-realtime-stale-phone.png'), fullPage: false, animations: 'disabled' });
  const canceledAppend = await appendAborted;
  assert.ok(canceledAppend.failure(), 'realtime invalidation aborts the in-flight continuation read');
  api.releaseCursorGate();
  await api.waitCursorHandled();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, firstPageCount);
  const refreshResponse = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/job-cards/interventions' && !new URL(response.url()).searchParams.has('cursor'));
  await page.getByRole('button', { name: /Listeyi yenile/ }).click();
  const refreshedPayload = await (await refreshResponse).json();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, refreshedPayload.items.length);
  const refreshCall = calls.filter((x) => x.path === '/api/job-cards/interventions').at(-1);
  assert.ok(refreshCall && !new URLSearchParams(refreshCall.query).has('cursor'), 'stale refresh must request a new first page');
  report.checks.push({ name: 'pagination invalidated during pending append', status: 'passed', firstPageCount, rowsWhileStale, requestFailure: canceledAppend.failure() });
  report.checks.push({ name: 'job-list realtime stale and cursorless refresh', status: 'passed', refreshQuery: refreshCall.query, screenshot: 'screenshots/intervention-realtime-stale-phone.png' });
  const firstAction = root.getByRole('link', { name: 'İşi incele' }).first();
  await firstAction.click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]+/);
  await page.locator('[data-manager-recovery-trigger="true"]').waitFor({ timeout: 10_000 });
  report.checks.push({ name: 'canonical job-detail navigation', status: 'passed', url: new URL(page.url()).pathname });
  await page.locator('[data-manager-recovery-trigger="true"]').click();
  const recoveryDrawer = page.locator('[data-servora-form-drawer] [role="dialog"]');
  await recoveryDrawer.locator('[data-manager-recovery-form="true"]').waitFor({ timeout: 10_000 });
  await page.screenshot({ path: resolve(shots, 'intervention-existing-recovery-drawer-phone.png'), fullPage: false, animations: 'disabled' });
  report.checks.push({ name: 'existing ManagerRecoveryDrawer reached from intervention card', status: 'passed', title: await recoveryDrawer.locator('h1,h2,h3').first().textContent() });
  const returnRefresh = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/job-cards/interventions' && !new URL(response.url()).searchParams.has('cursor'));
  await page.goBack();
  const returnPayload = await (await returnRefresh).json();
  await root.waitFor();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, returnPayload.items.length);
  report.checks.push({ name: 'return to queue canonical first-page refresh', status: 'passed', itemCount: returnPayload.items.length });
  report.interactionApiCalls = calls;
  report.checks.push({ name: 'shared recovery drawer conditional/pending/receipt', status: 'not run', command: 'CONNECTED_VISUAL_D3B=1 node scripts/connected-workflows-recovery-acceptance.mjs' });
  await context.close();
  }
} finally {
  if (browser) await browser.close();
  await vite.close();
}

const allApiCalls = [
  ...(report.jobsPanelBaseline?.apiCalls ?? []),
  ...report.captures.flatMap((capture) => capture.apiCalls),
  ...(report.interactionApiCalls ?? []),
];
const knownApiPath = (path) => new Set([
  '/api/auth/me', '/api/notifications/unread-count', '/api/web-push/status',
  '/api/job-cards/change-requests/open', '/api/job-cards/assignment-offers/needs-action',
  '/api/job-cards/pending-acceptance/past-start', '/api/job-cards', '/api/job-cards/interventions',
]).has(path) || /^\/api\/job-cards\/[0-9a-f-]+(?:\/recovery-staff-candidates)?$/.test(path);
const unexpectedApiCalls = allApiCalls.filter((call) => call.method !== 'GET' || !knownApiPath(call.path));
report.unexpectedApiCalls = unexpectedApiCalls;
writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
assert.deepEqual(unexpectedApiCalls, [], 'visual runner observed an unexpected API request or mutation');
assert.deepEqual(report.checks.filter((check) => check.status === 'failed'), [], 'browser reported a page error');
assert.deepEqual(report.dialogs, [], 'visual runner observed an unexpected browser dialog');
console.log(JSON.stringify({ evidence, captures: report.captures.length, checks: report.checks.length, browser: report.browser }, null, 2));
