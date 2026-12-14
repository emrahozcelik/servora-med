/** Run after npm run build. All reads and writes use synthetic responses. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { MODES, setupRoutedPage, jobId, contactId, customerId, contactRecord, staff } from './ui-009-p02-pilots.mjs';

const output = resolve(process.env.P024_OUT || '.ui-evidence/p024');
await mkdir(output, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
const results = [];
async function exercise(mode, surface, role, test) {
  console.log(mode.name, surface);
  const session = await setupRoutedPage(browser, base, mode, role, [/409 \(Conflict\)/, /net::ERR_FAILED/]);
  const { page } = session;
  const capture = async (state, focus) => {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const result = await page.evaluate(selector => {
      const el = document.activeElement;
      const box = el.getBoundingClientRect();
      const panel = el.closest('[role=dialog]');
      const top = panel?.getBoundingClientRect().top ?? 0;
      const bottom = panel?.getBoundingClientRect().bottom ?? innerHeight;
      return {
        overflow: document.documentElement.scrollWidth > innerWidth ||
          [...document.querySelectorAll('.form-drawer,.contact-compare,.contact-review')].some(x => x.scrollWidth > x.clientWidth + 1),
        focus: el.tagName + '.' + el.className,
        matches: !selector || el.matches(selector),
        visible: !selector || (box.top >= top && box.bottom <= bottom && box.left >= 0 && box.right <= innerWidth &&
          el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))),
      };
    }, focus);
    const id = [mode.name, surface, state].join('-');
    await page.screenshot({ path: resolve(output, id + '.png') });
    assert(!result.overflow && result.matches && result.visible, id + JSON.stringify(result));
    results.push({ id, ...result });
  };
  const button = name => page.getByRole('button', { name, exact: true });
  await test({ page, capture, button, ready: session.waitReady });
  assert.equal(session.getMutationCount(), 0, 'Unplanned mutation');
  await session.close();
}

async function crm({ page, capture, button, ready }) {
  const writes = [];
  const initial = { ...contactRecord, isPrimary: false };
  const latest = { ...initial, version: 2, phone: '0212 000 00 34', email: 'klinik@example.test' };
  await page.route('**/api/customers/*/contacts/*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: writes.length ? latest : initial });
    assert.equal(route.request().method(), 'PATCH');
    writes.push(route.request().postDataJSON());
    return writes.length === 1
      ? route.fulfill({ status: 409, json: { code: 'VERSION_CONFLICT', error: 'Kayıt güncellendi.' } })
      : route.fulfill({ json: { ...latest, title: 'Klinik direktörü', version: 3 } });
  });
  await page.goto(base + '/customers/' + customerId + '/contacts/' + contactId);
  await page.locator('#contact-name').waitFor();
  await ready();
  await page.fill('#contact-title', 'Direktör');
  await page.fill('#contact-phone', '0212 000 00 22');
  await button('Bilgileri kaydet').click();
  await button('Değişiklikleri karşılaştır').waitFor();
  for (const text of ['Bilgileri kaydet','Birincil kişi yap','Kalıcı olarak sil']) assert(await button(text).isDisabled());
  await capture('locked');
  await button('Değişiklikleri karşılaştır').click();
  await page.locator('#compare-title').waitFor();
  await capture('choose', '#compare-title');
  assert.equal(await page.getByRole('radio').count(), 2);
  assert(await button('Forma aktar').isEnabled());
  await button('Forma aktar').click();
  await page.locator('#compare-phone-error').waitFor();
  await capture('missing', 'input[name="phone"][aria-invalid="true"]');
  const validation = await page.evaluate(() => {
    const target = document.activeElement.closest('label');
    const error = document.getElementById(document.activeElement.getAttribute('aria-describedby'));
    const hit = el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    };
    return { message: hit(error), indicator: getComputedStyle(target).outlineStyle !== 'none' };
  });
  assert.deepEqual(validation, { message: true, indicator: true });
  assert.equal(writes.length, 1);
  await button('Taslağa dön').click();
  assert.equal(await page.inputValue('#contact-title'), 'Direktör');
  await page.fill('#contact-title', 'Klinik direktörü');
  for (const text of ['Bilgileri kaydet','Birincil kişi yap','Kalıcı olarak sil']) assert(await button(text).isDisabled());
  await page.press('#contact-title', 'Enter');
  assert.equal(writes.length, 1);
  await button('Değişiklikleri karşılaştır').click();
  await page.getByRole('radio').last().check();
  await button('Forma aktar').click();
  assert.equal(writes.length, 1);
  assert.equal(await page.inputValue('#contact-title'), 'Klinik direktörü');
  assert.equal(await page.inputValue('#contact-phone'), latest.phone);
  await capture('review');
  await button('Bilgileri kaydet').click();
  await page.locator('.contact-save-status').filter({ hasText: 'Kaydedildi' }).waitFor();
  assert.deepEqual(writes[1], { expectedVersion: 2, name: initial.name, phone: latest.phone, email: latest.email, title: 'Klinik direktörü' });
  assert.equal(writes.length, 2);
}

async function suggestion({ page, capture, button, ready }) {
  const writes = [];
  await page.route('**/api/job-cards/*/change-requests', route => {
    writes.push(route.request().postDataJSON());
    if (writes.length === 1) return route.abort('failed');
    return route.fulfill({ status: 201, json: { jobCardId: jobId, changeRequestId: '77777777-7777-4777-8777-777777777777', requestedAt: '2026-12-13T10:01:00.000Z' } });
  });
  await page.goto(base + '/jobs/' + jobId);
  await page.locator('[data-change-request-action]').waitFor();
  await ready();
  await page.locator('[data-change-request-action]').click();
  await page.selectOption('#change-request-reason', 'CUSTOMER_POSTPONED');
  await page.fill('#change-request-text', 'Müşteri görüşmeyi 15 Aralık Salı saat 10.00’a almak istiyor.');
  await button('Öneriyi gönder').click();
  await button('Durumu kontrol et').waitFor();
  await capture('unknown', '.change-request-outcome');
  await page.route(url => url.pathname === '/api/job-cards/' + jobId, route => route.abort('failed'), { times: 1 });
  await button('Durumu kontrol et').click();
  await button('Tekrar kontrol et').click();
  await button('Aynı öneriyi tekrar dene').waitFor();
  await capture('retry', '.change-request-outcome');
  assert.equal(writes.length, 1);
  await page.route(url => url.pathname === '/api/job-cards/' + jobId, route => route.abort('failed'), { times: 1 });
  await button('Aynı öneriyi tekrar dene').click();
  await button('İş bilgilerini yenile').waitFor();
  await capture('receipt');
  assert.match(await page.locator('body').innerText(), /Öneriniz iletildi/);
  await button('İş bilgilerini yenile').click();
  await button('İş bilgilerini yenile').waitFor({ state: 'hidden' });
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1], writes[0]);
}

async function calendar({ page, capture, button, ready }) {
  let held;
  let writes = 0;
  let reads = 0;
  const items = [];
  await page.route('**/api/calendar?*', route => {
    reads++;
    return route.fulfill({ json: { items } });
  });
  await page.route('**/api/calendar/assignees', route => route.fulfill({ json: { items: [staff] } }));
  await page.route('**/api/calendar/events', route => { writes++; held = route; });
  await page.goto(base + '/calendar');
  const opener = page.getByRole('button', { name: /Kişisel plan ekle|Yeni plan/ }).first();
  await opener.waitFor();
  await ready();
  await opener.click();
  await page.fill('.calendar-form input[maxlength="200"]', 'Klinik ziyareti');
  await button('Kaydet').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-saving-plan]').waitFor();
  await capture('pending','[data-saving-plan]');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await capture('next','.form-drawer .drawer-close');
  await page.keyboard.press('Shift+Tab');
  await capture('back','[data-saving-plan]');
  await page.keyboard.press('Shift+Tab');
  await capture('previous','.calendar-form .secondary-button');
  assert.equal(writes, 1);
  await held.fulfill({ status: 409, json: { error: 'Plan çakışması.', code: 'CONFLICT' } });
  await button('Kaydet').waitFor();
  assert(await button('Vazgeç').evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  await page.locator('.calendar-form').waitFor({ state: 'hidden' });
  assert(await opener.evaluate(el => el === document.activeElement));

  // EventSource is disabled in the shared fixture. Only a post-save read can
  // put A on the agenda. B must keep both its draft and actual focus.
  await opener.click();
  const title = page.locator('.calendar-form input[maxlength="200"]');
  await title.fill('Plan A');
  const sent = page.waitForRequest('**/api/calendar/events');
  await button('Kaydet').click();
  await sent;
  await page.locator('[data-saving-plan]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.calendar-form').waitFor({ state: 'hidden' });
  await opener.click();
  await title.click();
  await title.fill('Plan B taslağı');
  await capture('draft', '.calendar-form input[maxlength="200"]');
  const draftBounds = await title.boundingBox();
  const priorReads = reads;
  const saved = {
    id: 'plan-a', title: 'Plan A', source: 'MANUAL', status: 'ACTIVE', version: 1,
    startsAt: '2026-12-13T10:00:00.000Z', endsAt: '2026-12-13T11:00:00.000Z',
    timezone: 'Europe/Istanbul', assignedUser: staff, createdBy: staff, updatedBy: staff,
    canEdit: true, canCancel: true, description: null,
  };
  items.push(saved);
  await held.fulfill({ status: 201, json: saved });
  await page.locator('.calendar-agenda-section h3').filter({ hasText: 'Plan A' }).waitFor();
  assert.equal(reads, priorReads + 1);
  assert.equal(writes, 2);
  assert.equal(await title.inputValue(), 'Plan B taslağı');
  await capture('late', '.calendar-form input[maxlength="200"]');
  assert.deepEqual(await title.boundingBox(), draftBounds);
}

try {
  for (const mode of MODES) {
    await exercise(mode, 'crm', 'ADMIN', crm);
    await exercise(mode, 'staff', 'STAFF', suggestion);
    await exercise(mode, 'calendar', 'MANAGER', calendar);
  }
  await writeFile(resolve(output, 'results.json'), JSON.stringify(results, null, 2));
} finally {
  await browser.close();
  await server.close();
}
