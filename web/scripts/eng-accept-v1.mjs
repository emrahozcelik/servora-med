import { checkHistoryModes } from './eng-accept-history.mjs';
import { checkPairUi } from './eng-accept-pair-ui.mjs';
import { checkMoveSpeech } from './eng-accept-orca.mjs';
import { checkLinkedSale } from './eng-accept-sale.mjs';
import { checkMoveModes, modes } from './eng-accept-modes.mjs';
// ENG-ACCEPT: isolated PG17 only. Requires a fresh F4 seed, built web and
// server, and the standard server running on loopback against this same DB.
import assert from 'node:assert/strict';
import { PostgresCalendarReminderWorkerRepository } from '../../server/dist/modules/calendar/reminder-worker.js';
import { PostgresLatenessAlertWorkerRepository } from '../../server/dist/modules/job-cards/lateness-alert-worker.js';
import { ALWAYS_OPEN_NOTIFICATION_WINDOW } from '../../server/dist/modules/notifications/quiet-hours.js';
import { checkCustomerSwitch, checkScope, checkIntegrity } from './eng-accept-scope.mjs';
import { checkReports, checkPlanning } from './eng-accept-planning.mjs';
import { checkLedgerAccess } from './eng-accept-access.mjs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { isChrome, launchBrowser } from './eng-accept-browser.mjs';
import { preview } from 'vite';
import { loadConfig } from '../../server/dist/config.js';
import { toErrorResponse } from '../../server/dist/errors/index.js';
import { AuthService } from '../../server/dist/modules/auth/service.js';
import { PostgresAuthRepository } from '../../server/dist/modules/auth/repository.js';
import { requireAuthentication, requirePasswordChanged } from '../../server/dist/modules/auth/middleware.js';
import { PostgresJobCardRepository } from '../../server/dist/modules/job-cards/repository.js';
import { JobCardService } from '../../server/dist/modules/job-cards/service.js';
import { jobCardRoutes } from '../../server/dist/modules/job-cards/routes.js';
import { createFollowUpPlanReader, createVisitHistoryReader } from '../../server/dist/modules/job-cards/follow-up-plans.js';
import { visitOrigin } from '../../server/dist/modules/job-cards/visit-cycle.js';

// Playwright's CSS clip can miss the painted viewport after scrolling
// at native browser zoom. Capture the visible surface without a clip.
async function captureScreen(page, path, native) {
  if (!native) return page.screenshot({ path });
  const cdp = await page.context().newCDPSession(page);
  try {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await writeFile(path, Buffer.from(data, 'base64'));
  } finally { await cdp.detach(); }
}

const env = process.env;
const url = new URL(env.TEST_DATABASE_URL);
assert.equal(env.NODE_ENV, 'test');
assert.equal(env.DATABASE_URL, env.TEST_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.port, '55419');
assert.equal(url.username, 'eng_runtime');
assert.match(env.FAIL_RECEIPT_ID, /^[a-f0-9-]{36}$/);
assert.equal(url.pathname, '/servora_med_test_eng_accept856');
assert(!url.search);
const config = loadConfig();
assert.equal(config.capabilities.calendar, false);
const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const { Pool } = requireServer('pg');
const db = new Pool({ connectionString: url.href });
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const app = requireServer('fastify')();
const api = 'http://127.0.0.1:55411';
const baseURL = 'http://127.0.0.1:55412';
const seed = JSON.parse(await readFile(env.SEED_FILE, 'utf8'));
const { organizationId: org, customers: { customerA: customer, customerB: other, crossCustomer }, users } = seed;
const staff = users.staffA.id;
const path = id => '/api/job-cards/customers/' + id + '/';
const plans = path(customer) + 'follow-up-plans';
const history = path(customer) + 'visit-history';
const move = id => '/api/job-cards/' + id + '/bring-forward';
const baseDay = Date.now();
const day = n => new Date(baseDay + n * 86400000).toISOString().slice(0, 10) + 'T09:00:00.000Z';
const snapshot = async () => rows(`SELECT j.*,to_jsonb(j)::text AS exact_row,
  (SELECT count(*) FROM job_card_activity_logs WHERE job_card_id=j.id) events,
  (SELECT count(*) FROM job_card_schedule_revisions WHERE job_card_id=j.id) revisions
  FROM job_cards j ORDER BY id`);
async function fixture(title, date, actor = staff, client = customer, marked = false) {
  const [{ id }] = await rows(`INSERT INTO job_cards
    (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
    VALUES ($1,'SALES_MEETING',$2,$3,$4,$5,'FOLLOW_UP',$6,$6::timestamptz+interval '1 hour') RETURNING id`,
    [org, title, client, actor, users.manager.id, day(date)]);
  await db.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
    VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`, [org, id, users.manager.id,
    marked ? visitOrigin('ROUTINE_START', client, 'FOLLOW_UP') : {}, randomUUID()]);
  await db.query(`INSERT INTO job_card_schedule_revisions
    (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,organization_timezone,source,created_by,created_at)
    SELECT organization_id,id,1,scheduled_at,scheduled_ends_at,'Europe/Istanbul','CREATE',created_by,created_at
    FROM job_cards WHERE id=$1`, [id]);
  return id;
}
let web, browser, supportBrowser;
const suite = env.ENG_ACCEPT_SUITE ?? 'core';
assert(['core','history','pair','orca-move','orca-pair'].includes(suite), 'Unknown ENG V1 suite');
const orca = suite.startsWith('orca-');
const activeMoveRole = suite === 'orca-move' ? env.ENG_ORCA_ROLE : null;
if (suite === 'orca-move') assert(['STAFF','MANAGER'].includes(activeMoveRole));
async function runAcceptance() {
  const [profile] = await rows(`SELECT current_database() AS db, current_setting('server_version_num') AS version,
    current_user AS role, (SELECT rolsuper FROM pg_roles WHERE rolname=current_user) AS superuser,
    to_regclass('public.visit_cycles') AS ledger`);
  console.log(profile);
  assert.equal(profile.db, url.pathname.slice(1));
  assert.match(profile.version, /^17/);
  assert.equal(profile.superuser, false);
  assert.equal(profile.role, 'eng_runtime');
  await checkLedgerAccess(db, env.FAIL_RECEIPT_ID);
  assert.equal(profile.ledger, 'visit_cycles');
  const fingerprint = async () => {
    const tables = ['job_cards', 'job_card_meeting_details', 'job_card_activity_logs', 'processed_actions',
      'job_card_schedule_revisions', 'job_card_assignment_offers', 'visit_cycles', 'visit_cycle_members',
      'job_card_lifecycle_intents', 'job_card_notes', 'job_card_change_requests',
      'job_card_delivery_items', 'job_card_overdue_incidents', 'job_card_lateness_alert_deliveries', 'job_card_accountability_facts',
      'job_card_overdue_notification_deliveries', 'calendar_reminders', 'realtime_events', 'in_app_notifications', 'audit_events'];
    return rows('SELECT ' + tables.map(t =>
      '(SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text) FROM ' + t + ' r) AS ' + t).join(','));
  };
  const first = await fixture('İmplant takibi', 20, staff, customer, true);
  await db.query(`INSERT INTO calendar_reminders
    (organization_id,job_card_id,recipient_user_id,remind_at,next_attempt_at,dedupe_key)
    VALUES ($1,$2,$3,$4,$4,$5)`, [org, first, staff, day(20), randomUUID()]);
  const reminders = new PostgresCalendarReminderWorkerRepository(db);
  const oldTime = new Date(day(20));
  const [claim] = await reminders.claimDue(oldTime, randomUUID(), new Date(+oldTime + 60000), 10);
  assert.equal(claim.jobCardId, first);
  const second = await fixture('Ürün takibi', 22);
  const foreign = await fixture('Başka personelin takibi', 24, users.staffB.id);
  const expired = await fixture('Atama bekleyen takip', 26);
  await fixture('Dolu saat', 10, staff, other);
  const control = await fixture('Rapor kontrolü', 39, staff, other);
  await db.query(`INSERT INTO job_card_assignment_offers
    (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,opened_by,acceptance_due_at,state)
    VALUES ($1,$2,$3,now()-interval '2 days','CREATE',$4,now()-interval '1 day','OPEN')`,
    [org, expired, staff, users.manager.id]);

  // Direct V1 routine requests are confined to the planning fixture.
  const clinic = randomUUID();
  const manualSource = randomUUID();
  // Login, shell, CRM, card detail and all other requests use dist/index.js.
  const allow = '^/api/job-cards/(customers/[0-9a-f-]+/(visit-history|follow-up-plans)|[0-9a-f-]+/(bring-forward|cancel))([?]|$)';
  const matcher = new RegExp(allow);
  app.addHook('onRequest', async (req, reply) => {
    if (!matcher.test(req.url) && req.url !== path(clinic) + 'routine-start'
        && req.url !== '/api/job-cards/' + manualSource + '/follow-ups') return reply.code(404).send();
  });
  app.setErrorHandler((err, req, reply) => {
    const { statusCode, body } = toErrorResponse(err);
    if (statusCode >= 500) console.log('server error', err.code, err.message);
    return reply.code(statusCode).send(body);
  });
  await app.register(requireServer('@fastify/cookie'));
  const auth = requireAuthentication(new AuthService(new PostgresAuthRepository(db), config.sessionTtlSeconds));
  const password = requirePasswordChanged();
  let changeAfterAuth;
  const repo = new PostgresJobCardRepository(db, 'ledger');
  assert(!repo.draftWritesEnabled);
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service: new JobCardService(repo, undefined, undefined, undefined, undefined, undefined, {}, config.assignmentWindow),
    authenticate: async (req, reply) => {
      await auth(req, reply);
      await password(req, reply);
      if (changeAfterAuth && req.body?.clientActionId === changeAfterAuth.key) {
        assert.equal(req.currentUser.id, users.manager.id);
        assert.equal(req.currentUser.role, 'MANAGER');
        await changeAfterAuth.apply();
        changeAfterAuth = undefined;
      }
    },
    visitHistory: createVisitHistoryReader(db), followUpPlans: createFollowUpPlanReader(db), bringForwardEnabled: true, independentRoutineEnabled: true,
  });
  const target = await app.listen({ host: '127.0.0.1', port: 0 });
  web = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 55412, strictPort: true,
    proxy: { [allow]: { target, changeOrigin: true }, '/api': { target: api, changeOrigin: true } } } });
  browser = await launchBrowser({ orca });
  // Manager setup needs a legitimate STAFF accept. Authenticate the support
  // actor normally, but off the private screen reader's foreground display.
  if (activeMoveRole === 'MANAGER') supportBrowser = await launchBrowser();
  const sessions = {};
  for (const [user, role] of [['staffA', 'STAFF'], ['manager', 'MANAGER']]) {
    if (activeMoveRole === 'STAFF' && role === 'MANAGER') continue;
    const roleBrowser = activeMoveRole && role !== activeMoveRole ? supportBrowser : browser;
    const ctx = await roleBrowser.newContext({ baseURL, viewport: { width: 1440, height: 900 },
      locale: 'tr-TR', timezoneId: 'Europe/Istanbul', hasTouch: !orca, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(7500);
    const { request } = ctx;
    sessions[role] = { page, request };
    for (const route of [plans, history]) assert.equal((await request.get(route)).status(), 401);
    await page.goto('/');
    await page.locator('input[type=email]').fill(users[user].email);
    await page.locator('input[type=password]').fill(env.F4_SEED_PASSWORD);
    await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
    await page.locator('input[type=password]').waitFor({ state: 'detached' });
    const me = (await (await request.get('/api/auth/me')).json()).user;
    assert.equal(me.role, role);
    assert.equal(me.id, users[user].id);
    for (const route of [plans, history, path(customer) + 'routine-start']) {
      assert.equal((await request.get(api + route)).status(), 404);
    }
    assert.equal((await request.post(api + move(first), { data: {} })).status(), 404);
    assert.equal((await request.get('/api/job-cards/' + foreign)).status(), role === 'STAFF' ? 404 : 200);
    assert.equal((await request.get('/api/job-cards/' + seed.jobs.x1)).status(), 404);
    for (const route of [plans, history]) {
      const res = await request.get(route);
      assert.equal(res.status(), 200, await res.text());
      assert.equal(res.headers()['cache-control'], 'private, no-store');
      const { items, total } = await res.json();
      const find = id => items.find(item => item.id === id);
      console.log(role, route.split('/').pop(), total, items.map(i => i.source));
      assert.equal(!!find(foreign), role === 'MANAGER');
      assert.equal(find(first).source, 'ROUTINE_ROOT');
      assert.equal(find(second).source, 'UNKNOWN_LEGACY');
      if (route === plans) assert.equal(find(expired).nextStep, 'REVIEW_ASSIGNMENT');
      for (const inaccessible of [crossCustomer, randomUUID()]) {
        const empty = await request.get(route.replace(customer, inaccessible));
        assert.equal(empty.status(), 200);
        assert.equal(empty.headers()['cache-control'], 'private, no-store');
        assert.deepEqual(await empty.json(), { items: [], total: 0, limit: 25, offset: 0 });
      }
    }
    await page.goto('/customers/' + customer);
    await page.locator('#visit-history-title').waitFor();
    await page.locator('#open-follow-ups').waitFor();
    if (activeMoveRole && role !== activeMoveRole) await page.close();
  }
  const { page, request } = sessions.STAFF;
  const button = p => p.getByRole('button', { name: /^Bu takibi öne al · İmplant takibi/ });
  const shot = (p, name, native = false) => captureScreen(p, join(env.ENG_UI_OUTPUT, name + '.png'), native);
  const local = n => day(n).slice(0, 10) + 'T12:00';
  if (suite !== 'core') {
    if (suite === 'orca-pair') for (const session of Object.values(sessions)) await session.page.close();
    const fixtureContext = { sessions, rows, org, staff, fixture, day, local, path, move, baseURL, fingerprint, shot };
    if (suite === 'history') await checkHistoryModes(fixtureContext);
    else if (suite === 'orca-move') await checkMoveSpeech(fixtureContext);
    else await checkPairUi(fixtureContext, orca ? 'desktop' : env.ENG_ACCEPT_MODE, orca);
    return;
  }
  const body = (n, version = 1) => ({ clientActionId: randomUUID(), customerId: customer, type: 'SALES_MEETING',
    engagementKind: 'FOLLOW_UP', expectedVersion: version, expectedVisitCycle: null, scheduledAt: day(n) });
  const send = async (id, data, client = request) => {
    const r = await client.post(move(id), { data });
    return { status: r.status(), result: await r.json() };
  };
  // Pause at the authentication boundary of an actual same-cookie retry.
  const authority = body(23);
  const managerClient = sessions.MANAGER.request;
  const issued = await send(foreign, authority, managerClient);
  assert.equal(issued.status, 200, JSON.stringify(issued));
  const prior = await fingerprint();
  await db.query('UPDATE users SET must_change_password=true WHERE id=$1', [users.manager.id]);
  try {
    for (const r of [await managerClient.get(plans), await managerClient.get(history),
      await managerClient.post(move(foreign), { data: authority })]) {
      assert.equal(r.status(), 403);
      const denial = await r.json();
      assert.equal(denial.code, 'PASSWORD_CHANGE_REQUIRED');
      assert(!('items' in denial || 'total' in denial || 'jobCardId' in denial));
    }
    assert.deepEqual(await fingerprint(), prior);
    console.log('Forced password change: both reads and receipt denied. Missing and cross-org reads equally empty and private');
  } finally {
    await db.query('UPDATE users SET must_change_password=false WHERE id=$1', [users.manager.id]);
  }
  const denials = [];
  for (const change of ["role='STAFF'", 'is_active=false']) {
    changeAfterAuth = { key: authority.clientActionId, apply: () =>
      db.query('UPDATE users SET ' + change + ' WHERE id=$1', [users.manager.id]) };
    try {
      const result = await send(foreign, authority, managerClient);
      assert.equal(changeAfterAuth, undefined);
      console.log('Replay after', change, result.status, 'receipt', !!result.result.jobCardId);
      assert.equal(result.result.code, 'FORBIDDEN');
      for (const key of Object.keys(issued.result)) assert(!Object.hasOwn(result.result, key), key);
      denials.push([result.status, !!result.result.jobCardId]);
      assert.deepEqual(await fingerprint(), prior);
    } finally {
      await db.query("UPDATE users SET role='MANAGER', is_active=true WHERE id=$1", [users.manager.id]);
    }
  }
  assert.deepEqual(denials, [[403, false], [403, false]]);
  assert.deepEqual(await send(foreign, authority, managerClient), issued);
  assert.deepEqual(await fingerprint(), prior);
  const before = await snapshot();
  const unchanged = await fingerprint();
  const fault = await send(first, { ...body(15), clientActionId: env.FAIL_RECEIPT_ID });
  assert.equal(fault.status, 500, JSON.stringify(fault));
  assert.deepEqual(await fingerprint(), unchanged);
  console.log('FP-15 aborted receipt write, all 20 table fingerprints unchanged');
  const reject = async (id, data, status, code) => {
    const response = await send(id, data);
    console.log('guard', response.status, response.result.code);
    assert.equal(response.status, status, JSON.stringify(response));
    if (code) assert.equal(response.result.code, code);
    assert.deepEqual(await snapshot(), before);
  };
  await reject(foreign, body(15), 404);
  await reject(expired, body(15), 409, 'VERSION_CONFLICT');
  await reject(first, { ...body(15), customerId: other }, 409);
  await reject(first, { ...body(15), engagementKind: 'TRAINING' }, 400, 'INCOMPATIBLE_FOLLOW_UP_TYPE');
  await reject(first, body(21), 409, 'INVALID_FOLLOW_UP_TIME');
  await reject(first, body(10), 409, 'CALENDAR_CONFLICT');
  assert.equal((await (await request.get(path(randomUUID()) + 'follow-up-plans')).json()).total, 0);
  console.log('FP-02/05/13 guards, Calendar off, no side effects');

  for (const [role, { page: p }] of Object.entries(sessions)) {
    await button(p).waitFor();
    const panel = p.locator('.meeting-follow-ups');
    assert.equal(await panel.locator('button[aria-label^="Bu takibi öne al"]').count(), role === 'STAFF' ? 2 : 3);
    assert.equal(await panel.locator('a[href="/jobs/' + foreign + '"]').count(), role === 'STAFF' ? 0 : 1);
    assert.equal(await panel.getByText('Atama durumunu inceleyin.').count(), 1);
    for (const [mode, width, height] of modes) {
      await p.setViewportSize({ width, height });
      const cdp = isChrome && mode === 'reflow' ? await p.context().newCDPSession(p) : null;
      if (cdp) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 4, mobile: false });
        assert.deepEqual(await p.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]), [320, 225, 4]);
      }
      await p.emulateMedia({ reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference' });
      const style = mode === 'text' ? await p.addStyleTag({ content: 'html{font-size:200%!important}' }) : null;
      await p.evaluate(() => document.fonts.ready);
      await panel.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const box = await button(p).boundingBox();
      console.log(role, mode, width, height, 'overflow', overflow, 'target', box.width, box.height);
      await shot(p, role + '-' + mode);
      assert.equal(overflow, 0);
      assert(box.width >= 44 && box.height >= 44);
      if (cdp) {
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await cdp.detach();
      }
      if (style) await style.evaluate(el => el.remove());
      if (mode === 'phone' || mode === 'desktop') {
        if (mode === 'phone') await button(p).tap();
        else { await button(p).focus(); await p.keyboard.press('Enter'); }
        await p.locator('#move-heading:focus').waitFor();
        await p.locator('form[aria-labelledby="move-heading"]').getByText('Vazgeç').click();
        await button(p).waitFor();
      }
    }
    assert.deepEqual(await snapshot(), before);
  }
  console.log('FP-06 cancel: unchanged, two roles, touch and keyboard');

  await page.route('**/follow-up-plans?*', route => route.abort('failed'), { times: 1 });
  await page.reload();
  const failed = page.getByRole('alert').filter({ hasText: 'Açık takipler doğrulanamadı.' });
  await failed.waitFor();
  assert.equal(await button(page).count(), 0);
  await failed.getByRole('button', { name: 'Tekrar dene' }).click();
  await button(page).waitFor();
  console.log('FP-13 network failure, no stale action, real read recovered');
  await button(page).click();
  const input = page.locator('input#earlier-follow-up');
  const submit = page.locator('form[aria-labelledby="move-heading"] button[type=submit]');
  await input.fill(local(10));
  const conflict = page.waitForResponse(r => r.url().endsWith(move(first)));
  await submit.click();
  assert.equal((await conflict).status(), 409);
  await page.locator('#move-error:focus').waitFor();
  assert.equal(await input.inputValue(), local(10));
  await shot(page, 'conflict');
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await fingerprint(), unchanged);
  await input.fill(local(15));
  // Drop the response only after the real command has committed.
  let original, receipt;
  await page.route('**' + move(first), async route => {
    original = route.request().postDataJSON();
    const response = await route.fetch();
    receipt = await response.json();
    if (response.status() !== 200) console.log('move failed', response.status(), receipt);
    await route.abort('failed');
  }, { times: 1 });
  await submit.click();
  await page.getByText('Aynı işlemi tekrar dene').waitFor();
  assert.equal(receipt.jobCardId, first);
  assert.equal(receipt.previousScheduledAt, day(20));
  assert.equal(receipt.scheduledAt, day(15));
  const after = await snapshot();
  const except = (list, id) => list.filter(v => v.id !== id);
  assert.deepEqual(except(after, first), except(before, first));
  assert.equal(after.length, before.length);
  const changed = after.find(v => v.id === first);
  assert.equal(changed.version, 2);
  assert.equal(changed.scheduled_at.toISOString(), day(15));
  assert.equal(changed.status, 'NEW');
  assert.deepEqual(await rows('SELECT state FROM calendar_reminders WHERE job_card_id=$1', [first]), [{ state: 'CANCELLED' }]);
  const postMove = await fingerprint();
  const retry = page.waitForResponse(r => r.url().endsWith(move(first)));
  await submit.click();
  const replay = await retry;
  assert.deepEqual(replay.request().postDataJSON(), original);
  assert.deepEqual(await replay.json(), receipt);
  await page.getByText('Takip öne alındı', { exact: true }).waitFor();
  await shot(page, 'receipt');
  assert.deepEqual(await snapshot(), after);
  assert.deepEqual(await fingerprint(), postMove);
  await page.reload();
  await button(page).waitFor();
  const read = async id => (await (await request.get(plans)).json()).items.find(item => item.id === id);
  assert.equal((await read(first)).scheduledAt, day(15));
  assert.equal((await read(first)).source, 'ROUTINE_ROOT');
  console.log('FP-01a/01c/03 AK-03 day 20 -> 15, delta cards 0, version 1 -> 2, original receipt and exact retry');

  // Simulate the old tick after the reschedule. A job can legitimately
  // become late for its new time, but the old time must have no effect.
  const oldTick = new Date(+oldTime + 1000);
  assert.equal(await reminders.project(claim, oldTick, false), null);
  const staleAlert = await new PostgresLatenessAlertWorkerRepository(repo).processPendingAcceptanceAlert({
    candidate: { organizationId: org, jobCardId: first, plannedStartAt: oldTime },
    scanTime: oldTick, notificationWindow: ALWAYS_OPEN_NOTIFICATION_WINDOW, webPushEnabled: false,
  });
  assert.deepEqual(staleAlert, { outcome: { kind: 'skipped' }, realtimeEvents: [] });
  assert.deepEqual(await fingerprint(), postMove);
  const [slot] = await rows(`SELECT count(*) FILTER (WHERE scheduled_at=$2)::int AS old,
    count(*) FILTER (WHERE scheduled_at=$3 AND scheduled_ends_at=$3::timestamptz+interval '1 hour')::int AS current
    FROM job_cards WHERE assigned_to=$1 AND status IN ('NEW','ACCEPTED','IN_PROGRESS')`, [staff, day(20), day(15)]);
  assert.deepEqual(slot, { old: 0, current: 1 });
  console.log('FP-01a old slot empty, one new slot, stale reminder and lateness tick produced no effects');
  await checkReports({ db, repo, sessions, org, staff, day, control });

  const attempts = [body(14), body(13)];
  // Hold the target row until both independent transactions are waiting
  // directly or indirectly on this lock. A serial run cannot satisfy this.
  const blocker = await db.connect();
  let racing;
  let waiting = 0;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM job_cards WHERE id=$1 FOR UPDATE', [second]);
    racing = Promise.all(attempts.map(data => send(second, data)));
    const until = Date.now() + 5000;
    do {
      const { rows: [locks] } = await blocker.query(`WITH RECURSIVE queue(pid) AS (
        SELECT pg_backend_pid() UNION
        SELECT a.pid FROM pg_stat_activity a JOIN queue q ON q.pid=ANY(pg_blocking_pids(a.pid))
        WHERE a.datname=current_database() AND a.usename=current_user
      ) SELECT count(*)::int-1 AS waiting FROM queue`);
      waiting = locks.waiting;
      if (waiting >= 2) break;
      await blocker.query('SELECT pg_stat_clear_snapshot(), pg_sleep(0.025)');
    } while (Date.now() < until);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  const race = await racing;
  assert.equal(waiting, 2, 'two blocked database transactions');
  console.log('FP-11', race.map(r => [r.status, r.result.code]));
  assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
  const win = race.findIndex(r => r.status === 200);
  assert.equal(race[1 - win].result.code, 'VERSION_CONFLICT');
  const effects = await snapshot();
  assert.deepEqual(except(effects, second), except(after, second));
  assert.equal(effects.length, after.length);
  const moved = await read(second);
  assert.equal(moved.version, 2);
  assert.equal(moved.scheduledAt, attempts[win].scheduledAt);
  assert.equal(moved.source, 'UNKNOWN_LEGACY');
  const postRace = await fingerprint();
  for (const i of [win, 1 - win]) assert.deepEqual(await send(second, attempts[i]), race[i]);
  assert.deepEqual(await snapshot(), effects);
  assert.deepEqual(await rows('SELECT client_action_id FROM processed_actions WHERE client_action_id IN ($1,$2)',
    attempts.map(a => a.clientActionId)), [{ client_action_id: attempts[win].clientActionId }]);
  console.log('FP-11 confirmed two overlapping transactions, 1 persisted winner, loser re-evaluated');

  assert.deepEqual(await fingerprint(), postRace);
  // A V1 cancellation on a marked root can found a chain without any typed draft.
  const cancel = '/api/job-cards/' + first + '/cancel';
  const cancelData = { clientActionId: randomUUID(), expectedVersion: 2, cancelReason: 'Klinik talebi',
    followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: day(18) } };
  const manager = sessions.MANAGER.request;
  const replacement = await manager.post(cancel, { data: cancelData });
  const replace = await replacement.json();
  assert.equal(replacement.status(), 200, JSON.stringify(replace));
  const child = replace.followUpJobCardId;
  assert(child && child !== first);
  const active = await read(child);
  assert.equal(active.source, 'ACTIVE_MEMBER');
  assert.equal(active.visitCycle.version, 1);
  assert.equal(await read(first), undefined);
  const continuity = await fingerprint();
  assert.deepEqual(await (await manager.post(cancel, { data: cancelData })).json(), replace);
  assert.equal((await send(first, body(12, 2))).status, 409);
  assert.equal((await send(child, body(12))).status, 409);
  assert.deepEqual(await fingerprint(), continuity);
  const earlier = { ...body(12), expectedVisitCycle: active.visitCycle };
  const rescheduled = await send(child, earlier);
  assert.equal(rescheduled.status, 200, JSON.stringify(rescheduled));
  assert.deepEqual(rescheduled.result.visitCycle, active.visitCycle);
  const current = await read(child);
  assert.equal(current.scheduledAt, day(12));
  assert.equal(current.version, 2);
  const ledger = await rows('SELECT position,valid,current_id FROM visit_cycle_evidence WHERE root_id=$1 ORDER BY position', [first]);
  assert.deepEqual(ledger, [0, 1].map(position => ({ position, valid: true, current_id: child })));
  for (const [role, { page: p, request: client }] of Object.entries(sessions)) {
    const visits = await (await client.get(history)).json();
    assert.equal(visits.items.find(i => i.id === child).source, 'ACTIVE_MEMBER');
    assert.equal(visits.items.find(i => i.id === first).source, 'HISTORICAL_MEMBER');
    await p.reload();
    await p.locator('.meeting-follow-ups a[href="/jobs/' + child + '"]').waitFor();
    await p.locator('#visit-history-title').scrollIntoViewIfNeeded();
    await shot(p, role + '-active');
  }
  console.log('V1 cancel/replacement replay, ACTIVE_MEMBER, stale target refused, day 18 -> 12, 2 valid members');

  // The manager wins while staff already has a different time in the form.
  const managerPage = sessions.MANAGER.page;
  const product = p => p.getByRole('button', { name: /^Bu takibi öne al · Ürün takibi/ });
  await product(page).click();
  await input.fill(local(8));
  await product(managerPage).click();
  await managerPage.locator('input#earlier-follow-up').fill(local(9));
  const won = managerPage.waitForResponse(r => r.url().endsWith(move(second)));
  await managerPage.locator('form[aria-labelledby="move-heading"] button[type=submit]').click();
  assert.equal((await won).status(), 200);
  await managerPage.getByText('Takip öne alındı', { exact: true }).waitFor();
  const committed = await fingerprint();
  const stale = page.waitForResponse(r => r.url().endsWith(move(second)));
  await submit.click();
  assert.equal((await stale).status(), 409);
  await page.locator('#move-error:focus').waitFor();
  await shot(page, 'stale');
  await page.getByText('Takipleri yenile', { exact: true }).click();
  await product(page).click();
  assert.equal(await input.inputValue(), local(8));
  assert.equal((await read(second)).scheduledAt, day(9));
  assert.deepEqual(await fingerprint(), committed);
  console.log('FP-12 manager changed the plan, stale staff request 409, same-card draft retained after explicit reselect');

  // The original success remains durable even after the manager's update.
  assert.deepEqual(await send(second, attempts[win]), race[win]);
  assert.deepEqual(await send(second, attempts[1 - win]), race[1 - win]);
  assert.deepEqual(await fingerprint(), committed);
  console.log('FP-11 after later update: original winner receipt, losing key still conflicts');

  const planner = await page.context().newPage();
  planner.setDefaultTimeout(9000);
  await planner.goto('/jobs/new-meeting?customerId=' + customer);
  await planner.getByRole('button', { name: 'Ayrı iş oluştur' }).click();
  await planner.locator('#meeting-engagement-kind').selectOption('TRAINING');
  await planner.locator('#meeting-title').fill('Ürün eğitimi');
  await planner.locator('#meeting-scheduled-at').fill(local(16));
  await shot(planner, 'separate-training');
  const priorJobs = await snapshot();
  const priorPlans = await (await request.get(plans)).json();
  const pendingCreate = planner.waitForResponse(r => r.request().method() === 'POST'
    && ['/api/job-cards', '/api/job-cards/'].includes(new URL(r.url()).pathname));
  await planner.getByRole('button', { name: 'Görüşme / ziyareti planla', exact: true }).click();
  const created = await pendingCreate;
  assert.equal(created.status(), 201, await created.text());
  const separate = created.request().postDataJSON();
  assert.equal(separate.customerId, customer);
  assert.equal(separate.engagementKind, 'TRAINING');
  const create = () => request.post(created.url(), { data: separate });
  const training = (await created.json()).id;
  assert(training);
  const now = await snapshot();
  assert.equal(now.length, priorJobs.length + 1);
  assert.deepEqual(except(now, training), priorJobs);
  assert.deepEqual(await (await request.get(plans)).json(), priorPlans);
  const saved = await fingerprint();
  const again = await create();
  assert.equal((await again.json()).id, training);
  assert.deepEqual(await fingerprint(), saved);
  await planner.close();
  console.log('FP-04 AK-03 separate V1 training, one new job, old plans and active membership intact after replay');

  const [{ id: productId }] = await rows("SELECT id FROM products WHERE organization_id=$1 AND sku='F4-001'", [org]);
  const delivery = { type: 'PRODUCT_DELIVERY', deliveryPurpose: 'SALE', title: 'Bağımsız teslim',
    items: [{ productId, quantity: 2 }], scheduledAt: day(17) };
  const demo = { type: 'SALES_MEETING', engagementKind: 'PRODUCT_DEMO', title: 'Yeni ürün tanıtımı', scheduledAt: day(19) };
  for (const [url, job] of [['/api/job-cards/product-deliveries', delivery], ['/api/job-cards/', demo]]) {
    const prior = await snapshot();
    const data = { ...job, clientActionId: randomUUID(), assignedTo: staff, customerId: customer };
    const createOne = async () => {
      const r = await request.post(url, { data });
      assert.equal(r.status(), 201, await r.text());
      const receipt = await r.json();
      return job === delivery ? receipt.jobCardId : receipt.id;
    };
    const id = await createOne();
    assert(id);
    const committed = await fingerprint();
    assert.equal(await createOne(), id);
    assert.deepEqual(await fingerprint(), committed);
    const current = await snapshot();
    assert.equal(current.length, prior.length + 1);
    assert.deepEqual(except(current, id), prior);
    assert.deepEqual(await (await request.get(plans)).json(), priorPlans);
    if (job === delivery) {
      const lines = await rows('SELECT product_id,quantity::text FROM job_card_delivery_items WHERE job_card_id=$1', [id]);
      assert.deepEqual(lines, [{ product_id: productId, quantity: '2.000' }]);
    }
    console.log('FP-04 separate', job.engagementKind ?? job.type, 'one new job across replay, all plans unchanged');
  }

  const switching = await page.context().newPage();
  switching.setDefaultTimeout(9000);
  await checkCustomerSwitch(switching, customer, other, local, fingerprint, shot);
  await switching.close();
  await checkScope({ sessions, db, org, staff, users, fixture, customer, history, send, body, read, fingerprint, shot });
  await checkIntegrity({ sessions, db, org, users, staff, fixture, path, body, send, fingerprint, shot });
  await checkLinkedSale({ sessions, org, staff, rows, day, path, move, fingerprint, shot });
  await checkPlanning({ db, sessions, clinic, target, org, staff, users, day, local, fixture, other, path, move, send, body, fingerprint, snapshot, shot });
  await checkMoveModes({ target, manualSource, db, sessions, org, staff, day, local, fixture, other, path, move, fingerprint, snapshot, shot });
}
try {
  await runAcceptance();
} finally {
  await supportBrowser?.close();
  await browser?.close();
  await web?.close();
  await app.close();
  await db.end();
}
