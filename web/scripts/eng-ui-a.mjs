// Isolated ENG-UI-A acceptance. Only the disposable cluster below is used.
// Run after building server and web. No deployed flags, external database or real account.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { PostgresMigrationStore } from '../../server/dist/db/index.js';
import { runMigrations } from '../../server/dist/db/migrate-runner.js';
import { toErrorResponse } from '../../server/dist/errors/index.js';
import { PostgresJobCardRepository } from '../../server/dist/modules/job-cards/repository.js';
import { JobCardService } from '../../server/dist/modules/job-cards/service.js';
import { jobCardRoutes } from '../../server/dist/modules/job-cards/routes.js';
import { createFollowUpPlanReader } from '../../server/dist/modules/job-cards/follow-up-plans.js';
import { visitOrigin } from '../../server/dist/modules/job-cards/visit-cycle.js';

const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const Fastify = requireServer('fastify');
const { Pool } = requireServer('pg');
const root = fileURLToPath(new URL('../', import.meta.url));
const bin = process.env.JCID_POSTGRES_BIN;
assert(bin && / 17\./.test(execFileSync(join(bin, 'postgres'), ['--version'], { encoding: 'utf8' })));
const output = resolve(process.env.ENG_UI_OUTPUT ?? '.ui-evidence/eng-ui-a');
await mkdir(output, { recursive: true });
const dir = await mkdtemp(join(tmpdir(), 'eng-ui-a-'));
const pg = (...args) => execFileSync(join(bin, 'pg_ctl'), ['-D', join(dir, 'data'), ...args]);
const matrix = [
  ['phone-390', 390, 844], ['phone-320', 320, 800], ['tablet', 768, 1024],
  ['desktop', 1440, 900], ['text-200', 1280, 900], ['reflow-400', 320, 225],
  ['reduced-motion', 390, 844],
];
// Run 'legacy' with the pre-receipt server build and the current web bundle.
const legacyWriter = process.env.ENG_UI_RECEIPT === 'legacy';
const missingReceipt = legacyWriter || process.env.ENG_UI_RECEIPT === 'missing';
const checkReceipt = missingReceipt || process.env.ENG_UI_RECEIPT === '1';
if (checkReceipt) matrix.splice(0, matrix.length, ['text-200', 1280, 900]);
const measurements = [];
const ack = process.env.ENG_UI_ACK === '1';
if (ack) matrix.splice(0, matrix.length, ['desktop', 1440, 900]);
const routine = process.env.ENG_UI_ROUTINE === '1';
// ENG_UI_STAFF_PAIR=1 runs two independent browser contexts on one prospect.
const staffPair = process.env.ENG_UI_STAFF_PAIR === '1';
const pair = [];
if (staffPair) matrix.splice(0, matrix.length, ['staff-a', 390, 844], ['staff-b', 1280, 900]);
const customerPlans = staffPair || process.env.ENG_UI_CUSTOMER_PLANS === '1';
const planning = customerPlans || process.env.ENG_UI_PLANS === '1';
const decision = process.env.ENG_UI_MANAGER === '1';
const revision = process.env.ENG_UI_REVISION === '1';
if (decision) matrix.unshift(['one-off', 390, 844], ['manual', 1280, 900], ['revision', 390, 844]);
let db, app, browser, web, started;
try {
  execFileSync(join(bin, 'initdb'), ['-D', join(dir, 'data'), '--no-locale', '-E', 'UTF8',
    '-U', 'eng_ui', '--auth-local=trust', '--auth-host=reject']);
  pg('-l', join(dir, 'postgres.log'), '-o', `-h '' -k ${dir}`, '-w', 'start');
  started = true;
  db = new Pool({ host: dir, port: 5432, user: 'eng_ui', database: 'postgres' });
  await runMigrations({ migrationsDirectory: resolve(root, '../server/dist/db/migrations'),
    store: new PostgresMigrationStore(db), logger: { info() {}, error: console.error } });
  await db.query(await readFile(resolve(root, '../server/pending/eng-b1.sql'), 'utf8'));
  const id = async (sql, params) => (await db.query(sql + ' RETURNING id', params)).rows[0].id;
  const organizationId = await id("INSERT INTO organizations(name,timezone) VALUES ('ENG UI','Europe/Istanbul')");
  const staff = await id(`INSERT INTO users(organization_id,name,email,password_hash,role)
    VALUES ($1,'Ayşe Örnek','staff@eng.invalid','synthetic','STAFF')`, [organizationId]);
  const manager = await id(`INSERT INTO users(organization_id,name,email,password_hash,role)
    VALUES ($1,'Yönetici Örnek','manager@eng.invalid','synthetic','MANAGER')`, [organizationId]);
  const admin = (routine || planning) && await id(`INSERT INTO users(organization_id,name,email,password_hash,role)
    VALUES ($1,'Sistem Yöneticisi','admin@eng.invalid','synthetic','ADMIN')`, [organizationId]);
  const prospect = staffPair || customerPlans && process.env.ENG_UI_PROSPECT === '1';
  const customerStatus = prospect ? 'prospect' : 'active';
  const defaultCustomerId = await id(`INSERT INTO customers(organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,'Anadolu Dental','clinic',$2,$3)`, [organizationId, customerStatus, prospect ? staff : null]);
  const user = { id: staff, organizationId, name: 'Ayşe Örnek', email: 'staff@eng.invalid', isActive: true,
    role: 'STAFF', version: 1, mustChangePassword: false,
    capabilities: { calendar: false, messaging: false, overviewDashboard: false } };
  const asUser = actor => otherStaff && actor === otherStaff
    ? { ...user, id: otherStaff, name: 'Diğer Personel', email: 'other@eng.invalid' } : actor === manager ? { ...user, id: manager, role: 'MANAGER', name: 'Yönetici Örnek' }
    : admin && actor === admin ? { ...user, id: admin, role: 'ADMIN', name: 'Sistem Yöneticisi' } : user;
  const otherStaff = prospect && await id(`INSERT INTO users(organization_id,name,email,password_hash,role)
    VALUES ($1,'Diğer Personel','other@eng.invalid','synthetic','STAFF')`, [organizationId]);
  app = Fastify();
  app.setErrorHandler((error, _req, reply) => {
    const { statusCode, body } = toErrorResponse(error);
    if (statusCode >= 500) console.error(error);
    return reply.code(statusCode).send(body);
  });
  // Hold only the original create between request-time capture and ledger claim.
  const race = ack && process.env.ENG_UI_ACK_RACE;
  const startedClaim = Promise.withResolvers();
  const resumeClaim = Promise.withResolvers();
  let paused = false;
  const repo = new class extends PostgresJobCardRepository {
    async executeCriticalAction(claim, work) {
      if (race && !paused && claim.operationKey === 'JOB_CREATE') {
        paused = true;
        startedClaim.resolve();
        await resumeClaim.promise;
      }
      return super.executeCriticalAction(claim, work);
    }
    draftWritesEnabled = true;
  }(db, 'ledger', undefined, 'snapshot-v1');
  await app.register(jobCardRoutes, { prefix: '/api/job-cards', service: ack
    ? new JobCardService(repo, () => new Date(Date.now() - (race && !paused ? 15 * 60000 : 0)),
      undefined, undefined, undefined, undefined, {}, { enabled: true })
    : new JobCardService(repo),
    independentRoutineEnabled: routine || customerPlans, routineStartV2Enabled: routine || customerPlans,
    ...((decision || planning) && { followUpPlans: createFollowUpPlanReader(db), bringForwardEnabled: true }),
    draftFollowUpTimeEnabled: true, draftTimePreferenceEnabled: true,
    authenticate: async req => {
      const viewer = req.headers['x-test-actor'];
      req.currentUser = asUser(viewer);
    } });
  web = await preview({ root, configFile: false, logLevel: 'error',
    build: { outDir: process.env.ENG_UI_BASELINE ?? 'dist' }, preview: { host: '127.0.0.1', port: 0 } });
  browser = await chromium.launch({ headless: true, executablePath: process.env.JCID_BROWSER_EXECUTABLE });
  for (const [mode, width, height] of matrix) {
    const customerId = routine ? await id(`INSERT INTO customers(organization_id,name,customer_type,status)
      VALUES ($1,'Anadolu Dental','clinic','active')`, [organizationId]) : defaultCustomerId;
    const assignee = mode === 'staff-b' ? otherStaff : staff;
    const actor = ack ? manager : staffPair ? assignee : (routine || planning) && mode === 'tablet' ? admin
      : routine || (customerPlans && !['phone-390', 'reflow-400'].includes(mode)) ? manager
      : decision || (planning && ['desktop', 'text-200'].includes(mode)) ? manager : staff;
    const oneOff = routine || mode === 'one-off';
    const engagement = oneOff ? 'TRAINING' : 'CUSTOMER_VISIT';
    const card = await id(`INSERT INTO job_cards(organization_id,type,title,customer_id,assigned_to,created_by,
      engagement_kind,status,started_at,accepted_at,accepted_by,version) VALUES ($1,'SALES_MEETING',
      'Klinik görüşmesi',$2,$3,$3,$4,'IN_PROGRESS',now()-interval '2 hours',now()-interval '3 hours',$3,3)`,
    [organizationId, customerId, assignee, engagement]);
    await db.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
      VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`, [organizationId, card, assignee,
      visitOrigin(oneOff ? 'NON_ROUTINE' : 'ROUTINE_START', customerId, engagement), randomUUID()]);
    await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)', [organizationId, card]);
    if (mode === 'manual' || routine) {
      await db.query(`INSERT INTO job_cards(organization_id,type,title,customer_id,assigned_to,created_by,
        engagement_kind,status,scheduled_at,scheduled_ends_at) VALUES ($1,'SALES_MEETING',
        'Dolu saat',$2,$3,$3,'CUSTOMER_VISIT','NEW','2099-03-09T07:00:00Z','2099-03-09T08:00:00Z')`,
      [organizationId, customerId, staff]);
    }
    if (mode === 'text-200' && !planning && !revision && !decision && !process.env.ENG_UI_BASELINE) {
      await db.query(`UPDATE job_card_meeting_details SET meeting_at=now()-interval '1 hour',
        next_follow_up_at=now()-interval '30 minutes' WHERE job_card_id=$1`, [card]);
    }
    await db.query(`INSERT INTO job_card_schedule_revisions
      (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,organization_timezone,source,created_by,created_at)
      SELECT organization_id,id,1,scheduled_at,scheduled_ends_at,'Europe/Istanbul','CREATE',created_by,created_at
      FROM job_cards WHERE id=$1`, [card]);
    const page = await browser.newPage({ viewport: { width, height }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
      hasTouch: width <= 768, reducedMotion: mode === 'reduced-motion' ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
    page.setDefaultTimeout(15000);
    const path = '/api/job-cards/' + card;
    const writes = [], errors = [];
    const send = (url, method = 'GET', payload) => app.inject({ url, method, payload, headers: { 'x-test-actor': assignee } });
    const patchUrl = path + '/meeting-details?meetingContractVersion=2&meetingWriteCapability=true&includeMetContactCapability=true';
    await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/**', async route => {
      const req = route.request();
      const { pathname, search } = new URL(req.url());
      const method = req.method();
      const reply = json => route.fulfill({ json });
      if (pathname === '/api/auth/me') return reply({ user: asUser(actor) });
      const decisionRoute = decision && [path + '/approve', path + '/request-revision', path + '/follow-ups'].includes(pathname);
      if (pathname.startsWith(path + '/meeting-details/follow-up-time/receipts/')
        || pathname === path + '/meeting-details/follow-up-time' || decisionRoute || pathname === path || pathname === path + '/meeting-details' || pathname === path + '/submit-for-approval'
        || pathname === path + '/meeting-submissions' || pathname.startsWith(path + '/meeting-submissions/')) {
        const body = req.postDataJSON() ?? undefined;
        if (missingReceipt && method === 'POST' && pathname.endsWith('/follow-up-time') && writes.length === 1) {
          // The first request never reached the server. The next exact replay will be denied.
          writes.push({ url: pathname + search, body, status: 0 });
          repo.draftWritesEnabled = false;
          return route.abort('connectionfailed');
        }
        const response = decision ? await app.inject({ method, url: pathname + search, payload: body,
          headers: { 'x-test-actor': manager } }) : await send(pathname + search, method, body);
        if (method !== 'GET') {
          writes.push({ url: pathname + search, body, status: response.statusCode,
            ...(decision && { result: response.json() }) });
          if (mode === 'text-200' && method === 'POST' && pathname.endsWith('/follow-up-time')
            && writes.length === 2 && response.statusCode === 200) {
            // Lose only the response. The preference and receipt are already durable.
            repo.draftWritesEnabled = false;
            return route.abort('connectionfailed');
          }
          const loseSave = !revision && mode === 'phone-390' && writes.length === 1;
          const loseSubmit = method === 'POST' && (revision
            ? mode === 'phone-390' && writes.length === 2
            : mode === 'reduced-motion' && writes.length === 3);
          if ((loseSave || loseSubmit) && response.statusCode === 200) return route.abort('connectionfailed');
        }
        if (response.statusCode !== 200) console.error(method, pathname, response.body.slice(0,250));
        const capability = response.headers['x-job-time-receipt'];
        return route.fulfill({ status: response.statusCode, json: response.json(),
          headers: capability ? { 'x-job-time-receipt': String(capability) } : {} });
      }
      if (pathname === '/api/notifications/read-by-entity') return reply({ markedCount: 0 });
      if (pathname === '/api/notifications/unread-count') return reply({ unreadCount: 0 });
      if (pathname === '/api/web-push/status') return reply({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (pathname.endsWith('/enrichment')) return reply({ canEnrich: false, canCreateContact: false });
      if (pathname === '/api/customers/' + customerId) return reply({ id: customerId, organizationId, name: 'Anadolu Dental',
        customerType: 'clinic', taxNumber: null, phone: '+905551112233', email: null, city: 'İstanbul', district: 'Kadıköy', address: null,
        assignedStaffUserId: staff, assignedStaffName: user.name, version: 1, status: customerStatus, primaryContact: null,
        contacts: [], hasOperationHistory: true, openJobCount: routine ? (await db.query('SELECT count(*)::int n FROM job_cards WHERE customer_id=$1', [customerId])).rows[0].n : 1, completedJobCount: 0 });
      if (pathname.endsWith('/sales')) return reply({ items: [], total: 0, limit: 20, offset: 0 });
      if (pathname.endsWith('/submission-lateness')) return reply({ open: null });
      if (pathname.endsWith('/sale-create-context')) return reply({ sourceVisitId: card, sourceVersion: 3,
        eligible: false, blockedReason: 'SOURCE_NOT_ELIGIBLE', customer: { id: customerId, name: 'Anadolu Dental' },
        assignee: { id: staff, name: user.name }, plannedContact: null, metContact: null, activeSale: null });
      if (method !== 'GET' || pathname.includes('suggestion')) errors.push(method + pathname);
      return reply({ items: [], total: 0, limit: 20, offset: 0, nextCursor: null });
    });
    const capture = async name => {
      await page.evaluate(() => document.fonts.ready);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.equal(overflow, 0);
      if (name === 'plan') await page.locator('.meeting-details .meeting-result-preview').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      if (name === 'submitted') await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: join(output, mode + '-' + name + '.png'), animations: 'disabled' });
    };
    try {
      const url = 'http://127.0.0.1:' + web.httpServer.address().port + '/jobs/' + card;
      if (ack) {
        const { checkAck } = await import('./eng-ui-ack.mjs');
        const result = await checkAck({ page, url, app, db, user, manager, capture, customerId, race, startedClaim, resumeClaim });
        measurements.push({ mode, ...result });
        console.log(measurements.at(-1));
        continue;
      }
      if (routine) {
        const { checkRoutine } = await import('./eng-ui-routine.mjs');
        const result = await checkRoutine({ page, url, mode, app, db, user, actor: asUser(actor), capture, customerId, index: measurements.length });
        assert.deepEqual(errors, []);
        measurements.push({ mode, width, height, ...result });
        console.log(measurements.at(-1));
        continue;
      }
      if (planning) {
        const { checkPlans } = await import('./eng-ui-plans.mjs');
        const result = await checkPlans({ page, url, mode, app, db, staff: assignee, manager, customerPlans,
          user: asUser(assignee), actor: asUser(actor), send, path, patchUrl, capture, writes, customerId,
          index: measurements.length, staffPair });
        if (staffPair) {
          pair.push({ mode, width, height, page, errors, ...result });
          continue;
        }
        if (prospect) {
          const scoped = await app.inject({ method: 'GET', url: '/api/job-cards/customers/' + customerId + '/follow-up-plans',
            headers: { 'x-test-actor': otherStaff } });
          assert.equal(scoped.statusCode, 200);
          assert.equal(scoped.json().total, 0);
          assert.deepEqual(scoped.json().items, []);
          Object.assign(result, { customerStatus, otherStaffTotal: 0 });
        }
        assert.deepEqual(errors, []);
        measurements.push({ mode, width, height, ...result });
        console.log(measurements.at(-1));
        continue;
      }
      if (decision) {
        const { checkDecision } = await import('./eng-ui-manager.mjs');
        const result = await checkDecision({ page, url, mode, app, manager, send, path, patchUrl, capture, writes });
        assert.deepEqual(errors, []);
        measurements.push({ mode, width, height, ...result });
        console.log(measurements.at(-1));
        continue;
      }
      if (revision) {
        const { checkRevision } = await import('./eng-ui-revision.mjs');
        const result = await checkRevision({ page, url, mode, app, manager, send, path, patchUrl, capture, writes });
        assert.deepEqual(errors, []);
        measurements.push({ mode, width, height, ...result });
        console.log(measurements.at(-1));
        continue;
      }
      await page.goto(url);
      if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
      if (process.env.ENG_UI_BASELINE) {
        await page.getByText('İş yüklenemedi').first().waitFor();
        await capture('before');
        measurements.push({ mode, width, height, result: 'blocked before declaration' });
        continue;
      }
      const entry = page.locator('.meeting-summary-header button');
      if (mode === 'desktop') {
        // A routine root without a declaration still needs an enabled writer.
        repo.draftWritesEnabled = false;
        const actions = (await send(path)).json().workflowContext.allowedActions;
        assert.ok(actions.includes('VIEW_MEETING_RESULT'));
        assert.ok(!actions.includes('EDIT_MEETING_RESULT'));
        repo.draftWritesEnabled = true;
        await page.reload();
      }
      if (mode === 'desktop') { await entry.focus(); await page.keyboard.press('Enter'); }
      else if (width <= 768) await entry.tap();
      else await entry.click();
      const occurrence = page.locator('#meeting-occurrence');
      await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
      await page.locator('#meeting-occurrence[aria-invalid="true"]:focus').waitFor();
      assert.equal(await occurrence.getAttribute('aria-describedby'), 'meeting-occurrence-error');
      assert.equal(writes.length, 0);
      if (mode === 'phone-320') await capture('validation');
      const held = ['tablet', 'desktop', 'text-200'].includes(mode);
      await occurrence.selectOption(held ? 'HELD' : 'NOT_HELD');
      await page.locator('#meeting-occurrence-error').waitFor({ state: 'detached' });
      if (held) {
        await page.getByRole('button', { name: 'Şimdi', exact: true }).click();
        await page.locator('#meeting-observation').selectOption('INTERESTED');
        if (mode === 'text-200') {
          const clear = page.getByRole('button', { name: 'Kaldır', exact: true });
          await clear.focus();
          await page.keyboard.press('Space');
          await page.getByRole('button', { name: 'Geri al', exact: true }).click();
          await clear.click();
          await capture('legacy-time');
        }
      } else {
        await page.locator('#meeting-not-held').selectOption('OTHER');
        await page.locator('#meeting-other').fill('Hekim acil bir iş nedeniyle klinikten ayrılmış. Yeni ziyaret için haber bekliyor.');
      }
      await page.locator('#meeting-summary').fill('Ürün değerlendirmesi için yeniden görüşülecek.');
      const intent = page.locator('#meeting-intent');
      if (mode === 'phone-320' || mode === 'text-200') {
        await intent.selectOption('REQUEST_ROUTINE_END');
        const hint = page.locator('#meeting-intent-help');
        assert.equal(await intent.getAttribute('aria-describedby'), 'meeting-intent-help');
        await hint.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        assert.ok(await hint.evaluate(el => el.scrollWidth <= el.clientWidth));
        await capture('end-request');
      }
      if (mode !== 'tablet') await intent.selectOption('CONFIRM_ROUTINE_PLAN');
      await occurrence.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await capture('draft');
      const saveButton = page.getByRole('button', { name: 'Taslağı kaydet' });
      await saveButton.focus();
      const size = await saveButton.boundingBox();
      assert.ok(size && size.height >= 44 && size.x >= 0 && size.x + size.width <= width + 1);
      await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
      if (mode === 'phone-390') {
        await page.locator('[data-original-retry]').click();
        await page.locator('[data-original-retry]').waitFor({ state: 'hidden' });
        assert.deepEqual(writes[0], writes[1]);
      }
      const confirm = page.getByRole('button', { name: mode === 'tablet' ? 'Önerilen takiple devam et' : 'Rutin planı teyit et' });
      await confirm.waitFor();
      assert.equal(await page.getByText('Geçersiz', { exact: true }).count(), 0);
      if (mode === 'text-200') {
        assert.equal(writes[0].body.nextFollowUpAt, null);
        assert.equal(writes[0].body.draft.customerConfirmedAt, null);
      }
      await page.getByText(new RegExp('Yaklaşık ' + (held ? 14 : 7) + ' gün')).first().waitFor();
      if (mode === 'tablet') {
        assert.equal(writes[0].body.draft.followUpIntent, null);
        assert.equal(await page.getByText('Rutin planı teyit et').count(), 0);
      }
      if (mode === 'text-200') {
        await page.getByText(/Önerilen zaman ·/).waitFor();
        await page.getByRole('button', { name: 'Farklı zaman seç' }).click();
        await page.locator('#visit-preference').fill('2099-04-04T11:00');
        const reason = page.getByLabel('Değişiklik nedeni');
        await reason.selectOption('OTHER');
        await page.getByLabel('Nedeni açıklayın').fill('Yerinde eğitim');
        await reason.selectOption('ROUTE_PLAN');
        assert.equal(await page.getByLabel('Nedeni açıklayın').count(), 0);
        await capture('preference');
        await page.getByRole('button', { name: 'Tercihi kaydet' }).click();
        await page.locator('.meeting-summary-header').getByRole('button', { name: 'Kaydı incele' }).click();
        const retryTime = page.getByRole('button', { name: 'Aynı işlemi tekrar dene' });
        await retryTime.click();
        await page.getByRole('button', { name: 'Güncel durumu yenile' }).waitFor();
        await page.getByText(/Zaman tercihinin kaydedilip kaydedilmediğini doğrulayamadık/).waitFor();
        assert.equal(await retryTime.count(), 0);
        assert.equal(await page.getByText(/Zaman tercihi kaydedilemedi/).count(), 0);
        assert.equal(await page.locator('#visit-preference').count(), 0);
        assert.deepEqual(writes.slice(1).map(w => w.status), [missingReceipt ? 0 : 200, 404]);
        repo.draftWritesEnabled = true;
        if (missingReceipt) {
          const original = writes[1].body;
          assert.deepEqual(writes[2].body, original);
          const timePath = path + '/meeting-details/follow-up-time';
          for (const expectedVersion of [original.expectedVersion, original.expectedVersion + 1]) {
            const preview = await send(timePath + '?expectedVersion=' + expectedVersion);
            assert.equal(preview.statusCode, 200, preview.body);
            const { scheduledAt, contextId } = preview.json();
            const other = await send(timePath, 'POST', { clientActionId: randomUUID(), expectedVersion,
              contextId, selectedAt: scheduledAt, reason: null, explanation: null });
            assert.equal(other.statusCode, 200, other.body);
          }
          await page.getByRole('button', { name: 'Güncel durumu yenile' }).click();
          if (legacyWriter) {
            await retryTime.waitFor();
            assert.equal(await page.getByRole('button', { name: 'Kaydı kontrol et' }).count(), 0);
            assert.equal(writes.length, 3);
            await retryTime.click();
            await page.getByRole('button', { name: 'Farklı zaman seç' }).waitFor();
            assert.deepEqual(writes[3].body, original);
            assert.equal(writes[3].status, 409);
          } else {
            const check = page.getByRole('button', { name: 'Kaydı kontrol et' });
            await check.focus();
            const [receipt] = await Promise.all([
              page.waitForResponse(r => r.url().endsWith(timePath + '/receipts/' + original.clientActionId)),
              check.press('Enter'),
            ]);
            assert.equal(receipt.status(), 200);
            assert.deepEqual(await receipt.json(), { jobCardId: card, clientActionId: original.clientActionId,
              jobCardVersion: original.expectedVersion + 2, preference: null });
            await page.getByText(/Önceki tercih doğrulanamadı/).first().waitFor();
          }
          await page.getByRole('button', { name: 'Farklı zaman seç' }).click();
          await page.locator('#visit-preference').waitFor();
          assert.equal(writes.length, legacyWriter ? 4 : 3);
          assert.equal((await db.query('SELECT 1 FROM draft_time_preferences WHERE job_card_id=$1', [card])).rowCount, 2);
          assert.deepEqual(errors, []);
          await capture('recovered');
          measurements.push({ mode, version: original.expectedVersion + 2, preferences: 2, preferencePosts: writes.slice(1).map(w => w.status) });
          console.log(measurements.at(-1));
          continue;
        }
        if (checkReceipt) {
          // Another authorized session confirms and submits while this tab is uncertain.
          const original = writes[1].body;
          const current = (await send(path)).json();
          const confirmEffect = current.workflowContext.submissionReadiness.draftReadiness.preview.confirmation;
          const confirmed = await send(patchUrl, 'PATCH', { clientActionId: randomUUID(),
            expectedVersion: current.version, draft: { confirmEffect } });
          assert.equal(confirmed.statusCode, 200, confirmed.body);
          const sent = await send(path + '/submit-for-approval?meetingContractVersion=2', 'POST',
            { clientActionId: randomUUID(), expectedVersion: confirmed.json().jobCardVersion });
          assert.equal(sent.statusCode, 200, sent.body);
          assert.equal(sent.json().status, 'WAITING_APPROVAL');
          const prefix = path + '/meeting-details/follow-up-time/receipts/';
          const receiptUrl = prefix + original.clientActionId;
          const count = async () => (await db.query(`SELECT version,
            (SELECT count(*) FROM draft_time_preferences WHERE job_card_id=$1) AS preferences,
            (SELECT count(*) FROM processed_actions WHERE organization_id=$2) AS receipts,
            (SELECT count(*) FROM job_card_activity_logs WHERE job_card_id=$1) AS activities
            FROM job_cards WHERE id=$1`, [card, organizationId])).rows[0];
          const before = await count();
          assert.equal(before.preferences, '1');
          const unknown = await send(prefix + randomUUID());
          assert.equal(unknown.statusCode, 200, unknown.body);
          assert.equal(unknown.json().preference, null);
          assert.match(unknown.headers['cache-control'], /no-store/);
          const wrongOperation = await send(prefix + writes[0].body.clientActionId);
          assert.equal(wrongOperation.json().preference, null);
          assert.equal((await send(receiptUrl.replace(card, randomUUID()))).statusCode, 404);
          await db.query('UPDATE users SET is_active=false WHERE id=$1', [staff]);
          try { assert.equal((await send(receiptUrl)).statusCode, 403); }
          finally { await db.query('UPDATE users SET is_active=true WHERE id=$1', [staff]); }
          assert.equal((await app.inject({ method: 'GET', url: receiptUrl,
            headers: { 'x-test-actor': manager } })).statusCode, 403);
          await page.getByRole('button', { name: 'Güncel durumu yenile' }).click();
          await page.getByText('Yönetici kontrolünde', { exact: true }).first().waitFor();
          assert.equal(await retryTime.count(), 0);
          const [receipt] = await Promise.all([
            page.waitForResponse(r => r.url().endsWith(receiptUrl) && r.request().method() === 'GET'),
            page.getByRole('button', { name: 'Kaydı kontrol et' }).click(),
          ]);
          assert.equal(receipt.status(), 200);
          const result = await receipt.json();
          assert.equal(result.clientActionId, original.clientActionId);
          assert.equal(result.preference.selectedAt, original.selectedAt);
          assert.equal(result.preference.savedVersion, original.expectedVersion + 1);
          await page.getByText(/Önceki zaman tercihiniz kaydedilmiş/).first().waitFor();
          assert.deepEqual(await count(), before);
          assert.equal(writes.length, 3);
          assert.deepEqual(errors, []);
          await capture('receipt');
          measurements.push({ mode, status: sent.json().status, version: before.version, preferences: before.preferences,
            preferencePosts: writes.slice(1).map(w => w.status), receipt: receipt.status() });
          console.log(measurements.at(-1));
          continue;
        }
        await page.getByRole('button', { name: 'Güncel durumu yenile' }).click();
        await retryTime.waitFor();
        assert.equal(writes.length, 3);
        await retryTime.click();
        await page.getByText(/Kayıtlı tercih ·/).waitFor();
        assert.deepEqual(writes.slice(1).map(w => w.status), [200, 404, 200]);
        const original = writes[1].body;
        assert.deepEqual(writes[2].body, original);
        assert.deepEqual(writes[3].body, original);
        const stored = await db.query(`SELECT saved_version, selected_at, client_action_id
          FROM draft_time_preferences p JOIN job_card_activity_logs a ON a.id=p.activity_id
          WHERE p.job_card_id=$1`, [card]);
        assert.equal(stored.rowCount, 1);
        assert.equal(stored.rows[0].client_action_id, original.clientActionId);
        assert.equal(stored.rows[0].saved_version, original.expectedVersion + 1);
        assert.equal(stored.rows[0].selected_at.toISOString(), original.selectedAt);
        assert.equal(await page.getByText(/Kayıtlı tercih ·/).innerText(), 'Kayıtlı tercih · ' +
          new Date(original.selectedAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' }));
        assert.equal(writes.at(-1).body.reason, 'ROUTE_PLAN');
        assert.ok(!writes.at(-1).body.explanation);
      }
      const preview = page.locator('.meeting-details .meeting-result-preview');
      const gap = await preview.evaluate(panel => {
        const primary = panel.querySelector(':scope > .primary-button');
        const change = panel.querySelector('.form-actions button');
        return change && primary ? primary.getBoundingClientRect().top - change.getBoundingClientRect().bottom : null;
      });
      if (gap !== null) assert.ok(gap >= 8, 'Change time to confirmation gap: ' + gap);
      await capture('plan');
      const submit = page.getByRole('button', { name: 'Kontrole gönder', exact: true }).first();
      assert.ok(await submit.isDisabled());
      if (mode === 'desktop') {
        // Disable writes while the preference editor is still open.
        const changeTime = page.getByRole('button', { name: 'Farklı zaman seç' });
        await changeTime.click();
        const before = writes.length;
        repo.draftWritesEnabled = false;
        await page.getByRole('button', { name: 'Tercihi kaydet' }).click();
        await page.getByText(/Görüşme kaydı salt okunur/).first().waitFor();
        assert.equal(await page.locator('#visit-preference').count(), 0);
        assert.equal(await changeTime.count(), 0);
        assert.equal(writes.length, before + 1);
        assert.equal(writes.at(-1).url, path + '/meeting-details/follow-up-time');
        assert.equal(writes.at(-1).status, 404);
        assert.equal((await db.query('SELECT 1 FROM draft_time_preferences WHERE job_card_id=$1', [card])).rowCount, 0);
        assert.equal((await send(path)).json().version, 4);
        repo.draftWritesEnabled = true;
        await page.reload();
        await confirm.waitFor();
        const prior = (await send(path)).json().workflowContext.submissionReadiness.draftReadiness.preview.confirmation;
        const changed = await send(patchUrl, 'PATCH', { clientActionId: randomUUID(), expectedVersion: 4,
          draft: { typedOutcome: 'DECISION_PENDING' } });
        assert.equal(changed.statusCode, 200);
        await confirm.click();
        await page.getByText(/Yaklaşık 7 gün/).first().waitFor();
        assert.equal(writes.at(-1).status, 409);
        assert.equal((await send(patchUrl, 'PATCH', { expectedVersion: 5, clientActionId: randomUUID(),
          draft: { confirmEffect: prior } })).statusCode, 400);
      }
      const button = await confirm.boundingBox();
      assert.ok(button && button.height >= 44 && button.x >= 0 && button.x + button.width <= width + 1);
      if (mode === 'desktop') { await confirm.focus(); await page.keyboard.press('Enter'); }
      else await confirm.click();
      await page.getByText('Rutin plan teyit edildi.', { exact: true }).first().waitFor();
      if (mode === 'tablet') assert.equal(writes.at(-1).body.draft.followUpIntent, 'CONFIRM_ROUTINE_PLAN');
      if (mode === 'desktop') {
        const count = writes.length;
        repo.draftWritesEnabled = false;
        await page.reload();
        await page.getByText(/Görüşme kaydı salt okunur/).first().waitFor();
        await page.getByText('Rutin plan teyit edildi.', { exact: true }).first().waitFor();
        assert.equal(await entry.count(), 0);
        assert.equal(await confirm.count(), 0);
        assert.ok(await submit.isDisabled());
        assert.equal(writes.length, count);
        repo.draftWritesEnabled = true;
        await page.reload();
        await entry.waitFor();
      }
      await submit.click();
      const dialog = page.getByRole('dialog');
      const note = dialog.getByRole('textbox', { name: /Yöneticiye not/ });
      assert.equal(await note.count(), 1);
      assert.equal(await note.inputValue(), '');
      assert.equal(await note.evaluate(el => el.required), false);
      assert.match(await dialog.innerText(), /Ürün değerlendirmesi için yeniden görüşülecek/);
      if (mode === 'desktop') await note.fill('Kontrole hazır.');
      await capture('submit-review');
      const submitButton = dialog.getByRole('button', { name: /Kontrole gönder/ });
      if (mode === 'reduced-motion') await submitButton.click();
      const retry = page.getByRole('button', { name: 'Aynı işlemi tekrar dene' }).first();
      await Promise.all([page.waitForResponse(r => r.url().includes('/submit-for-approval') && r.status() === 200),
        (mode === 'reduced-motion' ? retry : submitButton).click()]);
      if (mode === 'reduced-motion') assert.deepEqual(writes.at(-1), writes.at(-2));
      const state = (await db.query(`SELECT status, version,
        (SELECT count(*)::int FROM job_card_meeting_submissions WHERE job_card_id=$1) snapshots,
        (SELECT count(*)::int FROM job_card_activity_logs WHERE job_card_id=$1 AND event_type='JOB_SUBMITTED_FOR_APPROVAL') submits
        FROM job_cards WHERE id=$1`, [card])).rows[0];
      assert.deepEqual(state, { status: 'WAITING_APPROVAL', version: ['desktop', 'text-200'].includes(mode) ? 7 : 6, snapshots: 1, submits: 1 });
      assert.deepEqual(errors, []);
      assert.ok(writes.at(-1).url.includes('meetingContractVersion=2'));
      assert.equal(writes.at(-1).body.note, mode === 'desktop' ? 'Kontrole hazır.' : undefined);
      assert.ok(!('followUpProposal' in writes.at(-1).body));
      await page.getByText('Yönetici kontrolünde', { exact: true }).first().waitFor();
      assert.equal(await page.getByText('Geçersiz', { exact: true }).count(), 0);
      await capture('submitted');
      const reopen = ['phone-390', 'tablet', 'desktop'].includes(mode);
      if (reopen) {
        const { openSubmissionId } = (await send(path + '/meeting-details?meetingContractVersion=2')).json().history;
        const approved = await app.inject({ method: 'POST', url: path + '/approve?meetingContractVersion=2',
          headers: { 'x-test-actor': manager }, payload: { expectedVersion: state.version, clientActionId: randomUUID(),
            meetingSubmissionId: openSubmissionId, meetingDecision: 'ROUTINE_CONTINUE' } });
        assert.equal(approved.statusCode, 200, approved.body);
        assert.equal((await send(path)).json().status, 'COMPLETED');
        const count = writes.length;
        await page.reload();
        await page.getByText('Ürün değerlendirmesi için yeniden görüşülecek.', { exact: true }).first().waitFor();
        await page.getByText(held ? 'Görüşme gerçekleşti.' : 'Görüşme gerçekleşmedi.', { exact: true }).first().waitFor();
        assert.equal(await entry.count(), 0);
        assert.equal(writes.length, count);
        assert.deepEqual(errors, []);
        await capture('approved');
      }
      measurements.push({ mode, width, height, gap, saveHeight: size.height, confirmHeight: button.height,
        ...(reopen ? { reopened: 'COMPLETED' } : {}),
        ...state, responses: writes.map(w => w.status) });
      console.log(measurements.at(-1));
    } catch (error) {
      console.error(mode, errors, (await page.locator('body').innerText()).slice(-1280));
      await page.screenshot({ path: join(output, 'error.png'), fullPage: true });
      throw error;
    } finally { if (!staffPair) await page.close(); }
  }
  if (staffPair) {
    // Both approvals must exist before either actor can read or move a card.
    assert.equal(pair.length, 2);
    assert.notEqual(pair[0].page.context(), pair[1].page.context());
    assert.notEqual(pair[0].cardId, pair[1].cardId);
    assert.notEqual(pair[0].assignee, pair[1].assignee);
    for (const { mode, width, height, check, errors } of pair) {
      const result = await check();
      assert.deepEqual(errors, []);
      measurements.push({ mode, width, height, customerStatus, ...result });
    }
  }
  await writeFile(join(output, 'results.json'), JSON.stringify(measurements, null, 2) + '\n');
} finally {
  await browser?.close();
  await web?.close();
  await app?.close();
  await db?.end();
  if (started) pg('-m', 'fast', '-w', 'stop');
  await rm(dir, { recursive: true, force: true });
}
