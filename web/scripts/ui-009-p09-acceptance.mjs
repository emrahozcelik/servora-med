import { MODES } from './ui-009-p02-pilots.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
if (!process.env.P09_OUT) throw Error('Set P09_OUT');
await mkdir(process.env.P09_OUT, { recursive: true });
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK, USER_IDS, AUDIT_ENTITY_IDS as ids } from './ui-009-s3b-fixtures.mjs';
import { writeFile } from 'node:fs/promises';
const out = process.env.P09_OUT + '/';
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0],
  browser = await chromium.launch();
async function shoot(mode, key, role, row, path, state) {
  const w = mode.name;
  const page = await browser.newPage({
    viewport: { width: mode.width, height: mode.height },
    timezoneId: 'Europe/Istanbul',
    locale: 'tr-TR',
    serviceWorkers: 'block',
    reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference',
  });
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
  if (mode.textScale !== 100)
    await page.addInitScript(() =>
      document.addEventListener('DOMContentLoaded', () => (document.documentElement.style.fontSize = '200%')),
    );
  const api = createApi({ role, state, row }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => {
    const q = r.request(),
      u = new URL(q.url());
    if (!q.url().startsWith(base)) return r.abort();
    if (!u.pathname.startsWith('/api/')) return r.continue();
    const a = api(q.method(), u.pathname, u.searchParams, q);
    if (!a || a.status >= 400) errors.push([u.pathname, a?.status]);
    return r.fulfill({ status: a?.status ?? 500, json: a?.json ?? {} });
  });
  await page.goto(base + path);
  const file = out + key + '-' + w;
  const selector = {
    job: '.workflow-responsibility-edit',
    sale: '.workflow-context-link',
    staff: '.staff-profile-edit-disclosure',
    customer: '#customer-plan-title',
  }[key];
  await page.locator(selector).waitFor({ timeout: 6500 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(350);
  const pos = await page.evaluate((key) => {
    const main = document.querySelector('main');
    const loc = (el) => (el ? Math.round(el.getBoundingClientRect().top) : null);
    const terms = {
      job: ['Marmara Ortodonti Kliniği', 'Kontrole gönder', 'Yöneticiye öneri gönder'],
      sale: ['Anadolu Ağız ve Diş Sağlığı Polikliniği', 'Kontrolü tamamla ve işi kapat', 'Satılan ürünler'],
      customer: ['Ayşe Kaya', 'Dr. Ece Aydın', 'Titanyum implant ve abutment seti klinik teslimatı'],
      staff: ['İş geçmişi', 'Gizli yönetim notları', 'Operasyon raporunu aç'],
    };
    const all = [...main.querySelectorAll('*')].filter((x) => x.getClientRects().length);
    const b = main.querySelector('.detail-action .primary-button');
    const box = b?.getBoundingClientRect();
    if (document.documentElement.scrollWidth > innerWidth) throw Error('overflow');
    return {
      ...(b
        ? {
            bottom: Math.round(box.bottom),
            height: Math.round(box.height),
            hit: document.elementFromPoint(box.x + 10, box.bottom - 2)?.closest('button') === b,
          }
        : {}),
      ...Object.fromEntries(
        terms[key].map((term) => [
          term,
          loc(all.find((x) => x.innerText?.trim() === term && x.childElementCount < 3)),
        ]),
      ),
    };
  }, key);
  if (['phone-320', 'phone-390', 'desktop-1440'].includes(w) && ['job', 'sale'].includes(key))
    assert.ok(pos.hit && pos.height >= 44, JSON.stringify(pos));
  if (['job', 'sale'].includes(key))
    assert.equal(await page.locator('[data-job-detail-section=lifecycle]').count(), 1);
  if (key === 'job') assert.equal(await page.locator('.workflow-responsibility-actions button').count(), 2);
  if (key === 'customer') assert.equal(await page.locator('.customer-identity-facts a').count(), 1);
  await page.screenshot({ path: file + '.png', animations: 'disabled' });
  if (key === 'sale') {
    await page.locator('.workflow-context-link').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'sale-products-title');
    await page.getByRole('button', { name: 'Karar alanına dön' }).click();
    assert.ok(await page.evaluate(() => !!document.activeElement.closest('[data-job-decision-panel]')));
  }
  if (key === 'staff') {
    const summary = page.locator('.staff-profile-edit-disclosure summary');
    await summary.click();
    const title = page.locator('input[name=title]');
    await title.fill('Taslak');
    await summary.click();
    await summary.click();
    assert.equal(await title.inputValue(), 'Taslak');
    const notes = page.locator('.staff-profile-notes-disclosure summary');
    await notes.click();
    const body = page.locator('#confidential-note-body');
    await body.fill('Taslak not', { timeout: 4000 });
    await notes.click();
    await notes.click();
    assert.equal(await body.inputValue(), 'Taslak not');
  }
  assert.deepEqual(
    errors.filter(
      (e) => !(Array.isArray(e) && e[0].startsWith('/api/messaging/conversations/job/') && e[1] === 404),
    ),
    [],
  );
  await writeFile(file + '.json', JSON.stringify(pos));
  console.log(w, key, 'PASS');
  await page.close();
}
try {
  for (const w of MODES)
    await Promise.all([
      shoot(w, 'job', 'STAFF', 'R22.3-S', 'jobs/50000000-0000-4000-8000-000000000503', 'in-progress'),
      shoot(w, 'customer', 'MANAGER', 'R39', 'customers/' + ids.CUSTOMER_1, 'populated'),
      shoot(w, 'sale', 'MANAGER', 'R22.4', 'jobs/50000000-0000-4000-8000-000000000504', 'waiting-approval'),
      shoot(w, 'staff', 'ADMIN', 'R42', 'staff/' + USER_IDS.STAFF, 'populated'),
    ]);
} finally {
  await browser.close();
  await server.close();
}
