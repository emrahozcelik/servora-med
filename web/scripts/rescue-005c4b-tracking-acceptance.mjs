import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const ACTIVE = '/api/job-cards/interventions';
const TRACKING = `${ACTIVE}/tracking`;
const HISTORY = `${ACTIVE}/history`;
const ROUTE = '/jobs/interventions?view=tracking';
const id = (sequence) => `91000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`;

export async function runTrackingAcceptance({ browser, baseUrl, shots, report, matrix, installApi, allItems, manager }) {
  const { customer, assignee } = allItems[0];
  const evaluatedAt = report.fixedClock;
  const deadline = '2026-11-30T11:10:00.000000Z';
  const openedAt = '2026-11-30T08:55:00.000000Z';
  const items = [
    {
      jobCardId: id(1), jobType: 'PRODUCT_DELIVERY', title: 'İmplant bağlantı parçalarının teslimatı',
      priority: 'normal', customer, assignee, scheduledAt: '2026-11-30T13:00:00.000Z',
      scheduledEndsAt: '2026-11-30T14:00:00.000Z',
      offer: { id: id(21), openedAt, openedReason: 'REASSIGN', openedByUserId: manager.id, acceptanceDueAt: deadline },
      recovery: {
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: id(11), state: 'DECLINED' },
          { kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: id(12), resolution: null }],
        continuesOfferId: null,
      },
    },
    {
      jobCardId: id(2), jobType: 'PRODUCT_DELIVERY', title: 'Protez numunesi teslimatı',
      priority: 'high', customer, assignee, scheduledAt: '2026-11-30T14:00:00.000Z', scheduledEndsAt: null,
      offer: { id: id(22), openedAt, openedReason: 'RESCHEDULE', openedByUserId: manager.id,
        acceptanceDueAt: '2026-11-30T11:25:00.000000Z' },
      recovery: { sources: [{ kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 1,
        previousScheduledAt: '2026-11-30T08:30:00.000Z' }], continuesOfferId: id(23) },
    },
  ];
  const extraDetails = items.map(item => ({
    ...item, type: item.jobType, status: 'NEW', cases: [], proposal: null,
    recoveryRisk: { policyVersion: 1, evaluatedAt, nextEvaluationAt: null, overallLevel: 'NORMAL', reasons: [] },
    assignmentOffer: { ...item.offer, state: 'OPEN', urgentReason: null, assignee: item.assignee,
      closedAt: null, closeReason: null, closeText: null, proposedScheduledAt: null, proposalAcceptedAt: null },
  }));

  async function open(sample, start = 'ready', role = 'MANAGER') {
    const context = await browser.newContext({
      viewport: { width: sample.width, height: sample.height }, deviceScaleFactor: sample.dpr ?? 1,
      locale: 'tr-TR', timezoneId: report.timezone, reducedMotion: sample.motion ?? 'no-preference', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const api = await installApi(page, { extraDetails, actor: { ...manager, role } });
    const reads = [];
    const views = [];
    let scenario = start;
    let release;
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if ([ACTIVE, TRACKING, HISTORY].includes(path)) views.push(path);
    });
    await page.route(`**${TRACKING}?**`, async route => {
      const { searchParams } = new URL(route.request().url());
      const cursor = searchParams.get('cursor');
      assert.equal(searchParams.get('limit'), '25');
      assert.equal(searchParams.has('filter'), false);
      reads.push({ cursor });
      const atRequest = scenario;
      if (atRequest === 'forbidden') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } });
      if (atRequest === 'error' || (atRequest === 'appendError' && cursor)) {
        return route.fulfill({ status: 503, json: { code: 'READ_FAILED', error: 'Okuma geçici olarak tamamlanamadı.' } });
      }
      if (atRequest === 'expired' && cursor) return route.fulfill({ status: 409, json: { code: 'CURSOR_RESTART_REQUIRED' } });
      if (atRequest === 'loading' || (atRequest === 'held' && cursor)) await new Promise(resolveHold => { release = resolveHold; });
      const boundary = '2026-11-30T09:00:01.500Z';
      const empty = atRequest === 'empty' || (atRequest === 'boundary' && reads.length > 1);
      const boundaryItem = { ...items[0], offer: { ...items[0].offer, acceptanceDueAt: boundary } };
      try {
        await route.fulfill({ json: {
          evaluatedAt: empty && atRequest === 'boundary' ? boundary : evaluatedAt,
          totalJobs: empty ? 0 : (atRequest === 'boundary' || atRequest === 'single') ? 1 : items.length,
          items: empty ? [] : atRequest === 'boundary' ? [boundaryItem] : cursor ? items.slice(1) : items.slice(0, 1),
          nextCursor: !empty && !cursor && !['boundary', 'single'].includes(atRequest) ? 'fixture-next' : null,
          nextRefreshAt: empty ? null : atRequest === 'boundary' ? boundary : deadline,
        } });
      } catch (error) {
        if (atRequest !== 'held') throw error;
      }
    });
    if (sample.textScale) await page.addInitScript(scale => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale}%`; });
    }, sample.textScale);
    return { context, page, api, reads, views, release: () => release?.(), setScenario: value => { scenario = value; } };
  }

  const state = (page, phase = 'ready') => page.locator(`[data-intervention-phase="tracking"][data-intervention-state="${phase}"]`);
  async function capture(page, name) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(shots, `tracking-${name}.png`), animations: 'disabled' });
    return `screenshots/tracking-${name}.png`;
  }

  for (const sample of matrix) {
    const { context, page, api, reads, views } = await open(sample);
    try {
      await page.goto(baseUrl + ROUTE);
      await state(page).waitFor();
      assert.equal(await page.getByRole('tab', { name: 'Yanıt beklenenler' }).getAttribute('aria-selected'), 'true');
      assert.deepEqual(views, [TRACKING]);
      assert.deepEqual(reads, [{ cursor: null }]);
      const card = page.locator('[data-tracking-job]').first();
      assert.match(await card.textContent(), /Yanıt bekleniyor.*2 saat 10 dakika kaldı/s);
      assert.match(await card.locator('.intervention-case-summary').textContent(), /Teklif reddedildi → Yeni personel atandı/);
      assert.doesNotMatch(await card.locator('.intervention-case-summary').textContent(), /açık personel talebi/);
      assert.match(await card.locator('.intervention-case-facts').textContent(), /bu kararla çözülmedi/);
      assert.equal(await card.getByRole('link', { name: /^İşi incele/ }).count(), 1);

      const geometry = await page.locator('.intervention-center').evaluate(root => {
        const tablist = root.querySelector('[role=tablist]');
        const bounds = tablist.getBoundingClientRect();
        const selected = tablist.querySelector('[aria-selected="true"]').getBoundingClientRect();
        return {
          width: document.documentElement.scrollWidth,
          tabs: {
            clientWidth: tablist.clientWidth, scrollWidth: tablist.scrollWidth, scrollLeft: tablist.scrollLeft,
            endHint: tablist.parentElement.dataset.overflowEnd === 'true',
            selectedVisible: selected.left >= bounds.left - 1 && selected.right <= bounds.right + 1,
          },
          font: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
          targets: [...root.querySelectorAll('[role=tab], button, a[data-return-target]')]
            .filter(node => node.getClientRects().length)
            .map(node => {
              const { width, height, x, y } = node.getBoundingClientRect();
              return { label: node.getAttribute('aria-label') ?? node.textContent.trim(), width, height, x, y };
            }),
        };
      });
      assert.ok(geometry.width <= sample.width + 1, `${sample.name}: unexpected horizontal overflow`);
      assert.ok(geometry.targets.every(target => target.width >= 44 && target.height >= 44),
        `${sample.name}: small targets ${JSON.stringify(geometry.targets)}`);
      assert.equal(new Set(geometry.targets.slice(0, 3).map(target => target.y)).size, 1,
        `${sample.name}: tabs must remain in one row`);
      assert.equal(geometry.tabs.selectedVisible, true, `${sample.name}: current tab is clipped`);
      assert.equal(geometry.tabs.endHint, geometry.tabs.scrollWidth - geometry.tabs.clientWidth - geometry.tabs.scrollLeft > 2,
        `${sample.name}: tab overflow hint does not match remaining scroll`);
      report.captures.push({ ...sample, geometry, apiCalls: api.calls, trackingReads: reads, screenshot: await capture(page, sample.name) });
      if (sample.textScale || sample.dpr) {
        const action = card.getByRole('link', { name: /^İşi incele/ });
        await action.scrollIntoViewIfNeeded();
        assert.ok(await action.evaluate(node => {
          const box = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }), `${sample.name}: first action is obscured`);
        report.checks.push({ name: `${sample.name} tracking action`, status: 'passed', screenshot: await capture(page, `${sample.name}-action`) });
      }
    } finally {
      await context.close();
    }
  }

  const sample = matrix.find(item => item.name === 'standard-phone');
  const { context, page, api, reads, views, release, setScenario } = await open(sample, 'loading');
  const pass = async (name, screenshot) => report.checks.push({
    name, status: 'passed', ...(screenshot && { screenshot: await capture(page, screenshot) }),
  });
  try {
    await page.goto(baseUrl + ROUTE);
    await state(page, 'loading').waitFor();
    await pass('Tracking loading', 'loading');
    setScenario('ready');
    release();
    await state(page).waitFor();

    setScenario('appendError');
    const more = page.getByRole('button', { name: 'Daha fazla yükle' });
    await more.click();
    const retry = page.getByRole('button', { name: 'Tekrar dene' });
    await retry.waitFor();
    assert.equal(await page.locator('[data-tracking-job]').count(), 1);
    await pass('Continuation error retains current rows', 'append-error');
    setScenario('ready');
    await page.mouse.move(1, 1);
    await retry.focus();
    await page.keyboard.press('Enter');
    const continuedCard = page.locator(`[data-tracking-job="${items[1].jobCardId}"]`);
    await continuedCard.waitFor();
    assert.equal(await continuedCard.getByRole('link', { name: /^İşi incele/ })
      .evaluate(node => node === document.activeElement), true, 'the final page must focus its first appended job');
    assert.deepEqual(await page.locator('[data-tracking-job]').evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('data-tracking-job'))), items.map(item => item.jobCardId));
    const continuedSummary = await continuedCard.locator('.intervention-case-summary').textContent();
    assert.equal(continuedSummary.trim().replaceAll(/\s+/g, ' '),
      'Önceki durum: Kabul edilmeden başlangıç geçmişti (önceki plan: 30 Kas 2026 11:30) → Yeni zaman verildi · önceki müdahale yeniden düzenlendi');
    await continuedCard.evaluate(node => node.scrollIntoView({ block: 'center' }));
    assert.ok(await continuedCard.evaluate(node => {
      const { top, bottom, left, width } = node.getBoundingClientRect();
      return [top + 12, bottom - 12].every(y => node.contains(document.elementFromPoint(left + width / 2, y)));
    }), 'the continuation card must be fully visible above the mobile navigation');
    await pass('Continuation preserves server order and chain', 'continuation');

    const detail = page.getByRole('link', { name: /^İşi incele/ }).first();
    const detailRequest = page.waitForRequest(request => new URL(request.url()).pathname === `/api/job-cards/${items[0].jobCardId}`);
    await detail.click();
    await page.waitForURL(`**/jobs/${items[0].jobCardId}`);
    await state(page).waitFor({ state: 'hidden' });
    await detailRequest;
    const beforeReturn = reads.length;
    await page.goBack();
    await state(page).waitFor();
    assert.equal(reads.length, beforeReturn + 1);
    await page.waitForFunction(jobCardId => document.activeElement?.getAttribute('data-return-target') === jobCardId, items[0].jobCardId);
    await pass('Job Detail and URL-specific focus return');
    await detail.click();
    await page.waitForURL(`**/jobs/${items[0].jobCardId}`);
    await state(page).waitFor({ state: 'hidden' });
    setScenario('empty');
    await page.goBack();
    await state(page, 'empty').waitFor();
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-intervention-return-fallback'));
    await pass('Missing job focuses the empty state', 'empty');

    setScenario('ready');
    await page.reload();
    await state(page).waitFor();
    const trackingTab = page.getByRole('tab', { name: 'Yanıt beklenenler' });
    const activeTab = page.getByRole('tab', { name: 'Müdahale gerekenler' });
    setScenario('held');
    const startedAppend = page.waitForRequest(request => request.url().includes('cursor=fixture-next'));
    const abortedAppend = page.waitForEvent('requestfailed', request => request.url().includes('cursor=fixture-next'));
    await more.click();
    await startedAppend;
    await trackingTab.focus();
    await page.keyboard.press('ArrowLeft');
    assert.equal(await activeTab.evaluate(node => node === document.activeElement), true);
    assert.equal(views.at(-1), TRACKING, 'arrow keys should move focus without reading another view');
    await page.keyboard.press('Space');
    await abortedAppend;
    release();
    await page.locator('[data-intervention-phase="active"][data-intervention-state="ready"]').waitFor();
    assert.equal(views.at(-1), ACTIVE);
    assert.equal(views.includes(HISTORY), false);
    setScenario('ready');
    await page.keyboard.press('ArrowRight');
    assert.equal(await trackingTab.evaluate(node => node === document.activeElement), true);
    await page.keyboard.press('Enter');
    await state(page).waitFor();
    await pass('Keyboard URL navigation cancels hidden continuation');

    const beforeChange = reads.length;
    await page.evaluate(jobCardId => window.__emitServoraChange({
      id: '101', type: 'job.updated', entity: { type: 'job-card', id: jobCardId },
      resourceKeys: ['job-list'], occurredAt: '2026-11-30T09:01:00.000Z',
    }), items[0].jobCardId);
    await state(page, 'stale').waitFor();
    assert.equal(reads.length, beforeChange);
    assert.equal(await more.isDisabled(), true);
    await pass('Realtime marks current rows stale without another read', 'realtime-stale');
    await page.getByRole('button', { name: 'Listeyi yenile' }).click();
    await state(page).waitFor();
    assert.equal(reads.at(-1).cursor, null);

    setScenario('expired');
    await more.click();
    await state(page, 'stale').waitFor();
    const paginationRefresh = page.locator('.intervention-pagination').getByRole('button', { name: 'Listeyi yenile' });
    assert.equal(await paginationRefresh.evaluate(node => node === document.activeElement), true);
    await pass('Expired cursor requires first-page refresh', 'cursor-expired');
    setScenario('single');
    await page.keyboard.press('Enter');
    const refreshedHeading = state(page).getByRole('heading', { name: 'Yanıt bekleyen müdahaleler' });
    await refreshedHeading.waitFor();
    assert.equal(await refreshedHeading.evaluate(node => node === document.activeElement), true,
      'the single-page refresh must focus the list heading');

    setScenario('ready');
    await page.reload();
    await state(page).waitFor();
    setScenario('expired');
    await more.focus();
    await page.keyboard.press('Enter');
    await paginationRefresh.waitFor();
    setScenario('empty');
    await page.keyboard.press('Enter');
    const refreshedEmpty = state(page, 'empty').locator('[data-intervention-return-fallback]');
    await refreshedEmpty.waitFor();
    assert.equal(await refreshedEmpty.evaluate(node => node === document.activeElement), true,
      'the empty refresh must keep keyboard focus in the selected view');
    await pass('Refresh focuses the heading or empty state when pagination ends');

    setScenario('error');
    await page.reload();
    await state(page, 'error').waitFor();
    await pass('First-page failure', 'error');
    setScenario('forbidden');
    await retry.click();
    await state(page, 'forbidden').waitFor();
    assert.equal(await page.locator('[data-tracking-job]').count(), 0);
    await pass('Access loss hides the job list', 'forbidden');

    report.checks.push({ name: 'Tracking route interaction requests', status: 'passed',
      apiCalls: api.calls, trackingReads: reads, views });
  } finally {
    await context.close();
  }

  const boundary = await open(sample, 'boundary');
  try {
    await boundary.page.goto(baseUrl + ROUTE);
    await state(boundary.page, 'empty').waitFor();
    assert.deepEqual(boundary.reads, [{ cursor: null }, { cursor: null }]);
    assert.deepEqual(boundary.views, [TRACKING, TRACKING]);
    report.checks.push({ name: 'Server deadline refreshes the selected view once', status: 'passed',
      trackingReads: boundary.reads, apiCalls: boundary.api.calls });
  } finally {
    await boundary.context.close();
  }

  const focusProbe = await open(sample);
  try {
    await focusProbe.page.goto(baseUrl + ROUTE);
    await state(focusProbe.page).waitFor();
    focusProbe.setScenario('held');
    const request = focusProbe.page.waitForRequest(candidate => candidate.url().includes('cursor=fixture-next'));
    await focusProbe.page.getByRole('button', { name: 'Daha fazla yükle' }).click();
    await request;
    const tab = focusProbe.page.getByRole('tab', { name: 'Yanıt beklenenler' });
    await tab.focus();
    focusProbe.release();
    await focusProbe.page.locator(`[data-tracking-job="${items[1].jobCardId}"]`).waitFor();
    assert.equal(await tab.evaluate(node => node === document.activeElement), true);
    report.checks.push({ name: 'Continuation leaves focus alone after the user moved it', status: 'passed',
      trackingReads: focusProbe.reads, apiCalls: focusProbe.api.calls });
  } finally {
    await focusProbe.context.close();
  }

  for (const role of ['ADMIN', 'STAFF']) {
    const probe = await open(sample, 'ready', role);
    try {
      await probe.page.goto(baseUrl + ROUTE);
      if (role === 'ADMIN') {
        await state(probe.page).waitFor();
        assert.deepEqual(probe.views, [TRACKING]);
      } else {
        await probe.page.getByRole('heading', { name: 'Erişim yetkiniz yok' }).waitFor();
        assert.deepEqual(probe.views, []);
      }
      report.checks.push({ name: `${role} direct tracking route`, status: 'passed',
        apiCalls: probe.api.calls, trackingReads: probe.reads });
    } finally {
      await probe.context.close();
    }
  }
}
