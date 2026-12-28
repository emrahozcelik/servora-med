// Run from web/ after npm run build. All responses are synthetic. Only the fixture can acknowledge notification reads.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApi, FIXED_CLOCK } from './ui-009-s3b-fixtures.mjs';
import { MODES } from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P04_OUT || '.ui-evidence/p04');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const results = [];
const failures = [];
const pilots = [
  ['customers', 'MANAGER', '.customer-list-card', 'R37'],
  ['staff', 'ADMIN', '[data-staff-id]', 'R26'],
  ['jobs', 'STAFF', '.job-list-card', 'R11'],
];

function fixtures(role, row) {
  const api = createApi({ role, row, state: 'populated' });
  const catalog = path => structuredClone(api('GET', '/api/' + path, new URLSearchParams()).json);
  const customers = catalog('customers').items;
  Object.assign(customers[0], { name: 'Göztepe Ağız ve Diş Sağlığı Polikliniği', assignedStaffName: 'Ayşe Nur Aksoy' });
  Object.assign(customers[1], { name: 'Ege Dental', status: 'prospect', assignedStaffName: null, assignedStaffUserId: null,
    primaryContact: null, city: 'İzmir', district: 'Konak' });
  Object.assign(customers[2], { name: 'Yenişehir Ortodonti ve Çene Cerrahisi Uygulama Merkezi', city: 'Bursa', district: 'Nilüfer' });
  for (let i = 4; i <= 7; i++) customers.push({ ...customers[0], id: customers[0].id.slice(0, -1) + i, name: 'Eğitim Kliniği ' + i });
  const jobs = catalog('job-cards').items;
  for (let i = jobs.length; i < 26; i++) jobs.push({ ...jobs[0], id: jobs[0].id.slice(0, -3) + (200 + i), title: 'Teslimat ' + i });
  const staff = role === 'STAFF' ? [] : catalog('staff');
  const names = ['Ayşe Nur Aksoy', 'Ayşe Naz Aksoy', 'Beyza Gül Özdemir Karahanoğlu Yılmaz', 'Cem Eren', 'Dilek Tekin', 'Fırat Polat', 'Gökçe Güneş'];
  const profiles = role === 'STAFF' ? [] : names.map((name, i) => {
    const item = structuredClone(staff[i % staff.length]);
    if (i) {
      item.id = item.id.slice(0, -2) + (30 + i);
      item.user.id = item.user.id.slice(0, -2) + (40 + i);
    }
    item.user.name = name;
    item.title = ['Saha Satış Temsilcisi', null, 'Klinik Uygulama ve Eğitim Uzmanı', 'Teknik Servis', 'Saha Satış Temsilcisi', 'Bölge Sorumlusu', 'Ürün Uzmanı'][i];
    item.managerName = i === 1 ? null : i % 3 ? 'Eda Güngör' : 'Deniz Demir';
    if (i === 1) item.managerUserId = null;
    return item;
  });
  return (method, url, request) => {
    const { pathname, searchParams } = url;
    if (method !== 'GET') return null;
    if (pathname === '/api/customers' || pathname === '/api/job-cards') {
      const isJob = pathname === '/api/job-cards';
      const limit = Number(searchParams.get('limit'));
      const offset = Number(searchParams.get('offset'));
      const items = isJob ? jobs : customers;
      return { status: 200, json: { items: items.slice(offset, offset + limit), limit, offset, total: items.length } };
    }
    if (pathname === '/api/staff' && role !== 'STAFF' && (searchParams.get('status') ?? 'active') === 'active') {
      return { status: 200, json: profiles };
    }
    const profile = profiles.find(item => pathname === '/api/staff/' + item.user.id);
    if (profile) return { status: 200, json: profile };
    return api(method, pathname, searchParams, request);
  };
}

// Read real pointer ownership, including the stretched title pseudo-element.
// A clipped target or an overlay intercepting a probe must fail.
async function target(control, minimum, stretched = false) {
  const result = await control.evaluate((el, { minimum, stretched }) => {
    const box = stretched ? el.closest('article') : el;
    box.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = box.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const offset = minimum / 2 - 1;
    // Sample both full axes and inscribed diagonals. Rounded corners are outside the target.
    const probes = [-offset, 0, offset].flatMap(dx => [-offset, 0, offset].map(dy => {
      const factor = dx && dy ? Math.SQRT1_2 : 1;
      const hit = document.elementFromPoint(x + dx * factor, y + dy * factor);
      return el.contains(hit);
    }));
    return { width: r.width, height: r.height, hits: probes.filter(Boolean).length, label: el.getAttribute('aria-label') || el.innerText };
  }, { minimum, stretched });
  assert(result.width >= minimum && result.height >= minimum && result.hits === 9, JSON.stringify(result));
  return result;
}

async function exercise(mode, [path, role, selector, row]) {
  const id = path + '-' + mode.name;
  const page = await browser.newPage({ viewport: { width: mode.width, height: mode.height },
    locale: 'tr-TR', timezoneId: 'Europe/Istanbul', serviceWorkers: 'block', reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference' });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(scale => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
    if (scale !== 100) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = scale + '%'; });
  }, mode.textScale);
  const reply = fixtures(role, row);
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!request.url().startsWith(base)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const res = reply(request.method(), url, request);
    if (!res || res.status >= 400) errors.push(request.method() + ' ' + url.pathname);
    return route.fulfill({ status: res?.status ?? 500, json: res?.json ?? {} });
  });
  try {
    await page.goto(base + path);
    const cards = page.locator(selector);
    const first = cards.first();
    await first.waitFor();
    await page.evaluate(async () => { await document.fonts.ready; });
    const shot = suffix => page.screenshot({ path: resolve(out, id + suffix + '.png'), animations: 'disabled' });
    await shot('');
    if (path === 'jobs' && mode.name === 'phone-320') {
      const button = first.locator('button:visible').first();
      assert(await button.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.bottom - 1));
      }), 'first command obscured');
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    const minimum = 44 * mode.textScale / 100;
    if (path === 'jobs' && ['phone-320', 'text-200'].includes(mode.name)) {
      const columns = await first.locator('.job-row-facts').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      assert.equal(columns, mode.name === 'text-200' ? 1 : 2);
    }
    const link = first.locator('h2 a');
    const measures = [await target(link, minimum, path !== 'jobs')];
    if (mode.name === 'text-200') await shot('-title');
    if (path === 'jobs') {
      const command = first.locator('button:visible').first();
      measures.push(await target(command, minimum));
      await link.focus();
      await page.keyboard.press('Tab');
      assert(await command.evaluate(e => document.activeElement === e));
      await page.keyboard.press('Shift+Tab');
      assert(await link.evaluate(e => document.activeElement === e));
      await first.locator('.job-row-type').click();
      assert.equal(new URL(page.url()).pathname, '/jobs');
      assert.equal(await first.locator('[data-job-overdue-signal]').count(), 0);
      assert.equal(await cards.nth(1).locator('.job-row-facts [data-job-overdue-signal]').count(), 1);
    }
    if (path === 'customers') measures.push(await target(page.getByRole('link', { name: 'Olası yinelenenler' }), minimum));
    const next = page.getByRole('button', { name: 'Sonraki sayfa' });
    const prev = page.getByRole('button', { name: 'Önceki sayfa' });
    const names = () => cards.locator('h2 a').allTextContents();
    const original = await names();
    measures.push(await target(next, minimum));
    if (mode.name === 'phone-390') await shot('-pager');
    await next.focus();
    await page.keyboard.press('Enter');
    const lastName = { customers: 'Eğitim Kliniği 7', staff: 'Gökçe Güneş', jobs: 'Teslimat 25' }[path];
    await page.getByRole('link', { name: lastName, exact: true }).waitFor();
    assert.deepEqual(await names(), [lastName]);
    if (path === 'staff' && mode.name === 'phone-390') {
      await link.click();
      await page.locator('.route-return-link:visible').first().click();
      await page.getByRole('link', { name: lastName, exact: true }).waitFor();
    }
    measures.push(await target(prev, minimum));
    await prev.focus();
    await page.keyboard.press('Space');
    await page.getByRole('link', { name: original[0], exact: true }).waitFor();
    assert.deepEqual(await names(), original);
    if (path === 'staff') {
      await page.getByRole('button', { name: 'Pasif', exact: true }).click();
      await page.locator('.staff-inactive').waitFor();
      assert.equal(await page.locator('.staff-inactive').innerText(), 'Pasif');
      if (mode.name === 'phone-390') await shot('-inactive');
    }
    assert.deepEqual(errors, []);
    results.push({ id, measures, lastName });
    console.log('PASS', id);
  } catch (error) {
    failures.push({ id, error: error.message, errors });
    console.error('FAIL', id, error.message.slice(0, 230), errors);
  } finally { await page.close(); }
}

async function journey(path, role, selector, row, command = false) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', serviceWorkers: 'block' });
  page.setDefaultTimeout(4500);
  const errors = [];
  const id = path + '-' + role + (command ? '-command-page-two' : '-return');
  const api = createApi({ role, row, state: path === 'jobs' ? 'accepted' : 'populated' });
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!request.url().startsWith(base)) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const permitted = request.method() === 'GET' || (request.method() === 'POST' && url.pathname === '/api/notifications/read-by-entity');
    const res = permitted && api(request.method(), url.pathname, url.searchParams, request);
    if (command && url.pathname === '/api/job-cards' && res) {
      const offset = Number(url.searchParams.get('offset'));
      const limit = Number(url.searchParams.get('limit'));
      const template = api('GET', '/api/job-cards', new URLSearchParams('q=Titanyum')).json.items[0];
      const matches = Array.from({ length: 26 }, (_, i) => ({
        ...template, id: template.id.slice(0, -3) + (300 + i), title: 'Titanyum seti ' + (i + 1),
      }));
      res.json = { items: matches.slice(offset, offset + limit), total: matches.length, limit, offset };
    }
    if (url.pathname === '/api/job-cards' && res?.json.items?.length && (!command || res.json.offset === 25)) {
      const job = api('GET', '/api/job-cards/50000000-0000-4000-8000-000000000501', new URLSearchParams()).json;
      const listItem = res.json.items[0];
      Object.assign(listItem, { id: job.id, title: job.title, version: job.version, status: job.status,
        scheduledAt: job.scheduledAt, scheduledEndsAt: job.scheduledEndsAt, allowedCommands: role === 'STAFF' ? ['START'] : [] });
    }
    const noConversation = url.pathname.startsWith('/api/messaging/conversations/job/') && res?.status === 404 && res.json.code === 'NOT_FOUND';
    if (!res || (res.status >= 400 && !noConversation)) errors.push(request.method() + ' ' + url.pathname + ' ' + res?.status);
    return route.fulfill({ status: res?.status ?? 500, json: res?.json ?? {} });
  });
  try {
    const q = path === 'customers' ? '?q=Anadolu' : path === 'jobs' ? '?q=Titanyum' : '';
    await page.goto(base + path + q);
    const first = page.locator(selector).first();
    await first.waitFor();
    const dup = page.getByRole('link', { name: 'Olası yinelenenler', exact: true });
    if (path === 'customers') assert.equal(await dup.count(), role === 'STAFF' ? 0 : 1);
    if (path === 'staff') {
      const inactive = page.getByRole('button', { name: 'Pasif', exact: true });
      if (role === 'ADMIN') {
        await inactive.click();
        await page.locator('.staff-inactive').waitFor();
      } else assert.equal(await inactive.count(), 0);
    }
    const link = first.locator('h2 a');
    if (command) {
      await page.getByRole('button', { name: 'Sonraki sayfa' }).click();
      await page.waitForURL(url => url.searchParams.get('offset') === '25');
      await page.getByRole('link', { name: 'Titanyum implant ve abutment seti klinik teslimatı' }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('q'), 'Titanyum');
    }
    const name = await link.innerText();
    const url = page.url();
    const href = await link.getAttribute('href');
    if (path === 'jobs') {
      assert.equal(await first.locator('[data-job-command="START"]:visible').count(), role === 'STAFF' ? 1 : 0);
      if (command) await first.locator('[data-job-command="START"]:visible').click();
      else {
        await link.focus();
        await page.keyboard.press('Enter');
      }
    } else {
      const rect = await first.boundingBox();
      await first.click({ position: { x: rect.width - 4, y: 5 } });
    }
    await page.waitForURL(base + href.slice(1));
    const back = page.locator('.route-return-link:visible').first();
    await back.waitFor();
    if (path === 'jobs') await page.locator('[data-job-detail-section="lifecycle"]').waitFor();
    await back.click();
    await page.waitForURL(url);
    await page.getByRole('link', { name, exact: true }).waitFor();
    if (path === 'customers' && role === 'MANAGER') {
      await dup.click();
      await page.getByRole('heading', { level: 1, name: 'Olası yinelenenler' }).waitFor();
      await page.getByRole('link', { name: 'İnceleme kayıtları' }).click();
      await page.getByRole('link', { name: 'Olası yinelenenlere dön' }).first().waitFor();
    }
    assert.deepEqual(errors, []);
    results.push({ id, name, query: new URL(url).search });
    console.log('PASS', id);
  } catch (error) {
    failures.push({ id, error: error.message, errors });
    console.error('FAIL', id, page.url(), error.message.slice(0, 230), errors);
  } finally { await page.close(); }
}

try {
  for (const [path, role, selector, row] of pilots) {
    for (const actor of [role, role === 'MANAGER' ? 'STAFF' : 'MANAGER']) await journey(path, actor, selector, row);
  }
  await journey(...pilots[2], true);
  for (const pilot of pilots) for (const mode of MODES) await exercise(mode, pilot);
  await writeFile(resolve(out, 'results.json'), JSON.stringify({ browser: browser.version(), results, failures }, null, 2));
  assert.equal(failures.length, 0);
} finally {
  await browser.close();
  await server.close();
}
