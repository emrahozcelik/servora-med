/**
 * RESCUE-006/B rendered acceptance. From web/, build first and run with
 * RESCUE_006B_EVIDENCE_DIR=/absolute/path. Optional RESCUE_006B_BASELINE_DIR
 * points to a clean baseline web directory with its own production build.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import {
  interventionReportFixture, reportClock, reportJobId, reportRange, timeZone, updatedClock,
} from './fixtures/intervention-operations-report.mjs';

const evidence = resolve(process.env.RESCUE_006B_EVIDENCE_DIR ?? '.ui-evidence/rescue-006b');
mkdirSync(evidence, { recursive: true });
const baselineDirectory = process.env.RESCUE_006B_BASELINE_DIR;
const source = baselineDirectory ?? process.cwd();
const reportUrl = '/reports/interventions';
const centerUrl = '/jobs/interventions';
const apiBase = '/api/job-cards/interventions';
const dates = `fromDate=${reportRange.fromDate}&toDate=${reportRange.toDate}`;
const oldJob = reportJobId(1);
const newJob = reportJobId(3);
const manager = {
  id: reportJobId(7), organizationId: reportJobId(8), name: 'Murat Yönetici', email: 'murat@example.invalid',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};
const cases = [{ kind: 'CHANGE_REQUEST', sourceId: 'request-1', decisionSinceAt: '2026-12-02T08:00:00.000Z', reasonCode: 'CUSTOMER_POSTPONED' }];
const item = {
  jobCardId: oldJob, jobPath: `/jobs/${oldJob}`, type: 'SALES_MEETING', status: 'ACCEPTED', priority: 'normal',
  title: 'Klinik değerlendirme ziyareti', customer: { id: reportJobId(9), name: 'Anadolu Dental Polikliniği' },
  assignee: { id: reportJobId(10), name: 'Ayşe Personel', active: true },
  scheduledAt: null, scheduledEndsAt: null, proposal: null, decisionSinceAt: cases[0].decisionSinceAt, cases,
  recoveryRisk: { policyVersion: 1, evaluatedAt: reportClock, nextEvaluationAt: null, overallLevel: 'WATCH', reasons: [{
    code: 'OPEN_CHANGE_REQUEST', source: 'CHANGE_REQUEST', sourceId: 'request-1', level: 'WATCH',
    facts: { requestedAt: cases[0].decisionSinceAt, boundaryAt: null },
  }] },
};

const roles = {
  MANAGER: manager,
  ADMIN: { ...manager, id: reportJobId(11), role: 'ADMIN' },
  STAFF: { ...manager, id: reportJobId(10), role: 'STAFF' },
};

const matrix = [
  { name: 'small-mobile', width: 320, height: 800 },
  { name: 'standard-phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'text-200', width: 390, height: 844, textScale: 200 },
  { name: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4 },
  { name: 'reduced-motion', width: 390, height: 844, motion: 'reduce' },
];

function git(...args) {
  return execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim();
}

const checks = [];
const server = await preview({ root: source, preview: { host: '127.0.0.1', port: 0, proxy: {} }, logLevel: 'error' });
const address = server.httpServer.address();
assert.ok(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch();

async function openCase(setting, role = 'MANAGER', staleCursor = false) {
  const context = await browser.newContext({
    viewport: { width: setting.width, height: setting.height }, deviceScaleFactor: setting.dpr ?? 1,
    locale: 'tr-TR', timezoneId: timeZone, reducedMotion: setting.motion ?? 'no-preference',
    hasTouch: setting.width < 768, serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const calls = [], errors = [], unexpected = [];
  let restart = false;
  let nextReportFailure;
  let releaseFirstPage;
  const restartGate = new Promise(resolveGate => { releaseFirstPage = resolveGate; });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(reportClock));
  await page.addInitScript(() => {
    class SyntheticEventSource {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    Object.defineProperty(window, 'EventSource', { configurable: true, value: SyntheticEventSource });
  });

  await context.route('**/api/**', async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    calls.push({ path: pathname, params: Object.fromEntries(searchParams), method: request.method() });
    const reply = json => route.fulfill({ json, headers: { 'cache-control': 'private, no-store' } });
    if (request.method() === 'GET') {
      if (pathname === '/api/auth/me') return reply({ user: roles[role] });
      if (pathname === '/api/notifications/unread-count') return reply({ unreadCount: 0 });
      if (pathname === '/api/web-push/status') return reply({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (pathname === `${apiBase}/operations-report`) {
        if (nextReportFailure) {
          const status = nextReportFailure;
          nextReportFailure = undefined;
          return route.fulfill({ status, json: { code: 'SERVICE_UNAVAILABLE', error: 'Geçici hata.' } });
        }
        const metric = searchParams.get('metric');
        const cursor = searchParams.get('cursor');
        if (cursor && staleCursor) {
          restart = true;
          return route.fulfill({ status: 409, json: { code: 'CURSOR_RESTART_REQUIRED', error: 'Rapor güncel değil.' } });
        }
        if (restart) await restartGate;
        return reply(interventionReportFixture({
          metric, step: restart ? 'fresh' : cursor ? 'more' : 'first',
          fromDate: searchParams.get('fromDate') ?? undefined, toDate: searchParams.get('toDate') ?? undefined,
        }));
      }
      if (pathname === apiBase) {
        const filter = searchParams.get('filter');
        const rows = filter !== 'ASSIGNMENT_OFFER' && filter !== 'UNACCEPTED_PAST_START' ? [item] : [];
        return reply({ evaluatedAt: reportClock, nextRefreshAt: null, policyVersion: 1,
          items: rows, nextCursor: null, totals: { jobs: 1, cases: 1 },
          filterCounts: { ALL: 1, APPOINTMENT_RISK: 1, CHANGE_REQUEST: 1, ASSIGNMENT_OFFER: 0, UNACCEPTED_PAST_START: 0 } });
      }
      if (pathname === `${apiBase}/tracking`) return reply({ evaluatedAt: reportClock, totalJobs: 0, items: [], nextCursor: null, nextRefreshAt: null });
      if (pathname === `${apiBase}/history`) {
        const range = interventionReportFixture({
          fromDate: searchParams.get('fromDate') ?? undefined, toDate: searchParams.get('toDate') ?? undefined,
        }).range;
        return reply({ evaluatedAt: reportClock, range, totalEpisodes: 0, items: [], nextCursor: null });
      }
      if (pathname === `/api/job-cards/${newJob}` || pathname === `/api/job-cards/${oldJob}`) return reply({
        id: pathname.split('/').at(-1), organizationId: manager.organizationId, organizationTimezone: timeZone,
        type: 'PRODUCT_DELIVERY', status: 'NEW', version: 1, engagementKind: null,
        title: 'Klinik ürün seti teslimatı', description: null, customerId: item.customer.id, contactId: null,
        customer: item.customer, contact: null, assignedTo: item.assignee.id, assignee: item.assignee,
        createdBy: manager.id, priority: 'normal', dueDate: null, scheduledAt: null, scheduledEndsAt: null,
        followUpContext: null, hasOpenOverdueIncident: false, correctionDueAt: null, assignmentOffer: null, changeRequest: null,
        retrospectiveRecordedAt: null, pastMeetingRecordAvailable: false, pastMeetingResultPending: false,
        meetingHeldDecisionAvailable: false, meetingHeldDeclaration: null,
        workflowContext: { allowedCommands: [], allowedActions: [],
          lifecycle: { createdAt: reportRange.startAt, acceptedAt: null, acceptedBy: null, startedAt: null, submittedAt: null,
            submittedBy: null, submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null,
            revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null, cancelledAt: null, cancelledBy: null,
            cancelReason: null, cancelledFromStatus: null }, submissionReadiness: null },
      });
      if ([newJob, oldJob].some(id => pathname.startsWith(`/api/job-cards/${id}/`))) {
        const segment = pathname.split('/').at(-1);
        if (segment === 'submission-lateness') return reply({ open: null });
        if (['delivery-items', 'notes', 'activity', 'follow-ups', 'overdue-incidents'].includes(segment)) {
          return reply({ items: [], total: 0, limit: 25, offset: 0, nextCursor: null });
        }
      }
    }
    if (request.method() === 'POST' && pathname === '/api/notifications/read-by-entity'
        && [newJob, oldJob].includes(request.postDataJSON().entityId)) return reply({ markedCount: 0 });
    unexpected.push(`${request.method()} ${pathname}`);
    return route.fulfill({ status: 404, json: { error: 'Unexpected synthetic request' } });
  });
  return {
    page, context, calls, releaseFirstPage,
    failNextReport(status) { nextReportFailure = status; },
    async close() {
      await context.close();
      assert.deepEqual(errors, [], 'App errors');
      assert.deepEqual(unexpected, [], 'Unexpected API requests');
    },
  };
}

async function dismissInstallPrompt(page) {
  const guidance = page.locator('[data-install-guidance]');
  if (await guidance.count()) {
    await guidance.getByRole('button', { name: 'Kurulum yönergesini kapat', exact: true }).click();
    await guidance.waitFor({ state: 'hidden' });
  }
}

async function screenshot(page, name, surface, setting) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
  });
  const layout = await page.locator(surface).evaluate(root => {
    const dimensions = node => {
      const rect = node.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    };
    const targetBounds = node => {
      if (!node?.getClientRects().length) return null;
      const { top, right, bottom, left } = node.getBoundingClientRect();
      return { top, right, bottom, left };
    };
    const centerHeader = root.matches('.intervention-center') ? {
      scopeSelectors: root.querySelectorAll('.intervention-data-scope').length,
      scopeText: root.querySelector('.intervention-center-scope')?.textContent ?? null,
      returnLink: targetBounds(root.querySelector('.route-return-link')),
      analysisLink: targetBounds(root.querySelector('.intervention-center-report-link')),
    } : null;
    const reportTools = root.matches('.intervention-report') ? {
      scopeSelectors: root.querySelectorAll('.intervention-data-scope').length,
      scopeLabel: [...root.querySelectorAll('label')].some(label => label.textContent?.includes('Veri kapsamı')),
    } : null;
    return {
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      rootTextSize: getComputedStyle(document.documentElement).fontSize,
      bodyTextSize: getComputedStyle(root).fontSize,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      centerHeader,
      reportTools,
      titleOverflow: [...document.querySelectorAll('.mobile-shell-title')].some(title => title.scrollWidth > title.clientWidth + 1),
      activeReportLinkClips: [...document.querySelectorAll('.report-nav a[aria-current="page"]')].some(link => {
        const strip = link.parentElement.getBoundingClientRect();
        const item = link.getBoundingClientRect();
        return item.left < strip.left - 1 || item.right > strip.right + 1;
      }),
      strips: [...root.querySelectorAll('.horizontal-control-scroll')].filter(strip => strip.getClientRects().length).map(strip => {
        const bounds = strip.getBoundingClientRect();
        const inspectCue = side => {
          const cue = strip.parentElement?.querySelector(`[data-overflow-cue="${side}"]`);
          if (!cue) return { present: false, hidden: true, visible: false, width: 0, height: 0, inViewport: false };
          const box = cue.getBoundingClientRect();
          const style = getComputedStyle(cue);
          return {
            present: true,
            hidden: cue.hidden,
            visible: !cue.hidden && style.display !== 'none' && style.visibility !== 'hidden' && cue.getClientRects().length > 0,
            width: box.width,
            height: box.height,
            inViewport: box.left >= 0 && box.right <= innerWidth + 1,
          };
        };
        const children = [...strip.children].map(node => {
          const box = node.getBoundingClientRect();
          return { ...dimensions(node), top: box.top, bottom: box.bottom, left: box.left, right: box.right,
            selected: node.getAttribute('aria-selected') === 'true' || node.getAttribute('aria-pressed') === 'true' };
        });
        return { role: strip.getAttribute('role'), clientWidth: strip.clientWidth, scrollWidth: strip.scrollWidth,
          left: bounds.left, right: bounds.right, top: bounds.top,
          startOverflowHint: strip.parentElement.dataset.overflowStart === 'true',
          overflowHint: strip.parentElement.dataset.overflowEnd === 'true',
          startCue: inspectCue('start'),
          endCue: inspectCue('end'),
          children };
      }),
      controls: [...root.querySelectorAll('button:not([disabled]), select, a[href]')]
        .filter(node => node.getClientRects().length
          && !node.closest('.report-nav, .route-breadcrumb, .route-context-control, .wheel-field, [role=dialog]'))
        .map(node => ({ ...dimensions(node), label: node.getAttribute('aria-label') ?? node.textContent?.trim() })),
    };
  });
  assert.ok(layout.documentWidth <= setting.width + 1, `${name} document overflow: ${layout.documentWidth}px`);
  if (!baselineDirectory) {
    assert.equal(layout.titleOverflow, false, `${name} title clips`);
    assert.equal(layout.activeReportLinkClips, false, `${name} current report link clips`);
  }
  if (!baselineDirectory && surface === 'main.intervention-center') {
    const { scopeSelectors, scopeText, returnLink, analysisLink } = layout.centerHeader;
    assert.equal(scopeSelectors, 0, `${name} shows the removed data scope selector`);
    assert.equal(scopeText, null, `${name} repeats the default scope`);
    assert.ok(analysisLink && analysisLink.left >= 0 && analysisLink.right <= setting.width + 1,
      `${name} analysis link is outside the viewport horizontally`);
    if (setting.name === 'standard-phone') {
      assert.ok(returnLink && returnLink.right < analysisLink.left && returnLink.top < analysisLink.bottom
        && analysisLink.top < returnLink.bottom, '390px: back and analysis links must share the header row');
    }
    assert.equal(layout.strips.length, 2, `${name} missing a control strip`);
    for (const strip of layout.strips) {
      assert.equal(strip.children.length, strip.role === 'tablist' ? 3 : 5);
      assert.ok(strip.children.every(item => Math.abs(item.top - strip.children[0].top) < 1),
        `${name} ${strip.role} has more than one row`);
      const selected = strip.children.find(item => item.selected);
      assert.ok(selected && selected.left >= strip.left - 1 && selected.right <= strip.right + 1,
        `${name}: selected control clipped`);
      assert.equal(strip.overflowHint, strip.scrollWidth > strip.clientWidth + 2, `${name}: initial overflow hint`);
      assert.equal(strip.endCue.present, true, `${name}: missing end overflow cue`);
      assert.equal(strip.startCue.present, true, `${name}: missing start overflow cue`);
      if (strip.overflowHint) {
        assert.equal(strip.endCue.hidden, false, `${name}: end overflow cue should not be hidden`);
        assert.equal(strip.endCue.visible, true, `${name}: end overflow cue should be visible`);
        assert.ok(strip.endCue.width > 0 && strip.endCue.height > 0, `${name}: end overflow cue has zero size`);
        assert.equal(strip.endCue.inViewport, true, `${name}: end overflow cue is outside the viewport`);
      } else {
        assert.equal(strip.endCue.hidden, true, `${name}: end overflow cue should be hidden`);
        assert.equal(strip.endCue.visible, false, `${name}: end overflow cue should not be visible`);
      }
      assert.equal(strip.startOverflowHint, false, `${name}: initial start overflow hint`);
      assert.equal(strip.startCue.hidden, true, `${name}: initial start overflow cue should be hidden`);
      if (setting.name === 'desktop') assert.equal(strip.overflowHint, false);
    }
  }
  if (!baselineDirectory && surface === '.intervention-report') {
    const { scopeSelectors, scopeLabel } = layout.reportTools;
    assert.equal(scopeSelectors, 0, `${name} shows the removed data scope selector`);
    assert.equal(scopeLabel, false, `${name} shows the removed data scope label`);
  }
  const smallControls = layout.controls.filter(control => control.height < 43.5 || control.width < 43.5);
  assert.deepEqual(smallControls, [], `${name} has small targets`);
  if (setting.textScale) {
    assert.ok(parseFloat(layout.rootTextSize) >= 31, `${name} did not enlarge root text`);
    assert.ok(parseFloat(layout.bodyTextSize) >= 31, `${name} did not enlarge screen text`);
  }
  if (setting.motion) assert.equal(layout.reducedMotion, true);
  await page.screenshot({ path: resolve(evidence, `${name}.png`), animations: 'disabled' });
  checks.push({ name, setting, layout });
}

function query(page) {
  return new URL(page.url()).searchParams;
}

async function readyCenter(page) {
  await page.locator('[data-intervention-phase="active"]:is([data-intervention-state="ready"], [data-intervention-state="empty"])').waitFor();
}

async function exerciseStrips(run, setting) {
  const { page, context } = run;
  const tabs = page.getByRole('tablist', { name: 'Müdahale Merkezi görünümleri' });
  const filters = page.getByRole('group', { name: 'Müdahale türüne göre filtrele' });
  const tab = tabs.getByRole('tab');
  const chip = filters.getByRole('button');
  async function ensureVisible(strip, element) {
    const bounds = await strip.elementHandle();
    const control = await element.elementHandle();
    await page.waitForFunction(([viewport, target]) => {
      const area = viewport.getBoundingClientRect();
      const item = target.getBoundingClientRect();
      return item.left >= area.left - 1 && item.right <= area.right + 1;
    }, [bounds, control]);
  }

  // Arrow navigation moves only focus. Space/Enter still activate the existing route.
  await tab.first().evaluate(node => node.focus({ preventScroll: true }));
  const tabY = await page.evaluate(() => scrollY);
  const history = tab.last();
  await page.keyboard.press('ArrowRight');
  assert.equal(await tab.nth(1).evaluate(node => node === document.activeElement), true);
  await ensureVisible(tabs, tab.nth(1));
  await page.keyboard.press('End');
  assert.equal(await history.evaluate(node => node === document.activeElement), true);
  assert.equal(await tab.first().getAttribute('aria-selected'), 'true');
  await ensureVisible(tabs, history);
  assert.equal(await page.evaluate(() => scrollY), tabY);
  await page.keyboard.press('Space');
  await page.locator('[data-intervention-phase="history"][data-intervention-state="empty"]').waitFor();
  assert.equal(await history.getAttribute('aria-selected'), 'true');
  await ensureVisible(tabs, history);
  await page.screenshot({ path: resolve(evidence, 'center-selected-history.png'), animations: 'disabled' });
  await page.keyboard.press('Home');
  await ensureVisible(tabs, tab.first());
  await page.keyboard.press('Enter');
  await readyCenter(page);

  // Native Tab traversal keeps every filter reachable, including the last.
  await chip.first().evaluate(node => node.focus({ preventScroll: true }));
  const filterY = await page.evaluate(() => scrollY);
  for (let index = 1; index < 5; index++) {
    await page.keyboard.press('Tab');
    assert.equal(await chip.nth(index).evaluate(node => node === document.activeElement), true);
    await ensureVisible(filters, chip.nth(index));
  }
  assert.equal(await page.evaluate(() => scrollY), filterY);
  assert.equal(await chip.last().evaluate(node => node.matches(':focus-visible') && getComputedStyle(node).outlineStyle === 'solid'), true);
  await page.screenshot({ path: resolve(evidence, 'center-filter-keyboard-focus.png'), animations: 'disabled' });
  await page.keyboard.press('Space');
  await readyCenter(page);
  assert.equal(query(page).get('filter'), 'UNACCEPTED_PAST_START');
  await chip.last().and(page.locator('[aria-pressed="true"]')).waitFor();
  await ensureVisible(filters, chip.last());

  await page.goBack();
  await chip.first().and(page.locator('[aria-pressed="true"]')).waitFor();
  await ensureVisible(filters, chip.first());
  assert.equal(await chip.first().evaluate(node => node === document.activeElement), true);
  assert.equal(query(page).get('filter'), null);
  await page.screenshot({ path: resolve(evidence, 'center-filter-browser-return.png'), animations: 'disabled' });

  // Chromium produces a browser touch gesture, exercising native panning.
  await readyCenter(page);
  await filters.scrollIntoViewIfNeeded();
  const client = await context.newCDPSession(page);
  const shell = filters.locator('..');
  const overflowGeometry = (strip = filters) => strip.evaluate(node => {
    const inspectCue = side => {
      const cue = node.parentElement?.querySelector(`[data-overflow-cue="${side}"]`);
      if (!cue) return { present: false, hidden: true, visible: false, width: 0, height: 0, inViewport: false };
      const box = cue.getBoundingClientRect();
      const style = getComputedStyle(cue);
      return {
        present: true,
        hidden: cue.hidden,
        visible: !cue.hidden && style.display !== 'none' && style.visibility !== 'hidden' && cue.getClientRects().length > 0,
        width: box.width,
        height: box.height,
        inViewport: box.left >= 0 && box.right <= innerWidth + 1 && box.top >= 0 && box.bottom <= innerHeight + 1,
      };
    };
    return {
      scrollLeft: node.scrollLeft, remaining: node.scrollWidth - node.clientWidth - node.scrollLeft,
      startIndicator: node.parentElement.dataset.overflowStart,
      indicator: node.parentElement.dataset.overflowEnd,
      startCue: inspectCue('start'),
      endCue: inspectCue('end'),
    };
  });
  const assertCueState = (cue, expectedVisible, label) => {
    assert.equal(cue.present, true, `${label}: missing cue element`);
    if (expectedVisible) {
      assert.equal(cue.hidden, false, `${label}: cue should not be hidden`);
      assert.equal(cue.visible, true, `${label}: cue should be visible`);
      assert.ok(cue.width > 0 && cue.height > 0, `${label}: cue should have non-zero size`);
      assert.equal(cue.inViewport, true, `${label}: cue should be inside the viewport`);
    } else {
      assert.equal(cue.hidden, true, `${label}: cue should be hidden`);
      assert.equal(cue.visible, false, `${label}: cue should not be visible`);
    }
  };
  const start = await overflowGeometry();
  assert.equal(start.indicator, 'true');
  assert.equal(start.startIndicator, 'false');
  assertCueState(start.endCue, true, 'filters start endCue');
  assertCueState(start.startCue, false, 'filters start startCue');
  async function swipe(strip, distance) {
    const bounds = await strip.boundingBox();
    assert.ok(bounds);
    await client.send('Input.synthesizeScrollGesture', {
      x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2),
      xDistance: distance, yDistance: 0, speed: 800, gestureSourceType: 'touch',
    });
  }
  await swipe(filters, -680);
  await page.waitForFunction(() => document.querySelector('.intervention-filters').parentElement.dataset.overflowEnd === 'false');
  const end = await overflowGeometry();
  assert.ok(end.scrollLeft > start.scrollLeft && end.remaining <= 2);
  assert.equal(await shell.getAttribute('data-overflow-end'), 'false');
  assert.equal(end.startIndicator, 'true');
  assertCueState(end.endCue, false, 'filters end endCue');
  assertCueState(end.startCue, true, 'filters end startCue');
  await page.screenshot({ path: resolve(evidence, 'center-filter-touch-end.png'), animations: 'disabled' });
  await chip.last().tap();
  await readyCenter(page);
  await chip.last().and(page.locator('[aria-pressed="true"]')).waitFor();
  // Reload exercises initial selection reveal from URL without focus.
  await page.reload();
  await readyCenter(page);
  await ensureVisible(filters, chip.last());
  await filters.scrollIntoViewIfNeeded();
  await swipe(filters, 680);
  await page.waitForFunction(() => document.querySelector('.intervention-filters').parentElement.dataset.overflowEnd === 'true');
  const returned = await overflowGeometry();
  assert.ok(returned.scrollLeft < end.scrollLeft);
  assertCueState(returned.endCue, true, 'filters returned endCue');
  assertCueState(returned.startCue, returned.startIndicator === 'true', 'filters returned startCue');
  await tabs.scrollIntoViewIfNeeded();
  await swipe(tabs, -450);
  await page.waitForFunction(() => document.querySelector('.servora-settings-tabs--wrap').parentElement.dataset.overflowEnd === 'false');
  const tabsEnd = await overflowGeometry(tabs);
  assert.equal(tabsEnd.startIndicator, 'true');
  assertCueState(tabsEnd.endCue, false, 'tabs end endCue');
  assertCueState(tabsEnd.startCue, true, 'tabs end startCue');
  await tab.last().tap();
  await page.locator('[data-intervention-phase="history"][data-intervention-state="empty"]').waitFor();
  await ensureVisible(tabs, history);
  await client.detach();
  checks.push({ name: 'strip-keyboard-and-native-touch', setting, start, end, returned });
}

async function exerciseRoundTrip(run) {
  const { page, calls } = run;
  const centerLink = page.getByRole('link', { name: 'Müdahale Merkezi', exact: true });
  const analysisLink = page.getByRole('link', { name: 'Müdahale Operasyon Analizi', exact: true });
  const shellReturn = page.locator('.route-return-link');
  const assertSelection = (fromDate) => {
    assert.equal(query(page).has('dataScope'), false);
    assert.equal(query(page).get('fromDate'), fromDate);
    assert.equal(query(page).get('toDate'), reportRange.toDate);
  };
  await page.goto(`${origin}${reportUrl}?metric=REPEAT#rapor-ayrintilari`);
  await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
  await dismissInstallPrompt(page);
  assert.equal(await page.getByRole('button', { name: 'Son 7 gün' }).getAttribute('aria-pressed'), 'true');
  await centerLink.click();
  await readyCenter(page);
  const defaultReturn = new URL(await shellReturn.getAttribute('href'), origin);
  assert.equal(defaultReturn.searchParams.get('fromDate'), reportRange.fromDate);
  assert.equal(defaultReturn.searchParams.get('toDate'), reportRange.toDate);
  assert.equal(defaultReturn.searchParams.get('metric'), 'REPEAT');
  assert.equal(defaultReturn.searchParams.has('dataScope'), false);
  assert.equal(defaultReturn.hash, '#rapor-ayrintilari');
  await shellReturn.click();
  await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();

  const activeReport = page.locator('.report-nav [aria-current="page"]');
  await activeReport.click();
  assertSelection(reportRange.fromDate);
  assert.equal(query(page).get('metric'), 'REPEAT');
  assert.equal(new URL(page.url()).hash, '#rapor-ayrintilari');

  await centerLink.click();
  await readyCenter(page);
  await analysisLink.click();
  await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
  assert.ok(await centerLink.isVisible(), 'Returning through the Center header must preserve the report’s Center link');
  assertSelection(reportRange.fromDate);
  assert.equal(query(page).get('metric'), 'REPEAT');
  assert.equal(new URL(page.url()).hash, '#rapor-ayrintilari');

  await centerLink.click();
  await page.getByRole('tab', { name: 'Geçmiş' }).click();
  await page.locator('[data-intervention-phase="history"][data-intervention-state="empty"]').waitFor();
  await page.getByText('31 gün', { exact: true }).click();
  await page.getByRole('button', { name: 'Uygula', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('fromDate') === '2026-11-02');
  const historyFilter = page.getByRole('button', { name: 'Personel talepleri', exact: true });
  await historyFilter.click();
  await page.getByRole('tab', { name: 'Geçmiş' }).click();
  assertSelection('2026-11-02');
  assert.equal(query(page).get('filter'), 'CHANGE_REQUEST');
  assert.equal(await historyFilter.getAttribute('aria-pressed'), 'true');
  await page.waitForFunction(() => {
    const href = document.querySelector('.route-return-link')?.href;
    return href && new URL(href).searchParams.get('fromDate') === '2026-11-02';
  });
  const updatedTarget = new URL(await shellReturn.getAttribute('href'), origin);
  assert.equal(updatedTarget.pathname, reportUrl);
  assert.equal(updatedTarget.searchParams.get('fromDate'), '2026-11-02');
  assert.equal(updatedTarget.searchParams.get('metric'), 'REPEAT');
  assert.equal(updatedTarget.searchParams.has('dataScope'), false);
  await page.screenshot({ path: resolve(evidence, 'center-history-return-selection.png'), animations: 'disabled' });
  await shellReturn.click();
  await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
  assertSelection('2026-11-02');
  assert.equal(query(page).get('metric'), 'REPEAT');
  assert.equal(new URL(page.url()).hash, '#rapor-ayrintilari');

  await centerLink.click();
  await page.getByRole('tab', { name: 'Müdahale gerekenler' }).click();
  await readyCenter(page);
  await page.getByRole('link', { name: 'İşi incele', exact: false }).click();
  await page.getByText('Klinik ürün seti teslimatı', { exact: true }).last().waitFor();
  await shellReturn.click();
  await readyCenter(page);
  assertSelection('2026-11-02');
  assert.equal(new URL(await shellReturn.getAttribute('href'), origin).pathname, reportUrl);
  await analysisLink.click();
  await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
  assert.ok(await centerLink.isVisible());
  assertSelection('2026-11-02');
  assert.equal(query(page).get('metric'), 'REPEAT');
  assert.equal(new URL(page.url()).hash, '#rapor-ayrintilari');
  assert.ok(calls.some(call => call.path === `${apiBase}/operations-report` && call.params.fromDate === '2026-11-02'
    && call.params.metric === 'REPEAT' && !('dataScope' in call.params)));

  run.failNextReport(503);
  await page.getByRole('button', { name: 'Raporu yenile' }).click();
  await page.getByText('Rapor yenilenemedi. Son başarılı değerlendirme gösteriliyor.').waitFor();
  assert.equal(await page.locator(`.intervention-report-period time[datetime="${reportClock}"]`).count(), 1);
  assert.equal(await page.getByRole('button', { name: 'Daha fazla yükle' }).isDisabled(), true);
  await page.screenshot({ path: resolve(evidence, 'report-refresh-stale.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Raporu yenile' }).click();
  await page.getByText('Rapor yenilenemedi. Son başarılı değerlendirme gösteriliyor.').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Son 30 gün' }).click();
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.report-preset-button')).some(node =>
    node.textContent === 'Son 30 gün' && node.getAttribute('aria-pressed') === 'true'));
  assertSelection('2026-11-03');

  await page.goto(`${origin}${reportUrl}?fromDate=2026-11-26&fromDate=2026-11-26&toDate=2026-12-02&metric=REPEAT`);
  const rangeWarning = page.getByRole('alert').filter({ hasText: 'Bağlantıdaki tarih aralığı geçersiz' });
  await rangeWarning.waitFor();
  assert.ok(await rangeWarning.evaluate(node => {
    const warning = node.getBoundingClientRect();
    const navigation = document.querySelector('.mobile-bottom-nav')?.getBoundingClientRect();
    return warning.top >= 0 && warning.bottom <= (navigation?.top ?? innerHeight);
  }), 'Invalid URL fallback warning must be visible in the initial mobile viewport');
  await page.screenshot({ path: resolve(evidence, 'report-invalid-url-range.png'), animations: 'disabled' });
  assert.ok(calls.some(call => call.path === `${apiBase}/operations-report` && call.params.metric === 'REPEAT'
    && !('fromDate' in call.params) && !('dataScope' in call.params)));
  checks.push({ name: 'bidirectional-return-invalid-range-and-refresh', status: 'passed' });
}

try {
  for (const setting of matrix) {
    const run = await openCase(setting);
    try {
      const { page } = run;
      await page.goto(`${origin}${centerUrl}`);
      await page.getByText('Klinik değerlendirme ziyareti').waitFor();
      await dismissInstallPrompt(page);
      if (setting.textScale) await page.addStyleTag({ content: `html { font-size: ${setting.textScale}%; }` });
      await screenshot(page, `center-${setting.name}`, 'main.intervention-center', setting);
      if (baselineDirectory) continue;
      if (setting.name === 'standard-phone') await exerciseStrips(run, setting);
      if (setting.textScale || setting.dpr) {
        await page.goto(`${origin}${centerUrl}?filter=UNACCEPTED_PAST_START`);
        await readyCenter(page);
        if (setting.textScale) await page.addStyleTag({ content: `html { font-size: ${setting.textScale}%; }` });
        const strip = page.getByRole('group', { name: 'Müdahale türüne göre filtrele' });
        const last = strip.getByRole('button').last();
        await strip.scrollIntoViewIfNeeded();
        await page.waitForFunction(() => {
          const group = document.querySelector('.intervention-filters');
          const selected = group.querySelector('[aria-pressed="true"]');
          if (!selected) return false;
          const bounds = group.getBoundingClientRect();
          const item = selected.getBoundingClientRect();
          return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
        });
        assert.equal(await last.getAttribute('aria-pressed'), 'true');
        await page.screenshot({ path: resolve(evidence, `center-selected-filter-${setting.name}.png`), animations: 'disabled' });
      }
      await page.goto(`${origin}${reportUrl}?${dates}`);
      await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
      await dismissInstallPrompt(page);
      if (setting.textScale) await page.addStyleTag({ content: `html { font-size: ${setting.textScale}%; }` });
      await screenshot(page, `report-${setting.name}`, '.intervention-report', setting);
      if (setting.name === 'desktop' || setting.name === 'standard-phone') {
        await page.screenshot({ path: resolve(evidence, `report-${setting.name}-full.png`), fullPage: true, animations: 'disabled' });
      }
      if (setting.textScale || setting.dpr) {
        await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).evaluate(node => node.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: resolve(evidence, `live-${setting.name}.png`), animations: 'disabled' });
        await page.getByRole('heading', { name: 'Seçili tarih aralığındaki sonuçlar' }).evaluate(node => node.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: resolve(evidence, `history-${setting.name}.png`), animations: 'disabled' });
      }
      const dateTrigger = page.locator('button#report-range-from');
      if (await dateTrigger.count()) {
        await dateTrigger.click();
        await page.getByRole('button', { name: 'Tamam', exact: true }).waitFor();
        await page.screenshot({ path: resolve(evidence, `wheel-${setting.name}.png`), animations: 'disabled' });
        const wheels = await page.getByRole('dialog').evaluate(node => {
          const heading = node.querySelector('h2').getBoundingClientRect();
          return { width: heading.width, height: heading.height, bottom: heading.bottom };
        });
        assert.ok(wheels.width > 60 && wheels.bottom <= setting.height, `${setting.name} date sheet heading clipped`);
        const confirm = page.getByRole('button', { name: 'Tamam', exact: true });
        if (setting.dpr || setting.textScale) {
          await confirm.evaluate(node => node.scrollIntoView({ block: 'end' }));
          await page.screenshot({ path: resolve(evidence, `wheel-footer-${setting.name}.png`), animations: 'disabled' });
        }
        for (const name of ['Vazgeç', 'Tamam']) {
          const action = page.getByRole('button', { name, exact: true });
          const bounds = await action.boundingBox();
          assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= setting.width + 1
            && bounds.y + bounds.height <= setting.height + 1 && bounds.width >= 44 && bounds.height >= 44,
          `${setting.name} date sheet ${name} is outside the viewport or too small`);
          assert.ok(await action.evaluate(node => {
            const text = document.createRange();
            text.selectNodeContents(node);
            const rect = text.getBoundingClientRect();
            const button = node.getBoundingClientRect();
            return text.getClientRects().length === 1 && rect.left >= button.left && rect.right <= button.right;
          }), `${setting.name} date sheet ${name} label wraps or clips`);
        }
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Tamam', exact: true }).waitFor({ state: 'hidden' });
        assert.equal(await dateTrigger.evaluate(node => node === document.activeElement), true);
        if (setting.name === 'standard-phone') {
          await dateTrigger.click();
          await page.getByRole('spinbutton', { name: 'Ay', exact: true }).press('ArrowUp');
          await confirm.click();
          await page.getByRole('button', { name: 'Uygula', exact: true }).click();
          const invalidRange = page.getByText('Başlangıç tarihi bitiş tarihinden sonra olamaz.');
          await invalidRange.waitFor();
          await page.waitForFunction(() => document.activeElement?.id === 'report-filter-error'
            && document.activeElement.getBoundingClientRect().bottom < innerHeight - 60);
          await page.screenshot({ path: resolve(evidence, 'date-validation.png'), animations: 'disabled' });
          assert.equal(new URL(page.url()).searchParams.get('fromDate'), reportRange.fromDate);
          await dateTrigger.click();
          await page.getByRole('spinbutton', { name: 'Ay', exact: true }).press('ArrowDown');
          await page.getByRole('spinbutton', { name: 'Gün', exact: true }).press('ArrowUp');
          await confirm.click();
          await Promise.all([
            page.waitForRequest(request => request.url().includes('fromDate=2026-11-27')),
            page.getByRole('button', { name: 'Uygula', exact: true }).click(),
          ]);
          await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
          assert.equal(new URL(page.url()).searchParams.get('fromDate'), '2026-11-27');
        }
      } else {
        assert.equal(await page.locator('input[type="date"]#report-range-from').count(), 1);
      }
    } finally {
      await run.close();
    }
  }

  if (!baselineDirectory) {
    const phone = matrix[1];
    const run = await openCase(phone, 'MANAGER', true);
    try {
      const { page, calls } = run;
      // A saved link from before the data-scope retirement must load without an
      // error, send no retired parameter and leave the address bar clean.
      await page.goto(`${origin}${centerUrl}?view=history&dataScope=DEMO&${dates}`);
      await dismissInstallPrompt(page);
      await page.locator('[data-intervention-phase="history"][data-intervention-state="empty"]').waitFor();
      assert.equal(new URL(page.url()).searchParams.has('dataScope'), false);
      assert.equal(await page.getByText('Kapsam:', { exact: false }).count(), 0);
      assert.ok(calls.filter(call => call.path === `${apiBase}/history`).every(call => !('dataScope' in call.params)));
      await page.screenshot({ path: resolve(evidence, 'center-retired-scope-url.png'), animations: 'disabled' });

      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === `${apiBase}/tracking`),
        page.getByRole('tab', { name: 'Yanıt beklenenler' }).click(),
      ]);
      await page.locator('[data-intervention-phase="tracking"][data-intervention-state="empty"]').waitFor();
      assert.ok(calls.filter(call => call.path === `${apiBase}/tracking`).every(call => !('dataScope' in call.params)));

      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === apiBase),
        page.getByRole('tab', { name: 'Müdahale gerekenler' }).click(),
      ]);
      await readyCenter(page);
      assert.equal(query(page).has('dataScope'), false);
      await page.getByRole('button', { name: 'Teklifler', exact: false }).click();
      await page.waitForURL(url => url.searchParams.get('filter') === 'ASSIGNMENT_OFFER');
      await page.getByRole('button', { name: 'Teklifler', exact: false })
        .and(page.locator('[aria-pressed="true"]')).waitFor();
      await readyCenter(page);
      assert.equal(query(page).get('filter'), 'ASSIGNMENT_OFFER');
      assert.ok(calls.filter(call => call.path === apiBase).every(call => !('dataScope' in call.params)));

      await page.getByRole('link', { name: 'Müdahale Operasyon Analizi', exact: true }).click();
      await page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('dataScope'), false);
      assert.equal(await page.getByRole('combobox', { name: 'Veri kapsamı' }).count(), 0);
      assert.ok(calls.filter(call => call.path === `${apiBase}/operations-report`).every(call => !('dataScope' in call.params)));
      await page.screenshot({ path: resolve(evidence, 'report-retired-scope-url.png'), fullPage: true, animations: 'disabled' });

      await page.getByRole('combobox', { name: 'Ayrıntı listesi' }).selectOption('REPEAT');
      const centerReturn = new URL(await page.locator('.route-return-link').getAttribute('href'), origin);
      assert.equal(centerReturn.pathname, centerUrl);
      assert.equal(centerReturn.searchParams.has('dataScope'), false);
      assert.equal(centerReturn.searchParams.get('fromDate'), reportRange.fromDate);
      assert.equal(centerReturn.searchParams.get('filter'), 'ASSIGNMENT_OFFER');
      await page.locator(`a[href="/jobs/${oldJob}"]`).waitFor();
      await screenshot(page, 'repeat-detail-before', '.intervention-report', phone);
      await page.getByRole('button', { name: 'Daha fazla yükle' }).click();
      await page.getByText('Rapor değişti. İlk sayfa yeniden yükleniyor…', { exact: true }).waitFor();
      assert.equal(await page.locator('.intervention-report-period, .intervention-report-detail-list').count(), 0);
      await page.screenshot({ path: resolve(evidence, 'cursor-restart-pending.png'), animations: 'disabled' });
      run.releaseFirstPage();
      await page.locator(`a[href="/jobs/${newJob}"]`).waitFor();
      assert.equal(await page.locator(`a[href="/jobs/${oldJob}"]`).count(), 0);
      assert.equal(await page.locator(`.intervention-report-period time[datetime="${updatedClock}"]`).count(), 1);
      assert.ok(calls.some(call => call.params.cursor === 'repeat-cursor' && call.params.metric === 'REPEAT'));
      assert.equal(new URL(page.url()).searchParams.has('dataScope'), false);
      await screenshot(page, 'cursor-restart-settled', '.intervention-report', phone);
      await page.locator(`a[href="/jobs/${newJob}"]`).click();
      await page.getByText('Klinik ürün seti teslimatı', { exact: true }).last().waitFor();
      assert.equal(new URL(page.url()).pathname, `/jobs/${newJob}`);
      await page.screenshot({ path: resolve(evidence, 'linked-job.png'), animations: 'disabled' });
      await page.locator('.route-return-link').click();
      await page.locator(`a[href="/jobs/${newJob}"]`).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('dataScope'), false);
      assert.equal(new URL(page.url()).searchParams.get('metric'), 'REPEAT');
      checks.push({ name: 'retired-data-scope-url-and-cursor-restart', status: 'passed' });
    } finally {
      await run.close();
    }
    const roundTrip = await openCase(phone);
    try {
      await exerciseRoundTrip(roundTrip);
    } catch (error) {
      console.error('Round-trip state', roundTrip.page.url(), roundTrip.calls.slice(-8));
      throw error;
    } finally {
      await roundTrip.close();
    }
    for (const role of ['ADMIN', 'STAFF']) {
      const run = await openCase(phone, role);
      try {
        await run.page.goto(`${origin}${reportUrl}`);
        if (role === 'ADMIN') await run.page.getByRole('heading', { name: 'Güncel değerlendirme', exact: true }).waitFor();
        else {
          await run.page.getByText('Erişim yetkiniz yok', { exact: false }).last().waitFor();
          assert.equal(run.calls.filter(call => call.path === `${apiBase}/operations-report`).length, 0);
        }
        await run.page.screenshot({ path: resolve(evidence, `role-${role.toLowerCase()}.png`), animations: 'disabled' });
      } finally {
        await run.close();
      }
    }
  }

  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify({
    sha: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), status: git('status', '--short', '--untracked-files=no'),
    baseline: Boolean(baselineDirectory), locale: 'tr-TR', timeZone, clock: reportClock,
    runner: `Playwright Chromium ${browser.version()}, production Vite preview`,
    mocks: ['auth', 'notifications', 'web-push status', 'EventSource', 'JOB-016/C1/C3', 'JOB-018'],
    limits: ['Automated Chromium rendered evidence, existing install prompt dismissed on both trees', '200% root font-size simulation', '400% equivalent 320×225 CSS viewport with DPR 4'],
    checks,
  }, null, 2) + '\n');
  console.log(`RESCUE-006/B AppShell acceptance passed (${checks.length} measured captures)`);
} finally {
  await browser.close();
  await new Promise((resolveClose, reject) => server.httpServer.close(error => error ? reject(error) : resolveClose()));
}
