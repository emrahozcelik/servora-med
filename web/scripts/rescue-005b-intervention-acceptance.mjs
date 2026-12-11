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
import { createServer, preview } from 'vite';
import { runHistoryAcceptance } from './rescue-005c4a-history-acceptance.mjs';
import { runTrackingAcceptance } from './rescue-005c4b-tracking-acceptance.mjs';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '../..');
const historyOnly = process.env.RESCUE_005C4A_HISTORY === '1';
const trackingOnly = process.env.RESCUE_005C4B_TRACKING === '1';
const sourcePaths = [
  'web/scripts/rescue-005b-intervention-acceptance.mjs',
  'web/src/App.tsx', 'web/src/AppShell.tsx',
  'web/src/jobs/InterventionCenterPage.tsx', 'web/src/jobs/intervention-center.css',
  'web/src/jobs/useInterventionQueue.ts', 'web/src/jobs/useInterventionFeed.ts', 'web/src/jobs/intervention-queue-api.ts',
  ...(trackingOnly ? [
    'web/scripts/rescue-005c4b-tracking-acceptance.mjs',
    'web/src/jobs/InterventionTrackingView.tsx', 'web/src/jobs/intervention-tracking-api.ts',
  ] : []),
  ...(historyOnly || trackingOnly ? [
    'web/scripts/rescue-005c4a-history-acceptance.mjs',
    'web/src/jobs/InterventionHistoryView.tsx', 'web/src/jobs/intervention-history-api.ts',
    'web/src/jobs/useInterventionHistory.ts', 'web/src/jobs/intervention-return.ts',
    'web/src/ui/antd/SettingsTabs.tsx', 'web/src/ui/WheelDateTimeField.tsx', 'web/src/ui/wheel-picker.css', 'web/src/styles.css',
  ] : []),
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

const assignee = { id: ids(90), name: 'Ayşe Personel', active: true };
const customer = { id: ids(50), name: 'Anadolu Dental Polikliniği' };
const declinedAt = '2026-11-29T14:00:00.000Z';
const requestedAt = '2026-11-29T15:00:00.000Z';
const declined = (index, assigneeId = assignee.id) => ({
  kind: 'ASSIGNMENT_OFFER', sourceId: sourceIds(index), decisionSinceAt: declinedAt,
  state: 'DECLINED', assigneeId, urgency: null, acceptanceDueAt: '2026-11-30T06:30:00.000Z',
  closeReason: 'SCHEDULE_CONFLICT',
});
const requestCase = (index) => ({
  kind: 'CHANGE_REQUEST', sourceId: sourceIds(index + 100), decisionSinceAt: requestedAt,
  reasonCode: 'CUSTOMER_POSTPONED',
});
const pastStartCase = (index, start) => ({
  kind: 'UNACCEPTED_PAST_START', sourceId: ids(index), decisionSinceAt: start,
});
const scheduleReason = (id, code, level, scheduledAt, scheduledEndsAt, boundaryAt) => ({
  code, level, source: 'SCHEDULE', sourceId: ids(id), facts: { scheduledAt, scheduledEndsAt, boundaryAt },
});
const offerReason = (offer, boundaryAt) => ({
  code: 'OFFER_DECLINED', level: 'WATCH', source: 'OFFER', sourceId: offer.sourceId,
  facts: { state: offer.state, urgentReason: null, acceptanceDueAt: offer.acceptanceDueAt,
    decisionSinceAt: offer.decisionSinceAt, boundaryAt },
});
const requestReason = (request, boundaryAt) => ({
  code: 'OPEN_CHANGE_REQUEST', level: 'WATCH', source: 'CHANGE_REQUEST', sourceId: request.sourceId,
  facts: { requestedAt: request.decisionSinceAt, boundaryAt },
});
function row(index, title, cases, overallLevel, reasons = [], fields = {}) {
  return {
    jobCardId: ids(index), jobPath: `/jobs/${ids(index)}`, title, customer, assignee,
    type: 'PRODUCT_DELIVERY', status: 'NEW', priority: 'normal',
    scheduledAt: null, scheduledEndsAt: null, proposal: null,
    recoveryRisk: { policyVersion: 1, evaluatedAt, nextEvaluationAt: null, overallLevel, reasons },
    decisionSinceAt: cases.map((entry) => entry.decisionSinceAt).sort()[0],
    cases, ...fields,
  };
}

const started = '2026-11-30T07:30:00.000Z';
const ended = '2026-11-30T08:30:00.000Z';
const upcoming = '2026-11-30T09:30:00.000Z';
const upcomingEnd = '2026-11-30T10:30:00.000Z';
const later = '2026-12-02T10:00:00.000Z';
const laterEnd = '2026-12-02T11:00:00.000Z';
const allItems = [
  row(1, 'İmplant seti teslimatı', [declined(1), requestCase(1)], 'CRITICAL', [
    scheduleReason(1, 'APPOINTMENT_END_REACHED_UNACCEPTED', 'CRITICAL', started, ended, ended),
    offerReason(declined(1), started), requestReason(requestCase(1), started),
  ], { scheduledAt: started, scheduledEndsAt: ended, priority: 'high',
    proposal: { offerId: sourceIds(1), scheduledAt: later, scheduledEndsAt: laterEnd } }),
  row(2, 'Protez numunesi teslimatı', [requestCase(2)], 'HIGH', [
    scheduleReason(2, 'APPOINTMENT_APPROACHING_UNRESOLVED', 'HIGH', upcoming, upcomingEnd, upcoming),
    requestReason(requestCase(2), upcoming),
  ], { status: 'ACCEPTED', scheduledAt: upcoming, scheduledEndsAt: upcomingEnd }),
  row(3, 'Ölçü malzemesi teslimatı', [declined(3)], 'WATCH', [offerReason(declined(3), later)],
    { scheduledAt: later, scheduledEndsAt: laterEnd }),
  row(4, 'Sterilizasyon sarfı teslimatı', [declined(4, ids(92))], 'UNKNOWN', [
    scheduleReason(4, 'MISSING_PLANNED_START', 'UNKNOWN', null, null, null),
    scheduleReason(4, 'MISSING_PLANNED_END', 'UNKNOWN', null, null, null),
    { code: 'MISSING_OFFER', level: 'UNKNOWN', source: 'OFFER', sourceId: null,
      facts: { state: null, urgentReason: null, acceptanceDueAt: null, decisionSinceAt: null, boundaryAt: null } },
  ]),
  row(5, 'Stok sayımı', [pastStartCase(5, started)], 'NOT_APPLICABLE', [],
    { type: 'GENERAL_TASK', scheduledAt: started, scheduledEndsAt: ended }),
  ...Array.from({ length: 25 }, (_, offset) => {
    const index = offset + 6;
    return row(index, `Teslimat hazırlığı ${offset + 1}`, [requestCase(index)], 'NOT_APPLICABLE', [],
      { type: 'GENERAL_TASK', status: 'IN_PROGRESS' });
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
  feature: trackingOnly ? 'RESCUE-005/C4-b' : historyOnly ? 'RESCUE-005/C4-a' : 'RESCUE-005/B',
  source: process.env.CONNECTED_VISUAL_SOURCE ?? gitHead,
  gitHead, sourceFileHashes,
  generatedAt: new Date().toISOString(), fixedClock, timezone: 'Europe/Istanbul',
  runner: 'web/scripts/rescue-005b-intervention-acceptance.mjs', scenario,
  mocked: ['GET /api/auth/me (synthetic MANAGER/ADMIN/STAFF)', 'GET /api/job-cards/interventions and related Jobs GETs (synthetic DTOs)', 'local synthetic EventSource carrying canonical servora.change envelopes'],
  selectorContract: {
    root: '[data-intervention-center="true"]', card: '[data-intervention-card]',
    filter: '[data-intervention-filter]', phase: '[data-intervention-phase="active"]',
    state: '[data-intervention-state]', filters: ['all', 'appointment-risk', 'staff-requests', 'offers', 'unaccepted'],
    entryAction: 'İşi incele', navigation: 'Müdahale Merkezi',
  },
  fixture: { jobs: allItems.length, cases: allItems.reduce((sum, item) => sum + item.cases.length, 0), filterValues },
  captures: [], checks: [], dialogs: [], limitations: [
    'Role checks verify UI presentation with synthetic sessions. The JOB-016 server suite verifies authorization.',
    '400% reflow is emulated by 320×225 CSS px with deviceScaleFactor 4; it is not browser zoom.',
    'Realtime uses a local synthetic EventSource, not a live server connection.',
  ],
};

function box(rect) { return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom } : null; }
async function installApi(page, { actor = manager, emptyPanel = false, extraDetails = [] } = {}) {
  const calls = [];
  let releaseLoading;
  const loadingGate = new Promise((resolve) => { releaseLoading = resolve; });
  let cursorGateArmed = false;
  let releaseCursorGate;
  let cursorGate = new Promise((resolve) => { releaseCursorGate = resolve; });
  let resolveCursorHandled;
  let cursorHandled = Promise.resolve();
  const changeRows = Array.from({ length: emptyPanel ? 0 : 3 }, (_, i) => ({
    changeRequestId: sourceIds(i + 40), jobCardId: ids(i + 40),
    jobTitle: `Anadolu Dental teslimat saat talebi ${i + 1}`, jobType: 'PRODUCT_DELIVERY',
    jobStatus: 'ACCEPTED', reasonCode: 'CUSTOMER_POSTPONED', reasonText: 'Fixture only',
    requestedAt: `2026-11-29T1${i}:00:00.000Z`, requestedBy: { id: ids(90), name: 'Ayşe Personel' },
    customer: { id: ids(50), name: 'Anadolu Dental Polikliniği' }, jobPath: `/jobs/${ids(i + 40)}`,
  }));
  const offerRows = Array.from({ length: emptyPanel ? 0 : 3 }, (_, i) => ({
    jobCardId: ids(i + 50), jobTitle: `Anadolu Dental ekip görevlendirmesi ${i + 1}`,
    jobType: 'PRODUCT_DELIVERY', offerId: sourceIds(i + 50), state: 'DECLINED',
    closeReason: 'SCHEDULE_CONFLICT', closeText: 'Fixture only', acceptanceDueAt: '2026-11-30T12:00:00.000Z',
    urgentReason: null, scheduledAt: '2026-11-30T10:00:00.000Z', proposedScheduledAt: null,
    assignee: { id: ids(90), name: 'Ayşe Personel' }, customer: { id: ids(50), name: 'Anadolu Dental Polikliniği' }, jobPath: `/jobs/${ids(i + 50)}`,
  }));
  const pastStartRows = Array.from({ length: emptyPanel ? 0 : 3 }, (_, i) => ({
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
    if (req.method() === 'GET' && path === '/api/auth/me') return route.fulfill({ json: { user: actor } });
    if (req.method() === 'GET' && path === '/api/notifications/unread-count') return route.fulfill({ json: { unreadCount: 0 } });
    if (req.method() === 'POST' && path === '/api/notifications/read-by-entity') {
      const body = req.postDataJSON();
      assert.ok([allItems[0], ...extraDetails].some(item => item.jobCardId === body.entityId));
      return route.fulfill({ json: { markedCount: 0 } });
    }
    if (req.method() === 'POST' && path === '/api/job-cards/available-slots') {
      const body = req.postDataJSON();
      assert.equal(body.expectedJobVersion, 1);
      assert.equal(body.jobCardId, allItems[0].jobCardId);
      return route.fulfill({ json: { jobVersion: 1, slots: [] } });
    }
    if (req.method() === 'GET' && path === '/api/web-push/status') return route.fulfill({ json: { enabled: false, subscribed: false, vapidPublicKey: null } });
    if (req.method() === 'GET' && path === '/api/job-cards/change-requests/open') return route.fulfill({ json: { items: changeRows, total: changeRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards/assignment-offers/needs-action') return route.fulfill({ json: { items: offerRows, total: offerRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards/pending-acceptance/past-start') return route.fulfill({ json: { items: pastStartRows, total: pastStartRows.length, limit: 3, offset: 0 } });
    if (req.method() === 'GET' && path === '/api/job-cards') {
      const item = allItems[0];
      return route.fulfill({ json: { items: [{
        id: item.jobCardId, title: item.title, type: item.type, status: item.status, version: 1,
        priority: item.priority, scheduledAt: item.scheduledAt, scheduledEndsAt: item.scheduledEndsAt,
        dueDate: null, engagementKind: null, createdAt: '2026-11-29T13:00:00.000Z', updatedAt: fixedClock,
        staffCompletedAt: null, customer: item.customer, contact: null, assignee: item.assignee,
        deliveryItemCount: 1, allowedCommands: ['CANCEL'],
      }], total: 1, limit: 25, offset: 0 } });
    }
    if (req.method() === 'GET' && path === '/api/job-cards/interventions') {
      if (scenario === 'loading') await loadingGate;
      if (scenario === 'error') return route.fulfill({ status: 503, json: { error: 'Müdahale listesi alınamadı.' } });
      if (url.searchParams.has('cursor') && cursorGateArmed) {
        cursorGateArmed = false;
        await cursorGate;
        resolveCursorHandled?.();
      }
      const result = responseFor(url);
      if (scenario === 'empty') {
        result.items = [];
        result.nextCursor = null;
        result.nextRefreshAt = null;
        result.totals = { jobs: 0, cases: 0 };
        result.filterCounts = Object.fromEntries(filterValues.map((key) => [key, 0]));
      }
      return route.fulfill({ json: result, headers: { 'cache-control': 'private, no-store' } });
    }
    if (req.method() === 'GET' && /^\/api\/job-cards\/[0-9a-f-]+$/.test(path)) {
      const jobId = path.split('/').at(-1);
      const item = allItems.find((x) => x.jobCardId === jobId) ?? extraDetails.find((x) => x.jobCardId === jobId);
      const offerCase = item?.cases.find((entry) => entry.kind === 'ASSIGNMENT_OFFER');
      const changeCase = item?.cases.find((entry) => entry.kind === 'CHANGE_REQUEST');
      return route.fulfill({ status: 200, json: item ? {
        id: item.jobCardId, organizationId, organizationTimezone: 'Europe/Istanbul',
        type: item.type, status: item.status, version: 1, engagementKind: null,
        title: item.title, description: null, customerId: item.customer?.id ?? null,
        contactId: null, customer: item.customer, contact: null,
        assignedTo: item.assignee?.id ?? null, assignee: item.assignee,
        createdBy: manager.id, priority: item.priority, dueDate: null,
        scheduledAt: item.scheduledAt, scheduledEndsAt: item.scheduledEndsAt,
        followUpContext: null, hasOpenOverdueIncident: false, correctionDueAt: null,
        retrospectiveRecordedAt: null, pastMeetingRecordAvailable: false, pastMeetingResultPending: false,
        meetingHeldDecisionAvailable: false, meetingHeldDeclaration: null,
        assignmentOffer: item.assignmentOffer ?? (offerCase ? {
          id: offerCase.sourceId, state: 'DECLINED', openedAt: '2026-11-29T13:00:00.000Z',
          acceptanceDueAt: offerCase.acceptanceDueAt, urgentReason: null,
          assignee: { id: offerCase.assigneeId, name: item.assignee.name }, closedAt: declinedAt,
          closeReason: 'SCHEDULE_CONFLICT', closeText: 'Fixture only',
          suggestedSolution: item.proposal ? 'RESCHEDULE_SELF' : 'REASSIGN', proposedScheduledAt: item.proposal?.scheduledAt ?? null,
          proposedScheduledEndsAt: item.proposal?.scheduledEndsAt ?? null, proposalAcceptedAt: null,
        } : null),
        changeRequest: changeCase ? {
          id: changeCase.sourceId, reasonCode: changeCase.reasonCode, reasonText: 'Klinik teslim saatini değiştirmek istiyor.',
          requestedAt: changeCase.decisionSinceAt, requestedBy: { id: item.assignee.id, name: item.assignee.name },
        } : null,
        recoveryRisk: item.recoveryRisk,
        recoveryTiming: { evaluatedAt, proposalStatus: item.proposal ? 'VALID' : 'NONE',
          scheduledStartPassed: item.scheduledAt === null ? null : item.scheduledAt <= evaluatedAt,
          scheduledEndPassed: item.scheduledEndsAt === null ? null : item.scheduledEndsAt <= evaluatedAt,
          durations: { assignmentResponseDeadlineDeltaMs: null,
            scheduledStartDeltaMs: item.scheduledAt ? Date.parse(item.scheduledAt) - Date.parse(evaluatedAt) : null,
            scheduledEndDeltaMs: item.scheduledEndsAt ? Date.parse(item.scheduledEndsAt) - Date.parse(evaluatedAt) : null },
        },
        workflowContext: { allowedCommands: ['CANCEL'], allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'], lifecycle: { createdAt: '2026-11-29T08:00:00.000Z', acceptedAt: null, acceptedBy: null, startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null, revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null, cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null }, submissionReadiness: null },
      } : {} });
    }
    if (req.method() === 'GET' && /^\/api\/job-cards\/[0-9a-f-]+\/(?:delivery-items|notes|activity|follow-ups|overdue-incidents)$/.test(path)) {
      return route.fulfill({ json: { items: [], total: 0, limit: 25, offset: 0, nextCursor: null } });
    }
    if (req.method() === 'GET' && /^\/api\/job-cards\/[0-9a-f-]+\/submission-lateness$/.test(path)) {
      return route.fulfill({ json: { open: null } });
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
const vite = historyOnly || trackingOnly
  ? await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  : await createServer({
    cacheDir: resolve(evidence, '.vite-cache'),
    server: { host: '127.0.0.1', port: 0, fs: { allow: [...viteAllowDirs, evidence, realpathSync(evidence)] } },
    logLevel: 'error',
  });
let browser;
try {
  if ('listen' in vite) await vite.listen();
  browser = await chromium.launch();
  report.browser = browser.version();
  const baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  if (historyOnly) {
    report.mocked.push('C1 history DTOs at the API boundary');
    await runHistoryAcceptance({ browser, baseUrl, shots, report, matrix, installApi, allItems, manager });
  }
  if (trackingOnly) {
    report.mocked.push('C3 tracking DTOs at the API boundary');
    await runTrackingAcceptance({ browser, baseUrl, shots, report, matrix, installApi, allItems, manager });
  }
  if (baselineOnly) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: report.timezone, serviceWorkers: 'block' });
    const page = await context.newPage();
    const api = await installApi(page);
    await page.goto(`${baseUrl}/jobs`);
    await page.locator('[data-job-attention="true"]').waitFor({ timeout: 10_000 });
    await page.locator('[data-job-list-card="true"]').first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => document.fonts.ready);
    const jobsPanel = await page.evaluate(() => {
      const rect = (element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom }; };
      const links = [...document.querySelectorAll('a[href]')];
      const jobs = links.find((link) => new URL(link.href).pathname === '/jobs');
      const firstScreenActions = [...document.querySelectorAll('a,button,[role="button"]')]
        .filter((element) => element.getBoundingClientRect().top < innerHeight)
        .map((element) => ({ label: element.getAttribute('aria-label') || element.textContent.trim(), ...rect(element) }));
      const panel = document.querySelector('[data-job-attention="true"]');
      const firstJob = document.querySelector('[data-job-list-card="true"]');
      return { viewport: [innerWidth, innerHeight], documentWidth: document.documentElement.scrollWidth, jobsNavigation: jobs ? { label: jobs.textContent.trim(), ...rect(jobs) } : null, panel: panel ? { text: panel.innerText.slice(0, 500), ...rect(panel), disclosureOpen: panel.querySelector('details')?.open ?? null } : null, firstJob: rect(firstJob), firstScreenActions };
    });
    const screenshot = 'jobs-panel-baseline-phone.png';
    await page.screenshot({ path: resolve(shots, screenshot), fullPage: false, animations: 'disabled' });
    report.jobsPanelBaseline = { screenshot: `screenshots/${screenshot}`, ...jobsPanel, apiCalls: api.calls };
    await context.close();
  }
  for (const sample of scenario === 'ready' ? matrix : matrix.filter(({ name }) => name === 'standard-phone')) {
    if (baselineOnly || historyOnly || trackingOnly) break;
    const context = await browser.newContext({
      viewport: { width: sample.width, height: sample.height }, deviceScaleFactor: sample.dpr ?? 1,
      locale: 'tr-TR', timezoneId: report.timezone, reducedMotion: sample.motion ?? 'no-preference', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const api = await installApi(page);
    await page.goto(`${baseUrl}/jobs/interventions`);
    if (sample.textScale) await page.addStyleTag({ content: `html { font-size: ${sample.textScale}%; }` });
    const root = page.locator('[data-intervention-center="true"]');
    await root.waitFor({ timeout: 15_000 }).catch(async (error) => {
      report.loadFailure = { mode: sample.name, text: await page.locator('body').innerText(), calls: api.calls };
      throw error;
    });
    if (scenario === 'loading') await page.locator('[data-intervention-state="loading"]').waitFor({ timeout: 5_000 });
    else {
      const state = scenario === 'stale' ? 'ready' : scenario;
      await page.locator(`[data-intervention-state="${state}"]`).waitFor({ timeout: 15_000 });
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
      const buttons = [...root.querySelectorAll('button,a,[role="button"]')].filter((node) => node.getClientRects().length > 0);
      const shellTitle = document.querySelector('.mobile-shell-title');
      const mobileNav = document.querySelector('.mobile-bottom-nav');
      const firstAction = cards[0]?.querySelector('.intervention-open-job');
      const rect = (node) => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      return {
        viewport: [innerWidth, innerHeight], documentWidth: document.documentElement.scrollWidth,
        rootFontPx: parseFloat(getComputedStyle(document.documentElement).fontSize),
        shellTitleOverflow: shellTitle ? shellTitle.scrollWidth > shellTitle.clientWidth + 1 : null,
        state: root?.getAttribute('data-intervention-state'), cards: cards.length,
        headings: [...root.querySelectorAll('h1,h2,h3')].map((x) => x.textContent.trim()),
        targets: buttons.map((x) => ({
          label: x.getAttribute('aria-label') || x.textContent.trim(),
          fontPx: parseFloat(getComputedStyle(x).fontSize), ...rect(x),
        })),
        cardRects: cards.map(rect), rootRect: rect(root),
        firstRiskReason: cards[0]?.querySelector('.intervention-risk-reason')?.textContent.trim() ?? null,
        firstAction: firstAction ? rect(firstAction) : null,
        mobileNavTop: mobileNav?.getBoundingClientRect().top ?? null,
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
    assert.notEqual(geometry.shellTitleOverflow, true, `${sample.name}: clipped mobile page title`);
    if (scenario === 'ready' && sample.textScale) {
      const phone = report.captures.find((entry) => entry.name === 'standard-phone');
      for (const label of [geometry.targets.find((t) => t.label.startsWith('Tümü'))?.label,
        geometry.targets.find((t) => t.label.startsWith('İşi incele'))?.label]) {
        const scaled = geometry.targets.find((t) => t.label === label);
        const standard = phone?.targets.find((t) => t.label === label);
        assert.ok(scaled && standard && scaled.fontPx >= standard.fontPx * 2, `${sample.name}: target text did not double: ${label}`);
      }
    }
    if (scenario === 'ready') {
      assert.ok(geometry.cards > 0, `${sample.name}: fixture did not render cards`);
      assert.equal(geometry.firstRiskReason, 'Randevu bitiş sınırına ulaşıldı; atama henüz kabul edilmedi',
        `${sample.name}: missing first job risk reason`);
      if (sample.name === 'standard-phone') {
        assert.ok(geometry.firstAction && geometry.mobileNavTop > 0
          && geometry.firstAction.y >= 0
          && geometry.firstAction.y + geometry.firstAction.height <= geometry.mobileNavTop,
        'standard-phone: first job action is outside the initial viewport or covered by mobile navigation');
      }
    }
    for (const target of geometry.targets) assert.ok(target.width >= 44 && target.height >= 44, `${sample.name}: target under 44px: ${target.label}`);
    assert.ok(api.calls.some((x) => x.path === '/api/job-cards/interventions'), `${sample.name}: no JOB-016 request`);
    if (scenario === 'ready' && (sample.textScale || sample.dpr)) {
      const action = root.getByRole('link', { name: 'İşi incele' }).first();
      await action.scrollIntoViewIfNeeded();
      assert.ok(await action.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), `${sample.name}: first job action is obscured after scrolling`);
      const actionShot = `intervention-${sample.name}-first-action.png`;
      await page.screenshot({ path: resolve(shots, actionShot), animations: 'disabled' });
      record.firstActionScreenshot = `screenshots/${actionShot}`;
    }
    api.releaseLoading();
    await context.close();
  }

  // Standard-phone interaction checks: filter semantics, page continuation,
  // canonical detail navigation and list return. More complex drawer behaviors
  // remain covered by the shared recovery acceptance runner.
  if (!baselineOnly && !historyOnly && !trackingOnly && scenario === 'ready') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: report.timezone, serviceWorkers: 'block' });
  const page = await context.newPage(); const api = await installApi(page); const calls = api.calls;
  report.interactionApiCalls = calls;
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
  // The invalidated continuation is aborted in the browser, not only ignored.
  const abortedAppend = page.waitForEvent('requestfailed', (request) => request.method() === 'GET' && new URL(request.url()).pathname === '/api/job-cards/interventions' && new URL(request.url()).searchParams.has('cursor'));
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
  await page.getByRole('button', { name: /Listeyi yenile/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(shots, 'intervention-realtime-stale-phone.png'), fullPage: false, animations: 'disabled' });
  const abortedRequest = await abortedAppend;
  const abortReason = abortedRequest.failure()?.errorText ?? '';
  assert.match(abortReason, /ABORTED|cancel/i, 'realtime invalidation must abort the pending continuation');
  api.releaseCursorGate();
  await api.waitCursorHandled();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, firstPageCount);
  const refreshResponse = page.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/job-cards/interventions' && !new URL(response.url()).searchParams.has('cursor'));
  await page.getByRole('button', { name: /Listeyi yenile/ }).click();
  const refreshedPayload = await (await refreshResponse).json();
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, refreshedPayload.items.length);
  const refreshCall = calls.filter((x) => x.path === '/api/job-cards/interventions').at(-1);
  assert.ok(refreshCall && !new URLSearchParams(refreshCall.query).has('cursor'), 'stale refresh must request a new first page');
  assert.equal(await page.locator('[data-intervention-state="stale"]').count(), 0, 'first-page refresh clears stale state');
  report.checks.push({ name: 'pagination invalidated during pending append', status: 'passed', firstPageCount, rowsWhileStale, abortedAppend: abortReason });
  report.checks.push({ name: 'job-list realtime stale and cursorless refresh', status: 'passed', refreshQuery: refreshCall.query, screenshot: 'screenshots/intervention-realtime-stale-phone.png' });
  const currentAppend = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/job-cards/interventions' && url.searchParams.has('cursor');
  });
  await loadMore.click();
  const appendedPayload = await (await currentAppend).json();
  const expectedIds = [...refreshedPayload.items, ...appendedPayload.items].map((item) => item.jobCardId);
  await page.waitForFunction((count) => document.querySelectorAll('[data-intervention-card]').length === count, expectedIds.length);
  const visibleIds = await root.locator('[data-intervention-card]').evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('data-intervention-card')));
  assert.deepEqual(visibleIds, expectedIds, 'continuation must preserve server order across both pages');
  report.checks.push({ name: 'continuation preserves server ordering', status: 'passed', rows: visibleIds.length });
  const firstAction = root.getByRole('link', { name: 'İşi incele' }).first();
  await firstAction.click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]+/);
  await page.locator('[data-manager-recovery-trigger="true"]').waitFor({ timeout: 10_000 }).catch(async (error) => {
    report.detailFailure = await page.locator('main').innerText();
    await page.screenshot({ path: resolve(shots, 'intervention-detail-failure.png'), animations: 'disabled' });
    throw error;
  });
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
  await page.waitForFunction((id) => document.activeElement?.getAttribute('data-return-job') === id, allItems[0].jobCardId);
  report.checks.push({ name: 'return to queue canonical first-page refresh', status: 'passed', itemCount: returnPayload.items.length });
  report.sharedRecoveryRunner = 'CONNECTED_VISUAL_D3B=1 node scripts/connected-workflows-recovery-acceptance.mjs';
  await context.close();

  const moduleFlags = ['overviewDashboard', 'calendar', 'messaging'];
  const roleCases = [
    ...moduleFlags.map((disabled) => ({
      role: 'MANAGER', disabled,
      capabilities: Object.fromEntries(moduleFlags.map((flag) => [flag, flag !== disabled])),
    })),
    { role: 'ADMIN', capabilities: manager.capabilities, disabled: 'all' },
    { role: 'STAFF', capabilities: manager.capabilities, disabled: 'all' },
  ];
  for (const entry of roleCases) {
    const roleContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: report.timezone, serviceWorkers: 'block' });
    const rolePage = await roleContext.newPage();
    const roleApi = await installApi(rolePage, { actor: { ...manager, role: entry.role, capabilities: entry.capabilities }, emptyPanel: true });
    if (entry.role === 'STAFF') {
      await rolePage.goto(`${baseUrl}/jobs/interventions`);
      await rolePage.getByRole('heading', { name: 'Erişim yetkiniz yok' }).waitFor();
      assert.equal(roleApi.calls.some((x) => x.path === '/api/job-cards/interventions'), false);
    } else {
      if (entry.role === 'ADMIN') {
        await rolePage.goto(`${baseUrl}/jobs`);
        const entryLink = rolePage.getByRole('link', { name: 'Müdahale Merkezi' });
        await rolePage.locator('[data-job-list-card="true"]').first().waitFor();
        await entryLink.click();
      } else {
        await rolePage.goto(`${baseUrl}/jobs/interventions`);
      }
      await rolePage.locator('[data-intervention-state="ready"]').waitFor();
      await rolePage.reload();
      await rolePage.locator('[data-intervention-state="ready"]').waitFor();
    }
    report.checks.push({ name: 'role and optional module scope', status: 'passed', ...entry, apiCalls: roleApi.calls });
    await roleContext.close();
  }
  }
} catch (error) {
  report.failure = String(error);
  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  throw error;
} finally {
  if (browser) await browser.close();
  await vite.close();
}

const allApiCalls = [
  ...(report.jobsPanelBaseline?.apiCalls ?? []),
  ...report.captures.flatMap((capture) => capture.apiCalls),
  ...(report.interactionApiCalls ?? []),
  ...report.checks.flatMap((check) => check.apiCalls ?? []),
];
const knownApiPath = (path) => new Set([
  '/api/auth/me', '/api/notifications/unread-count', '/api/web-push/status',
  '/api/job-cards/change-requests/open', '/api/job-cards/assignment-offers/needs-action',
  '/api/job-cards/pending-acceptance/past-start', '/api/job-cards', '/api/job-cards/interventions',
]).has(path) || /^\/api\/job-cards\/[0-9a-f-]+(?:\/(?:recovery-staff-candidates|delivery-items|notes|activity|follow-ups|overdue-incidents|submission-lateness))?$/.test(path);
const unexpectedApiCalls = allApiCalls.filter((call) => {
  if (call.method === 'POST') {
    return !['/api/notifications/read-by-entity', '/api/job-cards/available-slots'].includes(call.path);
  }
  return call.method !== 'GET' || !knownApiPath(call.path);
});
report.unexpectedApiCalls = unexpectedApiCalls;
writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
assert.deepEqual(unexpectedApiCalls, [], 'visual runner observed an unexpected API request or mutation');
assert.deepEqual(report.checks.filter((check) => check.status === 'failed'), [], 'browser reported a page error');
assert.deepEqual(report.dialogs, [], 'visual runner observed an unexpected browser dialog');
console.log(JSON.stringify({ evidence, captures: report.captures.length, checks: report.checks.length, browser: report.browser }, null, 2));
