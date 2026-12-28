import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const HISTORY = '/api/job-cards/interventions/history';
const ACTIVE = '/api/job-cards/interventions';
const ROUTE = '/jobs/interventions';
const utc = (hour) => `2026-11-29T${hour}:00:00.000000Z`;

export async function runHistoryAcceptance({ browser, baseUrl, shots, report, matrix, installApi, allItems, manager }) {
  const job = allItems[0];
  const customer = { ...job.customer, status: 'inactive' };
  const assignee = { ...job.assignee, active: false };
  const actor = { id: manager.id, name: manager.name, active: true };
  const currentContext = { jobTitle: job.title, customer, offerAssignee: null,
    closedBy: null, resolutionActor: null, linkedJobAvailable: false };
  const episodes = [
    {
      sourceKind: 'ASSIGNMENT_OFFER', sourceId: '80000000-0000-4000-8000-000000000001',
      jobCardId: job.jobCardId, jobType: job.type, eventAt: utc('14'), sourceCaseAt: utc('12'), physicalClosedAt: utc('14'),
      closedByUserId: assignee.id, outcomeCode: 'OFFER_DECLINED',
      managerResolution: { kind: 'PROPOSAL_ACCEPTED', at: utc('15'), actorUserId: actor.id, successorOfferId: null },
      offer: { openedAt: utc('12'), openedByUserId: actor.id, closeReason: 'SCHEDULE_CONFLICT' },
      currentContext: { ...currentContext, offerAssignee: assignee,
        closedBy: assignee, resolutionActor: actor },
    },
    {
      sourceKind: 'CHANGE_REQUEST', sourceId: '80000000-0000-4000-8000-000000000002',
      jobCardId: job.jobCardId, jobType: job.type, eventAt: utc('13'), sourceCaseAt: utc('09'), physicalClosedAt: utc('13'),
      closedByUserId: actor.id, outcomeCode: 'REQUEST_ACKNOWLEDGED',
      managerResolution: { kind: 'ACKNOWLEDGED_ONLY', at: utc('13'), actorUserId: actor.id, successorOfferId: null },
      request: { reasonCode: 'CUSTOMER_POSTPONED', linkedJobCardId: null },
      currentContext: { ...currentContext, closedBy: actor, resolutionActor: actor },
    },
    {
      sourceKind: 'ASSIGNMENT_OFFER', sourceId: '80000000-0000-4000-8000-000000000003',
      jobCardId: job.jobCardId, jobType: job.type, eventAt: utc('10'), sourceCaseAt: utc('10'), physicalClosedAt: utc('11'),
      closedByUserId: null, outcomeCode: 'OFFER_EXPIRED', managerResolution: null,
      offer: { openedAt: utc('08'), openedByUserId: actor.id, closeReason: null },
      currentContext: { ...currentContext, jobTitle: null, customer: null, offerAssignee: assignee },
    },
  ];

  const open = async (sample, role = 'MANAGER', long = false) => {
    const context = await browser.newContext({
      viewport: { width: sample.width, height: sample.height }, deviceScaleFactor: sample.dpr ?? 1,
      locale: 'tr-TR', timezoneId: report.timezone, reducedMotion: sample.motion ?? 'no-preference', serviceWorkers: 'block',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const api = await installApi(page, { actor: { ...manager, role } });
    const source = long ? [...episodes, ...Array.from({ length: 23 }, (_, index) => ({
      ...episodes[2], sourceId: `80000000-0000-4000-a000-${String(index).padStart(12, '0')}`,
    }))] : episodes;
    const pageSize = long ? 25 : 2;
    const historyReads = [];
    let scenario = 'ready';
    let release;
    await page.route(`**${HISTORY}?**`, async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const cursor = params.get('cursor');
      const filter = params.get('filter') ?? 'ALL';
      const fromDate = params.get('fromDate') ?? '2026-11-24';
      const toDate = params.get('toDate') ?? '2026-11-30';
      historyReads.push({ filter, fromDate, toDate, cursor });
      if (scenario === 'forbidden') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN' } });
      if (scenario === 'error' || (scenario === 'appendError' && cursor)) {
        return route.fulfill({ status: 503, json: { code: 'READ_FAILED' } });
      }
      if (scenario === 'expired' && cursor) {
        return route.fulfill({ status: 409, json: { code: 'CURSOR_RESTART_REQUIRED' } });
      }
      if (scenario === 'loading' || (scenario === 'held' && cursor)) await new Promise((resolveHold) => { release = resolveHold; });
      const matched = scenario === 'empty' || fromDate > '2026-11-29'
        ? [] : source.filter((episode) => filter === 'ALL' || episode.sourceKind === filter);
      await route.fulfill({
        json: {
          evaluatedAt: report.fixedClock, range: { fromDate, toDate, timeZone: report.timezone }, filter,
          totalEpisodes: matched.length, items: cursor ? matched.slice(pageSize) : matched.slice(0, pageSize),
          nextCursor: !cursor && matched.length > pageSize ? 'fixture-next' : null,
        },
      }).catch((error) => {
        if (scenario !== 'held' && scenario !== 'loading') throw error;
      });
    });
    if (sample.textScale) await page.addInitScript((scale) => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale}%`; });
    }, sample.textScale);
    return {
      context, page, api, historyReads, setScenario: (value) => { scenario = value; },
      releaseCursor: () => release?.(),
    };
  };

  const history = (page, state = 'ready') => page.locator(`[data-intervention-phase="history"][data-intervention-state="${state}"]`);
  const shot = async (page, name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(shots, `history-${name}.png`), animations: 'disabled' });
    return `screenshots/history-${name}.png`;
  };
  for (const sample of matrix) {
    const { context, page, api, historyReads } = await open(sample);
    await page.goto(`${baseUrl}${ROUTE}?view=history`);
    await history(page).waitFor();
    const geometry = await page.locator('.intervention-center').evaluate((root) => ({
      width: document.documentElement.scrollWidth,
      rootFont: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      targets: [...root.querySelectorAll('[role="tab"], button, input[type="date"]:not(.wheel-field-proxy), a[data-return-target], .servora-ant-segmented-item-label')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ text: el.textContent.trim(), width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })),
    }));
    assert.ok(geometry.width <= sample.width + 1, `${sample.name}: ${geometry.width}px layout overflow`);
    for (const target of geometry.targets) {
      assert.ok(target.width >= 44 && target.height >= 44, `${sample.name}: small target ${JSON.stringify(target)}`);
    }
    assert.equal(await page.locator('[data-history-episode]').count(), 2);
    assert.equal(await page.locator('dt', { hasText: /^Güncel iş başlığı$/ }).count(), 2);
    assert.equal(await page.locator('[data-history-episode] h3', { hasText: job.title }).count(), 0);
    assert.equal(await page.locator('dt', { hasText: /^Karar$/ }).count(), 1);
    assert.match(await page.getByText(/Önerilen zaman onaylandı/).textContent(), /Murat Yönetici/);
    assert.equal(await page.getByText('Ayşe Personel · Pasif', { exact: true }).count(), 2);
    assert.equal(await page.getByText(`${customer.name} · Pasif`, { exact: true }).count(), 2);
    assert.equal(api.calls.some(({ path }) => path === ACTIVE), false);
    assert.equal(historyReads.length, 1);
    report.captures.push({ ...sample, geometry, apiCalls: api.calls, historyReads, screenshot: await shot(page, sample.name) });
    if (sample.textScale || sample.dpr) {
      const action = page.getByRole('link', { name: 'İşin güncel durumunu aç' }).first();
      await action.scrollIntoViewIfNeeded();
      assert.ok(await action.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), `${sample.name}: the history action is obscured after scrolling`);
      report.checks.push({ name: `${sample.name} history action`, status: 'passed', screenshot: await shot(page, `${sample.name}-action`) });
    }
    if (['standard-phone', 'small-mobile', 'text-200', 'reflow-400-equivalent'].includes(sample.name)) {
      await page.getByText('Özel aralık', { exact: true }).click();
      const field = page.getByRole('button', { name: /^Başlangıç:/ });
      const box = await field.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, `${sample.name}: small compact date target`);
      await field.click();
      const wheel = page.getByRole('dialog');
      await wheel.waitFor();
      const done = wheel.getByRole('button', { name: 'Tamam' });
      await done.scrollIntoViewIfNeeded();
      assert.ok(await done.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44
          && node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      }), `${sample.name}: wheel confirmation target is obscured`);
      report.checks.push({ name: `${sample.name} date wheel`, status: 'passed', screenshot: await shot(page, `${sample.name}-wheel`) });
      await done.click();
      assert.equal(await wheel.count(), 0);
    }
    await context.close();
  }

  const run = await open({ width: 1440, height: 900 });
  const { page, api, historyReads } = run;
  await page.goto(`${baseUrl}${ROUTE}?view=unknown`);
  const activeTab = page.getByRole('tab', { name: 'Müdahale gerekenler' });
  const historyTab = page.getByRole('tab', { name: 'Geçmiş' });
  await page.locator('[data-intervention-phase="active"][data-intervention-state="ready"]').waitFor();
  assert.equal(historyReads.length, 0);
  await activeTab.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  assert.equal(await historyTab.evaluate((el) => el === document.activeElement), true);
  assert.equal(historyReads.length, 0);
  await page.keyboard.press('Enter');
  await history(page).waitFor();
  await page.getByText('Bugün', { exact: true }).click();
  assert.equal(historyReads.length, 1);
  await page.getByRole('button', { name: 'Uygula' }).click();
  await history(page, 'empty').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('fromDate'), '2026-11-30');
  assert.equal(new URL(page.url()).searchParams.get('toDate'), '2026-11-30');
  report.checks.push({ name: 'Draft date, apply and empty state', status: 'passed', screenshot: await shot(page, 'empty') });

  await page.locator('#history-from').fill('2026-10-01');
  await page.getByRole('button', { name: 'Uygula' }).click();
  await page.getByText('En fazla 31 günlük bir aralık seçin.').waitFor();
  await page.locator('#history-to').fill('2026-09-30');
  await page.getByRole('button', { name: 'Uygula' }).click();
  await page.getByText('Başlangıç tarihi bitiş tarihinden sonra olamaz.').waitFor();
  assert.equal(historyReads.length, 2);
  report.checks.push({ name: 'Range validation does not read', status: 'passed', screenshot: await shot(page, 'invalid-range') });

  await page.goBack();
  await history(page).waitFor();
  await page.getByRole('button', { name: 'Personel talepleri' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-history-episode]').length === 1);
  assert.equal(new URL(page.url()).searchParams.get('filter'), 'CHANGE_REQUEST');
  await page.reload();
  await history(page).waitFor();
  const detail = page.getByRole('link', { name: 'İşin güncel durumunu aç' });
  const target = await detail.getAttribute('data-return-target');
  await detail.click();
  await page.waitForURL(`**/jobs/${job.jobCardId}`);
  await history(page).waitFor({ state: 'hidden' });
  const readsBeforeFirstReturn = historyReads.length;
  await page.goBack();
  await history(page).waitFor();
  assert.equal(historyReads.length, readsBeforeFirstReturn + 1);
  await page.waitForFunction((key) => document.activeElement?.getAttribute('data-return-target') === key, target);
  report.checks.push({ name: 'URL persists filter and episode focus on detail return', status: 'passed' });
  await detail.click();
  await page.waitForURL(`**/jobs/${job.jobCardId}`);
  await history(page).waitFor({ state: 'hidden' });
  run.setScenario('empty');
  await page.goBack();
  await history(page, 'empty').waitFor().catch(async (error) => {
    report.historyReturnFailure = { url: page.url(), historyReads, screen: await page.locator('main').innerText() };
    throw error;
  });
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-intervention-return-fallback'));
  report.checks.push({ name: 'Absent return episode focuses the empty state', status: 'passed' });
  run.setScenario('ready');

  await page.getByRole('button', { name: 'Tümü' }).click();
  await history(page).waitFor();
  const more = page.getByRole('button', { name: 'Daha fazla yükle' });
  run.setScenario('appendError');
  await more.click();
  await page.getByText('Sonraki sayfa yüklenemedi.').waitFor();
  report.checks.push({ name: 'Continuation error retains current episodes', status: 'passed', screenshot: await shot(page, 'append-error') });
  run.setScenario('expired');
  await page.getByRole('button', { name: 'Tekrar dene' }).click();
  await history(page, 'stale').waitFor();
  const footer = page.locator('.intervention-pagination');
  assert.equal(await footer.getByRole('button', { name: 'Listeyi yenile' }).isEnabled(), true);
  assert.equal(await footer.getByRole('button', { name: 'Listeyi yenile' }).evaluate((el) => el === document.activeElement), true);
  report.checks.push({ name: 'Expired cursor requires first-page refresh', status: 'passed', screenshot: await shot(page, 'stale') });
  run.setScenario('ready');
  await page.getByRole('button', { name: 'Listeyi yenile' }).click();
  await history(page).waitFor();
  await more.click();
  await page.waitForFunction(() => document.querySelectorAll('[data-history-episode]').length === 3);
  const expired = page.locator('[data-history-episode]').last();
  assert.equal(await expired.locator('a').count(), 0);
  assert.equal(await expired.locator('dt', { hasText: 'Yanıtlayan' }).count(), 0);
  report.checks.push({ name: 'Cursor continuation and unavailable records', status: 'passed' });

  await page.reload();
  await history(page).waitFor();
  run.setScenario('held');
  const cursorRequest = page.waitForRequest((request) => request.url().includes('cursor=fixture-next'));
  const cancelled = page.waitForEvent('requestfailed', (request) => request.url().includes('cursor=fixture-next'));
  await more.click();
  await cursorRequest;
  await historyTab.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Space');
  await cancelled;
  run.releaseCursor();
  await page.locator('[data-intervention-phase="active"][data-intervention-state="ready"]').waitFor();
  assert.equal(await history(page).count(), 0);
  report.checks.push({ name: 'Manual keyboard activation and cancellation on view switch', status: 'passed', apiCalls: api.calls });

  run.setScenario('loading');
  const firstHistoryRead = page.waitForRequest((request) => new URL(request.url()).pathname === HISTORY);
  await historyTab.click();
  await firstHistoryRead;
  await history(page, 'loading').waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Bugün' }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Uygula' }).isDisabled(), true);
  report.checks.push({ name: 'Loading waits for the organization timezone', status: 'passed', screenshot: await shot(page, 'loading') });
  run.releaseCursor();
  await history(page).waitFor();

  await activeTab.click();
  run.setScenario('error');
  await historyTab.click();
  await history(page, 'error').waitFor();
  report.checks.push({ name: 'First read failure', status: 'passed', screenshot: await shot(page, 'error') });
  run.setScenario('ready');
  await page.getByRole('button', { name: 'Tekrar dene' }).click();
  await history(page).waitFor();
  await page.evaluate((id) => window.__emitServoraChange({
    id: '1', type: 'job.updated', entity: { type: 'job-card', id },
    resourceKeys: ['job-list'], occurredAt: '2026-11-30T09:01:00.000Z',
  }), job.jobCardId);
  await history(page, 'stale').waitFor();
  report.checks.push({ name: 'Realtime stale state', status: 'passed', screenshot: await shot(page, 'realtime-stale') });
  run.setScenario('forbidden');
  await page.getByRole('button', { name: 'Listeyi yenile' }).click();
  await history(page, 'forbidden').waitFor();
  assert.equal(await page.locator('[data-history-episode]').count(), 0);
  report.checks.push({ name: 'Access loss clears records', status: 'passed', screenshot: await shot(page, 'forbidden') });
  run.setScenario('ready');
  await page.reload();
  await history(page).waitFor();
  await page.clock.setFixedTime(new Date('2026-12-01T00:00:00.000Z'));
  await page.getByText('Bugün', { exact: true }).click();
  assert.equal(await page.locator('#history-from').inputValue(), '2026-12-01');
  assert.equal(await page.locator('#history-to').inputValue(), '2026-12-01');
  report.checks.push({ name: 'Today preset crosses organization-local midnight', status: 'passed' });
  await run.context.close();

  const phone = await open({ width: 390, height: 844 }, 'MANAGER', true);
  const phonePage = phone.page;
  await phonePage.goto(`${baseUrl}${ROUTE}?view=history`);
  await history(phonePage).waitFor();
  assert.equal(await phonePage.locator('[data-history-episode]').count(), 25);
  phone.setScenario('expired');
  await phonePage.getByRole('button', { name: 'Daha fazla yükle' }).click();
  const phoneFooter = phonePage.locator('.intervention-pagination');
  await phoneFooter.getByText(/Sayfalama oturumu sona erdi/).waitFor();
  assert.equal(await phoneFooter.getByRole('button', { name: 'Listeyi yenile' }).evaluate((el) => el === document.activeElement), true);
  assert.ok(await phoneFooter.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= document.querySelector('.mobile-bottom-nav').getBoundingClientRect().top;
  }));
  report.checks.push({ name: 'Mobile cursor recovery at the end of 25 records', status: 'passed', screenshot: await shot(phonePage, 'pagination-phone') });
  await phone.context.close();

  for (const role of ['ADMIN', 'STAFF']) {
    const scoped = await open({ width: 390, height: 844 }, role);
    await scoped.page.goto(`${baseUrl}${ROUTE}?view=history`);
    if (role === 'ADMIN') {
      await history(scoped.page).waitFor();
      assert.equal(scoped.historyReads.length, 1);
    } else {
      await scoped.page.getByRole('heading', { name: 'Erişim yetkiniz yok' }).waitFor();
      assert.equal(scoped.historyReads.length, 0);
    }
    report.checks.push({ name: `${role} direct history route`, status: 'passed' });
    await scoped.context.close();
  }
}
