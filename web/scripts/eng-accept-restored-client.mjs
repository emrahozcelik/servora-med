// FP-15 and AK-03. Use only the verified #836 static bundle on the disposable
// restore. All API requests go to the unmodified V1 server, without test routes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { launchBrowser } from './eng-accept-browser.mjs';
import { preview } from 'vite';
import { checkLedgerAccess } from './eng-accept-access.mjs';

const env = process.env;
assert.equal(env.NODE_ENV, 'test');
const url = new URL(env.DATABASE_URL);
assert.equal(env.TEST_DATABASE_URL, url.href);
assert.equal(url.host, '127.0.0.1:55419');
assert.equal(url.username, 'eng_runtime');
assert.equal(url.pathname, '/servora_med_test_eng_restored856');
assert(!url.search);
const { Pool } = createRequire(new URL('../../server/package.json', import.meta.url))('pg');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const root = resolve(env.ENG_PRIOR_WEB_ROOT);
const dist = join(root, 'dist');
const files = [];
for (const file of await readdir(dist, { recursive: true, withFileTypes: true })) {
  assert(file.isFile() || file.isDirectory());
  if (file.isFile()) files.push(join(file.parentPath, file.name).slice(dist.length + 1));
}
const entries = [];
for (const file of files.sort()) entries.push('web/dist/' + file + ':' + hash(await readFile(join(dist, file))) + '\n');
// Release 85e8a4ea, GitHub artifact 17861623921. Include every static asset.
assert.equal(hash(entries.join('')), '77d79d3f05cd6f7636f5f5cf74bda7f53f64021812ee62665e34f9744f402ff7');
const script = '/assets/index-CJnuHCH0.js';
const seed = JSON.parse(await readFile(env.SEED_FILE, 'utf8'));
const customer = seed.customers.customerA;
const db = new Pool({ connectionString: url.href });
const tables = ['job_cards', 'job_card_activity_logs', 'job_card_schedule_revisions',
  'job_card_assignment_offers', 'processed_actions', 'visit_cycles', 'visit_cycle_members',
  'job_card_meeting_details', 'job_card_meeting_submissions', 'job_card_meeting_submission_resolutions',
  'draft_time_preferences', 'submission_preference_manifest', 'submission_schema_retries', 'calendar_reminders',
  'job_card_sale_details', 'job_card_sale_items', 'job_card_delivery_items'];
const snapshot = async () => (await db.query('SELECT ' + tables.map(table =>
  '(SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text) FROM ' + table + ' t) AS ' + table).join(','))).rows;
let browser, web;
try {
  await checkLedgerAccess(db);
  const { rows } = await db.query(`SELECT c.current_id, j.title, r.title AS purpose
    FROM visit_cycles c JOIN job_cards r ON r.id=c.root_id JOIN job_cards j ON j.id=c.current_id
    WHERE c.customer_id=$1 AND r.title='İmplant takibi' AND c.state='ACTIVE'
    AND j.assigned_to=$2 AND c.current_id<>c.root_id AND j.version=2`, [customer, seed.users.staffA.id]);
  assert.equal(rows.length, 1);
  const [active] = rows;
  const { rows: sales } = await db.query(`SELECT v.id AS visit, v.title, s.id AS sale, s.title AS sale_title
    FROM job_cards v JOIN job_cards s ON s.sale_source_visit_id=v.id
    JOIN job_cards d ON d.delivery_source_sale_id=s.id
    JOIN job_cards f ON f.source_job_card_id=v.id AND f.engagement_kind='FOLLOW_UP'
    WHERE v.title='Klinik malzeme görüşmesi' AND v.status='COMPLETED' AND s.status='COMPLETED'
      AND s.assigned_to=$1 AND d.id<>f.id`, [seed.users.staffA.id]);
  assert.equal(sales.length, 1);
  const [pair] = sales;
  const before = await snapshot();
  web = await preview({ root, configFile: false, envDir: false, preview: {
    host: '127.0.0.1', port: 55412, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:55411', changeOrigin: true } },
  } });
  browser = await launchBrowser();
  for (const user of [seed.users.staffA, seed.users.manager]) {
    const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:55412', locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul', serviceWorkers: 'block', viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const loaded = page.waitForResponse(r => new URL(r.url()).pathname === script);
    await page.goto('/');
    assert.equal(hash(await (await loaded).body()), hash(await readFile(join(dist, script))));
    await page.locator('input[type=email]').fill(user.email);
    await page.locator('input[type=password]').fill(env.F4_SEED_PASSWORD);
    await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
    await page.locator('input[type=password]').waitFor({ state: 'detached' });
    const me = (await (await ctx.request.get('/api/auth/me')).json()).user;
    assert.equal(me.id, user.id);
    assert.equal(me.role, user === seed.users.staffA ? 'STAFF' : 'MANAGER');
    const job = '/api/job-cards/' + active.current_id;
    assert.equal((await ctx.request.get(job + '/meeting-details/follow-up-time?expectedVersion=2')).status(), 404);
    await page.goto('/jobs/' + active.current_id);
    await page.getByText(active.title, { exact: true }).first().waitFor();
    await page.reload();
    await page.getByText(active.title, { exact: true }).first().waitFor();
    await page.screenshot({ path: join(env.ENG_UI_OUTPUT, me.role + '-836-restored.png') });
    await page.goto('/jobs/' + pair.visit);
    const link = page.locator('.related-sales a[href="/jobs/' + pair.sale + '"]');
    assert.equal(await link.innerText(), pair.sale_title);
    await link.click();
    const source = page.locator('[data-sale-source] a[href="/jobs/' + pair.visit + '"]');
    await source.waitFor();
    await page.reload();
    assert.equal(await source.innerText(), pair.title);
    await source.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(env.ENG_UI_OUTPUT, me.role + '-836-restored-sale.png') });
    if (me.role === 'STAFF') {
      await page.goto('/jobs/new-meeting?customerId=' + customer);
      for (const kind of ['CUSTOMER_VISIT', 'FOLLOW_UP']) {
        await page.locator('#meeting-engagement-kind').selectOption(kind);
        await page.locator('#meeting-title').fill(active.purpose.toLocaleUpperCase('tr').replace(' ', '  '));
        const date = new Date(Date.now() + 65 * 86400000).toISOString().slice(0, 10);
        await page.locator('#meeting-scheduled-at').fill(date + 'T11:00');
        const pending = page.waitForResponse(r => r.request().method() === 'POST'
          && ['/api/job-cards', '/api/job-cards/'].includes(new URL(r.url()).pathname));
        await page.getByRole('button', { name: 'Görüşme / ziyareti planla', exact: true }).click();
        const response = await pending;
        assert.equal(response.request().postDataJSON().engagementKind, kind);
        assert.equal(response.status(), 409);
        const body = await response.json();
        assert.equal(body.code, 'CUSTOMER_VISIT_DUPLICATE');
        assert.deepEqual(body.details, { conflicts: [] });
        await page.getByText(body.error, { exact: true }).first().waitFor();
        await page.screenshot({ path: join(env.ENG_UI_OUTPUT, '836-restored-' + kind + '.png') });
        assert.deepEqual(await snapshot(), before);
      }
    }
    await ctx.close();
  }
  assert.deepEqual(await snapshot(), before);
  console.log('FP-15/AK-03 published #836 on V13 restore: both roles read active child and linked sale, two duplicate kinds 409, 17 tables unchanged');
} finally {
  await browser?.close();
  await web?.close();
  await db.end();
}
