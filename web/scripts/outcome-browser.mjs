import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';
const dir = process.env.OUTCOME_BROWSER_DIR;
await mkdir(dir, { recursive: true, mode: 0o700 });
let input = '';
for await (const chunk of process.stdin) input += chunk;
const { api, cases } = JSON.parse(input);
assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/);
const server = await preview({
  configFile: false,
  logLevel: 'error',
  preview: {
    host: '127.0.0.1',
    port: 0,
    proxy: { '/api': { target: api } },
  },
});
const url = 'http://127.0.0.1:' + server.httpServer.address().port;
const legacy =
  process.env.OUTCOME_OLD_WEB &&
  (await preview({
    root: process.env.OUTCOME_OLD_WEB,
    configFile: false,
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: 0, proxy: { '/api': { target: api } } },
  }));
const oldUrl = legacy ? 'http://127.0.0.1:' + legacy.httpServer.address().port : null;
const browser = await chromium.launch({ headless: true });
const outcomes = [];
async function session(raw, staff, urlOverride = url) {
  const context = await browser.newContext({
    viewport: staff ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    timezoneId: 'Europe/Istanbul',
  });
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === urlOverride ? route.continue() : route.abort(),
  );
  await context.addCookies([{ name: 'servora_session', value: raw, httpOnly: true, url: urlOverride }]);
  const page = await context.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror', (e) => console.error('page error', e.message.slice(0, 180)));
  page.on('response', (r) => {
    if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, 'id'));
  });
  return page;
}
async function readLegacy(tab, id, phase) {
  if (!tab) return;
  const heading = tab.locator('[data-job-detail-section="heading"]');
  const navigate = (path) =>
    tab.evaluate((path) => {
      history.pushState({}, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);
  if (phase === 'initial') {
    await tab.goto(oldUrl + '/jobs/' + id);
    await tab.evaluate(() => {
      window.oldTab = true;
    });
  } else {
    await navigate('/jobs');
    await heading.waitFor({ state: 'hidden' });
    await navigate('/jobs/' + id);
  }
  await heading.waitFor();
  assert.equal(await tab.evaluate(() => window.oldTab), true);
  assert.equal(await tab.locator('[data-outcome-review]').count(), 0);
  console.log('legacy tab', phase);
}
// Use the same seven viewport / text / motion probes as the PM runner.
async function captureReview(page, region, target, name) {
  const viewport = page.viewportSize();
  // Start a fresh tab with reduced motion already active, as in the PM fixtures.
  const reduced = await page.context().newPage();
  try {
    reduced.setDefaultTimeout(8000);
    await reduced.setViewportSize({ width: 390, height: 844 });
    await reduced.emulateMedia({ reducedMotion: 'reduce' });
    await reduced.goto(page.url());
    let control;
    if (name === 'field-verification') {
      await reduced.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
      control = reduced.locator('[data-field-verification] select');
    } else {
      const op = name === 'manager-delivery' ? 'REQUEST' : name.split('-')[1];
      if (op === 'DIRECT_REPORT') {
        await reduced.locator('[data-past-meeting-record-trigger]').click();
        control = reduced.locator('[data-outcome-fields] legend').first();
      } else {
        if (await region.evaluate((el) => !!el.closest('[data-manager-recovery-form]'))) {
          await reduced.locator('[data-manager-recovery-trigger]').click();
        }
        control = reduced.locator('[data-outcome-choice="' + op + '"]');
        await control.waitFor();
        if (op !== 'REQUEST') {
          await control.check();
          if (await control.evaluate((el) => !!el.closest('[data-manager-recovery-form]'))) {
            await reduced.getByRole('button', { name: 'Seçimi incele', exact: true }).click();
          }
          control = reduced.locator('[data-outcome-fields] legend').first();
        }
      }
    }
    await control.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    assert(
      await reduced.evaluate(
        () =>
          matchMedia('(prefers-reduced-motion: reduce)').matches &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await reduced.screenshot({ path: dir + '/' + name + '-reduced-motion.png' });
  } finally {
    await reduced.close();
  }
  const original = await page.evaluate(() => document.documentElement.style.fontSize);
  try {
    for (const [mode, width, height] of [
      ['phone-320', 320, 800],
      ['phone-390', 390, 844],
      ['tablet', 768, 1024],
      ['desktop', 1440, 900],
      ['text-200', 1280, 900],
      ['reflow-400', 320, 225],
    ]) {
      await page.setViewportSize({ width, height });

      await page.evaluate(
        (size) => {
          document.documentElement.style.fontSize = size;
        },
        mode === 'text-200' ? '200%' : original,
      );
      await target.waitFor();
      await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const metrics = await region.evaluate(async (root) => {
        await document.fonts.ready;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const scroll = root.closest('[role="dialog"]') ?? root;
        return [
          document.documentElement.scrollWidth - innerWidth,
          scroll.scrollWidth - scroll.clientWidth,
          root.scrollWidth - root.clientWidth,
        ];
      });
      assert(
        metrics.every((d) => d <= 1),
        name + ' ' + mode + ' horizontal overflow ' + metrics,
      );
      await page.screenshot({ path: dir + '/' + name + '-' + mode + '.png' });
    }
  } finally {
    await page.setViewportSize(viewport);

    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, original);
  }
}

async function assertOutcomeReflow(page, control) {
  const viewport = page.viewportSize();
  const original = await page.evaluate(() => document.documentElement.style.fontSize);
  try {
    await page.keyboard.press('Shift');
    await control.focus();
    // Keep the same control focused across reflow. Do not scroll it into view in the test.
    for (const [width, height, size] of [[1280, 900, '200%'], [320, 225, original]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
      await page.waitForFunction(el => {
        if (document.activeElement !== el || !el.matches(':focus-visible')) return false;
        const label = el.closest('.manager-recovery-decision-row') ?? el;
        return [el, label].every(target => {
          const box = target.getBoundingClientRect();
          return target.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        });
      }, await control.elementHandle());
    }
  } finally {
    await page.evaluate(value => { document.documentElement.style.fontSize = value; }, original);
    await page.setViewportSize(viewport);
  }
}

async function action(page, sample, op, simulateLoss = false) {
  const { id, k } = sample;
  if (op === 'CONFIRM' || op === 'DECLARE' || op === 'APPLY') {
    await page.goto(url + (op === 'CONFIRM' ? '/jobs/interventions' : '/jobs'));
    const q = page.getByRole('region', { name: 'Bekleyen sonuçlandırma incelemeleri' });
    const link = q.locator('a[href="/jobs/' + id + '"]');
    if (k === 'T1' && op === 'APPLY') await assertOutcomeReflow(page, link);
    await link.click();
  } else await page.goto(url + '/jobs/' + id);
  const box = page.locator('[data-outcome-review]');
  if (op === 'DIRECT_REPORT') {
    const past = page.locator('[data-past-meeting-record-trigger]');
    await past.waitFor();
    assert.equal(await past.count(), 1);
    await past.press('Enter');
    await box.locator('[data-outcome-fields]').waitFor();
  } else {
    const trigger = page.locator('[data-manager-recovery-trigger="true"]');
    await box.or(trigger).first().waitFor();
    if (!(await box.isVisible())) await trigger.click();
    const choice = box.locator('[data-outcome-choice="' + op + '"]');
    await choice.waitFor();
    const inDrawer = await box.locator('xpath=ancestor::form[@data-manager-recovery-form]').count();
    if (inDrawer) {
      assert.equal(await box.locator('input[name=manager-recovery-decision]:checked').count(), 0);
      assert.equal(await box.locator('[data-recovery-fields]').count(), 0);
      await page.screenshot({ path: dir + '/' + k + '-' + op + '-decision.png' });
    }
    if (op === 'REQUEST' && k === 'T1') {
      await captureReview(page, box, choice, 'manager-delivery');
      const alternate = box.locator('input[value=RESCHEDULE]');
      await alternate.check();
      assert.equal(await box.locator('[data-outcome-fields]').count(), 0);
      assert.equal(await box.locator('[data-recovery-fields=RESCHEDULE]').count(), 1);
    }
    await choice.focus();
    await choice.press('Space');
    assert(await choice.isChecked());
    if (k === 'T1' && op === 'APPLY') await assertOutcomeReflow(page, choice);
    if (inDrawer) {
      assert.equal(await box.locator('input[name=manager-recovery-decision]:checked').count(), 1);
      await page.getByRole('button', { name: 'Seçimi incele', exact: true }).click();
      await box.locator('[data-outcome-fields] legend').first().waitFor();
      assert.equal(await page.locator('[data-recovery-submit]').count(), 0);
    }
  }
  assert.equal(await box.locator('[data-outcome-submit]').count(), 1);
  assert.equal(await box.locator('[data-recovery-fields]').count(), 0);
  if (k === 'T1' && op === 'REQUEST') {
    await box.locator('[data-outcome-fields] button.secondary-button').click();
    await page.waitForFunction(() => document.activeElement?.matches('[data-outcome-choice]:checked'));
    await page.getByRole('button', { name: 'Seçimi incele', exact: true }).press('Enter');
    await box.locator('[data-outcome-fields] legend').first().waitFor();
    assert(
      await box
        .locator('[data-outcome-fields] legend')
        .first()
        .evaluate((el) => el === document.activeElement),
    );
  }
  if (
    (k === 'T1' && op === 'APPLY') ||
    (k === 'E1' && op === 'CONFIRM') ||
    (k === 'S1' && op === 'DECLARE') ||
    k === 'G1'
  ) {
    await captureReview(page, box, box.locator('[data-outcome-fields] legend').first(), k + '-' + op);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (op === 'DECLARE' || op === 'DIRECT_REPORT' || (op === 'APPLY' && k.startsWith('T'))) {
    await box.getByRole('button', { name: /zamanı/ }).click();
    const hour = page.locator('[data-wheel-column="Saat"]');
    await hour.waitFor();
    const target = new Date(Date.now() - 80 * 60000);
    const localHour = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' }).format(
        target,
      ),
    );
    const current = new Date();
    if (
      localHour >
      Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Europe/Istanbul',
          hour: '2-digit',
          hourCycle: 'h23',
        }).format(current),
      )
    ) {
      await page.locator('[data-wheel-column="Gün"]').press('ArrowDown');
    }
    await hour.press('Home');
    for (let i = 0; i < localHour; i++) await hour.press('ArrowUp');
    await page.locator('[data-wheel-column="Dakika"]').press('Home');
    await page.getByRole('button', { name: 'Tamam', exact: true }).click();
    if (k.startsWith('T')) await box.getByRole('checkbox').check();
    else {
      await box.locator('select').selectOption('IN_PERSON');
      await box
        .locator('input[type=text],input:not([type])')
        .filter({ visible: true })
        .first()
        .fill('Sentetik müşteri');
    }
  }
  if (k === 'E1' && op === 'CONFIRM') await box.locator('[data-outcome-fields] input[value=RELEASE]').check();
  await box.locator('textarea').fill('Sentetik doğrulama, gerçek zaman ve kayıt incelendi.');
  if (simulateLoss) {
    // Fail before the server sees the write. Only an explicit canonical read may resume work.
    const pattern = '**/outcome-review?*';
    let posts = 0;
    const fail = (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts++;
      return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: 'Sentetik kesinti' } });
    };
    await page.route(pattern, fail);
    await box.locator('[data-outcome-submit]').press('Enter');
    const notice = page.locator('[data-job-detail-committed-refresh]');
    await notice.waitFor();
    await box.locator('[data-outcome-submit]').waitFor({state:'hidden'});
    assert.equal(await notice.evaluate(el => el === document.activeElement), true, k + ' feedback focus');
    await page.screenshot({ path: dir + '/' + k + '-unknown.png' });
    await notice.getByRole('button').click();
    await notice.waitFor({state:'hidden'});
    assert.equal(posts, 1);
    await page.unroute(pattern, fail);
    return;
  }
  await page.screenshot({ path: dir + '/' + k + '-' + op + '.png' });
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/outcome-review')),
    box.locator('[data-outcome-submit]').click(),
  ]);
  assert.equal(response.status(), 200, (await response.text()).slice(0, 180));
  const result = await response.json();
  console.log(k, op, result.phase);
  return result;
}
try {
  for (const sample of cases) {
    const { k, id } = sample;
    const staff = await session(sample.staff, true),
      manager = await session(sample.manager, false);
    const old = oldUrl ? await session(sample.manager, false, oldUrl) : null;
    try {
      await readLegacy(old, id, 'initial');
      if (k === 'E1') await calendar(manager, id, 1);
      if (k === 'T2') await action(manager, sample, 'REQUEST', true);
      if (k === 'G2') await action(staff, sample, 'DIRECT_REPORT', true);
      if (!k.startsWith('G')) await action(manager, sample, 'REQUEST');
      if (!k.startsWith('G')) await readLegacy(old, id, 'requested');
      if (k === 'E1' || k === 'S1') {
        await action(staff, sample, 'DECLARE');
        await action(manager, sample, 'CONFIRM');
      }
      const result = await action(staff, sample, k.startsWith('G') ? 'DIRECT_REPORT' : 'APPLY');
      if (k === 'E1') await calendar(manager, id, 0);
      await readLegacy(old, id, 'applied');
      await finish(staff, manager, sample, result);
      await readLegacy(old, id, 'completed');
      outcomes.push(k);
    } catch (e) {
      for (const p of [staff, manager]) console.log('screen', (await p.locator('body').innerText()).slice(-630));
      throw e;
    } finally {
      await old?.context().close();
      await staff.context().close();
      await manager.context().close();
    }
  }
  await writeFile(dir + '/completed.json', JSON.stringify(outcomes));
} finally {
  await browser.close();
  if (legacy) {
    legacy.httpServer.closeAllConnections();
    legacy.httpServer.close();
  }
  server.httpServer.closeAllConnections();
  server.httpServer.close();
}
async function calendar(page, id, count) {
  const search = new URLSearchParams({
    from: new Date(Date.now() - 86400000).toISOString(),
    to: new Date(Date.now() + 86400000).toISOString(),
  });
  const events = await page.request.get(url + '/api/calendar?' + search);
  assert.equal(events.status(), 200);
  assert.equal((await events.json()).items.filter((e) => e.jobCardId === id).length, count);
  console.log('E1 calendar', count);
}
async function notice(page, kind) {
  const list = await page.request.get(url + '/api/notifications');
  assert.equal(list.status(), 200);
  assert.equal((await list.json()).items.filter((n) => n.kind === kind).length, 1, kind);
}
async function finish(staff, manager, sample, result) {
  assert.equal(result.phase, 'APPLIED');
  if (!sample.k.startsWith('T')) {
    await staff.goto(url + '/jobs/' + sample.id);
    await staff.locator('.meeting-details button.secondary-button').click();
    const drawer = staff.locator('.meeting-result-drawer .form-drawer[role="dialog"]');
    await drawer.locator('#meeting-outcome').selectOption('NOT_INTERESTED');
    await drawer.locator('#meeting-summary').fill('Gerçekleşen görüşme kaydedildi. Yeni randevu talebi yok.');
    await drawer.getByRole('button', { name: 'Görüşme sonucunu kaydet', exact: true }).click();
    await drawer.waitFor({ state: 'hidden' });
    await staff.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
    const dialog = staff.getByRole('dialog');
    await dialog.locator('textarea').fill('Onay için sunuldu.');
    await dialog.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  await notice(manager, 'job.awaiting_approval');
  await manager.goto(url + '/jobs/' + sample.id);
  let retryReady;
  const pendingRetry = new Promise((resolve) => {
    retryReady = resolve;
  });
  let reads = 0;
  if (sample.k === 'T1') {
    await manager.route('**/field-verification?*', async (route) => {
      reads++;
      if (reads === 1) return route.fulfill({ status: 503, json: { message: 'Simulated read error' } });
      if (reads === 2) await pendingRetry;
      await route.continue();
    });
  }
  await manager.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
  const dialog = manager.getByRole('dialog');
  const approval = dialog.getByRole('button', { name: /^İşi onayla/ });
  if (sample.k === 'T1') {
    const retry = dialog.getByRole('button', { name: 'Yeniden yükle', exact: true });
    await retry.press('Enter');
    const anchor = dialog.locator('[data-field-verification]');
    await anchor.getByRole('status').waitFor();
    assert(await anchor.evaluate((el) => el === document.activeElement));
    assert(await approval.isDisabled());
    retryReady();
    await manager.waitForFunction(() => document.activeElement?.matches('[data-field-verification] select'));
    await captureReview(manager, anchor, anchor.locator('#callback-contact'), 'field-verification');
  }
  await dialog.getByText('Geçmiş gerçekleşme · Başlangıç konumu yok', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'İrtibat seç', exact: true }).click();
  assert(await dialog.locator('#callback-contact').evaluate(el => el === document.activeElement));
  const response = await manager.request.get(
    url + '/api/job-cards/' + sample.id + '/field-verification?includeSaleCapability=true',
  );
  assert.equal(response.status(), 200);
  const { review } = await response.json();
  const missing = await manager.request.post(
    url + '/api/job-cards/' + sample.id + '/approve?includeSaleCapability=true',
    {
      data: {
        clientActionId: crypto.randomUUID(),
        expectedVersion: review.jobVersion,
        note: 'Eski istemci isteği',
      },
    },
  );
  assert.equal(missing.status(), 409);
  assert.equal((await missing.json()).code, 'FIELD_VERIFICATION_REQUIRED');
  await dialog.getByLabel('Teyit alınan müşteri irtibatı').selectOption(review.contacts[0].id);
  if (!sample.k.startsWith('T')) {
    await dialog.getByRole('checkbox', { name: /müşteri görüşmenin yüz yüze/i }).check();
  }
  const now = new Date(Date.now() - 60000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  await dialog
    .getByLabel('Müşteri teyidinin zamanı')
    .fill(parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute);
  await dialog
    .getByLabel('Müşterinin bildirdiği bilgiler')
    .fill('Müşteri gerçekleşme zamanı ve iş kapsamını telefon görüşmesinde doğruladı.');
  await dialog.getByRole('button', { name: 'Onay notu ekle' }).click();
  await dialog.getByLabel('Onay notu').fill('Sonuç kontrol edildi.');
  await dialog.getByRole('button', { name: /^İşi onayla/ }).click();
  await dialog.waitFor({ state: 'hidden' });
  await manager.locator('[data-job-detail-section="feedback"]').waitFor();
  await manager.locator('[data-field-verification-audit="true"]').waitFor();
  await manager.screenshot({ path: dir + '/' + sample.k + '-approved.png' });
  await notice(staff, 'job.approved');
  console.log(sample.k, 'approved');
}
