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
    const scope = searchParams.get('dataScope') ?? 'ALL';
    calls.push({ path: pathname, params: Object.fromEntries(searchParams), method: request.method() });
    const reply = json => route.fulfill({ json, headers: { 'cache-control': 'private, no-store' } });
    if (request.method() === 'GET') {
      if (pathname === '/api/auth/me') return reply({ user: roles[role] });
      if (pathname === '/api/notifications/unread-count') return reply({ unreadCount: 0 });
      if (pathname === '/api/web-push/status') return reply({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (pathname === `${apiBase}/operations-report`) {
        const metric = searchParams.get('metric');
        const cursor = searchParams.get('cursor');
        if (cursor && staleCursor) {
          restart = true;
          return route.fulfill({ status: 409, json: { code: 'CURSOR_RESTART_REQUIRED', error: 'Rapor güncel değil.' } });
        }
        if (restart) await restartGate;
        return reply(interventionReportFixture({
          scope, metric, step: restart ? 'fresh' : cursor ? 'more' : 'first',
          fromDate: searchParams.get('fromDate') ?? undefined, toDate: searchParams.get('toDate') ?? undefined,
        }));
      }
      if (pathname === apiBase) {
        const count = scope === 'DEMO' ? 0 : 1;
        return reply({ evaluatedAt: reportClock, nextRefreshAt: null, policyVersion: 1,
          items: count ? [item] : [], nextCursor: null, totals: { jobs: count, cases: count },
          filterCounts: { ALL: count, APPOINTMENT_RISK: count, CHANGE_REQUEST: count, ASSIGNMENT_OFFER: 0, UNACCEPTED_PAST_START: 0 } });
      }
      if (pathname === `${apiBase}/tracking`) return reply({ evaluatedAt: reportClock, totalJobs: 0, items: [], nextCursor: null, nextRefreshAt: null });
      if (pathname === `${apiBase}/history`) return reply({ evaluatedAt: reportClock, range: reportRange, totalEpisodes: 0, items: [], nextCursor: null });
      if (pathname === `/api/job-cards/${newJob}`) return reply({
        id: newJob, organizationId: manager.organizationId, organizationTimezone: timeZone,
        type: 'PRODUCT_DELIVERY', status: 'NEW', version: 1, engagementKind: null,
        title: 'Klinik ürün seti teslimatı', description: null, customerId: item.customer.id, contactId: null,
        customer: item.customer, contact: null, assignedTo: item.assignee.id, assignee: item.assignee,
        createdBy: manager.id, priority: 'normal', dueDate: null, scheduledAt: null, scheduledEndsAt: null,
        followUpContext: null, hasOpenOverdueIncident: false, correctionDueAt: null, assignmentOffer: null, changeRequest: null,
        workflowContext: { allowedCommands: [], allowedActions: [],
          lifecycle: { createdAt: reportRange.startAt, acceptedAt: null, acceptedBy: null, startedAt: null, submittedAt: null,
            submittedBy: null, submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null,
            revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null, cancelledAt: null, cancelledBy: null,
            cancelReason: null, cancelledFromStatus: null }, submissionReadiness: null },
      });
      if (pathname.startsWith(`/api/job-cards/${newJob}/`)) {
        const segment = pathname.split('/').at(-1);
        if (segment === 'submission-lateness') return reply({ open: null });
        if (['delivery-items', 'notes', 'activity', 'follow-ups', 'overdue-incidents'].includes(segment)) {
          return reply({ items: [], total: 0, limit: 25, offset: 0, nextCursor: null });
        }
      }
    }
    if (request.method() === 'POST' && pathname === '/api/notifications/read-by-entity'
        && request.postDataJSON().entityId === newJob) return reply({ markedCount: 0 });
    unexpected.push(`${request.method()} ${pathname}`);
    return route.fulfill({ status: 404, json: { error: 'Unexpected synthetic request' } });
  });
  return {
    page, calls, releaseFirstPage,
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
    return {
      width: innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      rootTextSize: getComputedStyle(document.documentElement).fontSize,
      bodyTextSize: getComputedStyle(root).fontSize,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      titleOverflow: [...document.querySelectorAll('.mobile-shell-title')].some(title => title.scrollWidth > title.clientWidth + 1),
      activeReportLinkClips: [...document.querySelectorAll('.report-nav a[aria-current="page"]')].some(link => {
        const strip = link.parentElement.getBoundingClientRect();
        const item = link.getBoundingClientRect();
        return item.left < strip.left - 1 || item.right > strip.right + 1;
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
      await page.goto(`${origin}${reportUrl}?dataScope=BUSINESS&${dates}`);
      await page.getByRole('heading', { name: 'Canlı durum', exact: true }).waitFor();
      await dismissInstallPrompt(page);
      if (setting.textScale) await page.addStyleTag({ content: `html { font-size: ${setting.textScale}%; }` });
      await screenshot(page, `report-${setting.name}`, '.intervention-report', setting);
      if (setting.name === 'desktop' || setting.name === 'standard-phone') {
        await page.screenshot({ path: resolve(evidence, `report-${setting.name}-full.png`), fullPage: true, animations: 'disabled' });
      }
      if (setting.textScale || setting.dpr) {
        await page.getByRole('heading', { name: 'Canlı durum', exact: true }).evaluate(node => node.scrollIntoView({ block: 'center' }));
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
          await page.getByRole('heading', { name: 'Canlı durum', exact: true }).waitFor();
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
      await page.goto(`${origin}${centerUrl}?view=history&${dates}`);
      await page.getByRole('combobox', { name: 'Veri kapsamı' }).waitFor();
      await dismissInstallPrompt(page);
      await Promise.all([
        page.waitForRequest(request => request.url().includes(`${apiBase}/history`) && request.url().includes('dataScope=DEMO')),
        page.getByRole('combobox', { name: 'Veri kapsamı' }).selectOption('DEMO'),
      ]);
      await page.locator('[data-intervention-phase="history"][data-intervention-state="empty"]').waitFor();
      await page.screenshot({ path: resolve(evidence, 'center-history-demo.png'), animations: 'disabled' });
      await Promise.all([
        page.waitForRequest(request => request.url().includes(`${apiBase}/tracking`) && request.url().includes('dataScope=DEMO')),
        page.getByRole('tab', { name: 'Yanıt beklenenler' }).click(),
      ]);
      await page.locator('[data-intervention-phase="tracking"][data-intervention-state="empty"]').waitFor();
      await page.screenshot({ path: resolve(evidence, 'center-tracking-demo.png'), animations: 'disabled' });
      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === apiBase && request.url().includes('dataScope=DEMO')),
        page.getByRole('tab', { name: 'Müdahale gerekenler' }).click(),
      ]);
      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === apiBase && request.url().includes('filter=ASSIGNMENT_OFFER')),
        page.getByRole('button', { name: 'Teklifler', exact: false }).click(),
      ]);
      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === apiBase && request.url().includes('filter=ASSIGNMENT_OFFER')
          && request.url().includes('dataScope=BUSINESS')),
        page.getByRole('combobox', { name: 'Veri kapsamı' }).selectOption('BUSINESS'),
      ]);
      await Promise.all([
        page.waitForRequest(request => new URL(request.url()).pathname === apiBase && request.url().includes('dataScope=DEMO')),
        page.getByRole('combobox', { name: 'Veri kapsamı' }).selectOption('DEMO'),
      ]);
      await page.getByRole('link', { name: 'Müdahale Operasyon Analizi', exact: true }).click();
      await page.getByRole('heading', { name: 'Müdahale sonrası kabul', exact: true }).waitFor();
      assert.match(await page.locator('.intervention-report-rate strong').textContent(), /Hesaplanamadı/);
      assert.ok(calls.some(call => call.path === `${apiBase}/operations-report` && call.params.dataScope === 'DEMO'
        && call.params.fromDate === reportRange.fromDate && call.params.toDate === reportRange.toDate));
      await page.screenshot({ path: resolve(evidence, 'demo-null-rate.png'), fullPage: true, animations: 'disabled' });

      await page.getByRole('combobox', { name: 'Veri kapsamı' }).selectOption('BUSINESS');
      await page.getByRole('combobox', { name: 'Ayrıntı listesi' }).selectOption('REPEAT');
      const centerReturn = new URL(await page.locator('.route-return-link').getAttribute('href'), origin);
      assert.equal(centerReturn.pathname, centerUrl);
      assert.equal(centerReturn.searchParams.get('dataScope'), 'BUSINESS');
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
      assert.equal(new URL(page.url()).searchParams.get('dataScope'), 'BUSINESS');
      await screenshot(page, 'cursor-restart-settled', '.intervention-report', phone);
      await page.locator(`a[href="/jobs/${newJob}"]`).click();
      await page.getByText('Klinik ürün seti teslimatı', { exact: true }).last().waitFor();
      assert.equal(new URL(page.url()).pathname, `/jobs/${newJob}`);
      await page.screenshot({ path: resolve(evidence, 'linked-job.png'), animations: 'disabled' });
      await page.locator('.route-return-link').click();
      await page.locator(`a[href="/jobs/${newJob}"]`).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('dataScope'), 'BUSINESS');
      assert.equal(new URL(page.url()).searchParams.get('metric'), 'REPEAT');
    } finally {
      await run.close();
    }
    for (const role of ['ADMIN', 'STAFF']) {
      const run = await openCase(phone, role);
      try {
        await run.page.goto(`${origin}${reportUrl}`);
        if (role === 'ADMIN') await run.page.getByRole('heading', { name: 'Canlı durum', exact: true }).waitFor();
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
