import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PostgresReportsRepository } from '../../server/dist/modules/reports/repository.js';
import { PostgresReportReadSnapshot } from '../../server/dist/modules/reports/read-snapshot.js';
import { ReportsService } from '../../server/dist/modules/reports/service.js';

// Use the live read model, with a reporting clock after both scheduled dates.
export async function checkReports({ db, repo, sessions, org, staff, day, control }) {
  const reports = new ReportsService(new PostgresReportsRepository(db),
    new PostgresReportReadSnapshot(db, repo), () => new Date(day(40)));
  const actor = async role => (await (await sessions[role].request.get('/api/auth/me')).json()).user;
  const manager = await actor('MANAGER');
  const self = await actor('STAFF');
  await db.query(`INSERT INTO job_card_overdue_incidents (organization_id,job_card_id,delay_type,
    episode_no,schedule_revision_no,deadline_at,breached_at,accountable_role,accountable_source,
    accountable_user_id,source) VALUES ($1,$2,'LATE_START',1,1,$3,$3::timestamptz+interval '1 second',
    'STAFF','ASSIGNMENT_AT_BREACH',$4,'TRANSITION')`, [org, control, day(39), staff]);
  for (const [date, count] of [[39, 1], [20, 0]]) {
    const from = day(date).slice(0, 10);
    const query = { requestedRange: { from, to: from } };
    const summary = await reports.getOrganizationLateness(manager, query);
    assert.equal(summary.totalIncidentCount, count);
    const team = await reports.getStaffReport(manager, staff, query);
    const own = await reports.getOwnStaffReport(self, query);
    assert.deepEqual(team.lateness, own.lateness);
    for (const section of [summary, team.lateness, own.lateness]) {
      assert.equal(section.staffResponsibility.incidentCount, count);
      assert.equal(section.staffResponsibility.delayedJobCount, count);
      assert.equal(section.operational.incidentCount, 0);
    }
  }
  console.log('FP-01a organization, manager/staff and self lateness counts: control 1, old date 0');
}

const action = expectedVersion => ({ clientActionId: randomUUID(), expectedVersion });
async function result(response, expected = 200) {
  const data = await response.json();
  assert.equal(response.status(), expected, response.url() + ' ' + JSON.stringify(data));
  return data;
}

export async function checkPlanning({ db, sessions, clinic, target, org, staff, users, day, local, fixture,
  other, path, move, send, body, fingerprint, snapshot, shot }) {
  const manager = sessions.MANAGER.request;
  const worker = sessions.STAFF.request;
  await db.query(`INSERT INTO customers(id, organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'İki ürün kliniği','clinic','active',$3)`, [clinic, org, staff]);
  await db.query(`INSERT INTO products(organization_id,sku,name,brand,category,unit,is_active)
    VALUES ($1,'F4-002','F4 Synthetic Scanner','F4','Dental','adet',true)`, [org]);
  const { rows: products } = await db.query(`SELECT id,sku,name FROM products
    WHERE organization_id=$1 AND sku IN ('F4-001','F4-002') ORDER BY sku`, [org]);
  assert.equal(products.length, 2);
  const routine = target + path(clinic) + 'routine-start';
  const review = async () => {
    const data = await result(await manager.get(routine));
    assert.equal(data.routineStartVersion, undefined);
    return data;
  };
  // Legacy V1 command fixture only. No new prompt or implicit confirmation in the client.
  const command = (purpose, scheduledAt, reviewId) => ({ clientActionId: randomUUID(), purpose,
    reason: 'Ayrı ürün değerlendirmesi', assignedTo: staff, scheduledAt, reviewId, confirmIndependent: true });
  const members = [];
  for (const [i, product] of products.entries()) {
    const purpose = product.sku + ' ' + product.name;
    // V1 marked roots without structured purpose use the displayed title (JOB-008).
    const root = await fixture(purpose, 41 + i, staff, clinic, true);
    const replacement = await result(await manager.post('/api/job-cards/' + root + '/cancel', { data: {
      ...action(1), cancelReason: 'Klinik talebi',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: day(46 + i * 2) } } }));
    members.push({ id: replacement.followUpJobCardId, root, purpose });
  }
  const list = async client => result(await client.get(path(clinic) + 'follow-up-plans'));
  const { items, total } = await list(worker);
  assert.equal(total, 2);
  assert.deepEqual(items.map(item => item.id), members.map(member => member.id));
  assert.deepEqual(await list(manager), await list(worker));
  const [near, far] = items;
  assert.notEqual(near.visitCycle.id, far.visitCycle.id);
  const verify = async () => {
    const { rows } = await db.query(`SELECT c.root_id,c.current_id,c.id,p.id AS product_id
      FROM visit_cycles c JOIN job_cards r ON r.id=c.root_id JOIN job_cards j ON j.id=c.current_id
      JOIN products p ON p.organization_id=c.organization_id AND r.title=p.sku||' '||p.name
      WHERE c.customer_id=$1 AND c.organization_id=$2 AND c.state='ACTIVE' AND j.title=r.title
      AND (SELECT count(*)=2 AND bool_and(valid) FROM visit_cycle_evidence e WHERE e.root_id=c.root_id)
      ORDER BY p.sku`, [clinic, org]);
    assert.deepEqual(rows, members.map((m,i) => ({ root_id: m.root, current_id: m.id,
      id: items[i].visitCycle.id, product_id: products[i].id })));
  };
  await verify();
  for (const item of items) {
    assert.equal(item.source, 'ACTIVE_MEMBER');
    assert.equal(item.nextStep, 'REVIEW_EARLIER_TIME');
  }
  const before = await fingerprint();
  const mismatch = await send(far.id, { ...body(45), customerId: clinic, expectedVisitCycle: near.visitCycle });
  assert.equal(mismatch.status, 409);
  assert.deepEqual(await fingerprint(), before);
  console.log('FP-03 two valid product cycles, cross-cycle write refused');
  const unrelated = async () => (await snapshot()).filter(row => row.id !== far.id);
  const sibling = async () => (await db.query(`SELECT
    (SELECT jsonb_agg(t ORDER BY t.id)::text FROM job_card_assignment_offers t WHERE job_card_id=$1) offers,
    (SELECT jsonb_agg(t ORDER BY t.id)::text FROM job_card_schedule_revisions t WHERE job_card_id=$1) revisions,
    (SELECT jsonb_agg(t ORDER BY t.id)::text FROM job_card_notes t WHERE job_card_id=$1) notes,
    (SELECT jsonb_agg(t ORDER BY t.id)::text FROM job_card_activity_logs t WHERE job_card_id=$1) events,
    (SELECT jsonb_agg(t ORDER BY t.position)::text FROM visit_cycle_members t WHERE cycle_id=$2) members,
    (SELECT to_jsonb(t)::text FROM visit_cycles t WHERE id=$2) cycle`, [near.id, near.visitCycle.id])).rows;
  const prior = await unrelated();
  const evidence = await sibling();
  const page = await sessions.STAFF.page.context().newPage();
  page.setDefaultTimeout(10000);
  await page.goto('/customers/' + clinic);
  const panel = page.locator('.meeting-follow-ups');
  const links = panel.locator('li a');
  await links.nth(1).waitFor();
  assert.deepEqual(await links.allTextContents(), members.map(m => m.purpose));
  assert.equal(await page.locator('#move-heading').count(), 0);
  await shot(page, 'two-active-products');
  await panel.locator('li').filter({ has: page.locator('a[href="/jobs/' + far.id + '"]') })
    .getByRole('button', { name: /^Bu takibi öne al/ }).click();
  await page.locator('#earlier-follow-up').fill(local(45));
  assert.deepEqual(await fingerprint(), before);
  await shot(page, 'selected-later-product');

  // Hold the real success after commit, then leave the customer before delivery.
  const committed = Promise.withResolvers();
  const release = Promise.withResolvers();
  const done = Promise.withResolvers();
  await page.route('**' + move(far.id), async route => {
    try {
      const response = await route.fetch();
      committed.resolve({ receipt: await result(response), data: route.request().postDataJSON() });
      await release.promise;
      await route.fulfill({ response });
    } catch (error) { committed.reject(error); throw error; }
    finally { done.resolve(); }
  }, { times: 1 });
  let attempt;
  const timer = setTimeout(() => committed.reject(new Error('Move did not commit')), 12000);
  try {
    await page.locator('form[aria-labelledby="move-heading"] button[type=submit]').click();
    attempt = await committed.promise;
    assert.equal(attempt.data.customerId, clinic);
    assert.deepEqual(attempt.data.expectedVisitCycle, far.visitCycle);
    assert.equal(attempt.receipt.jobCardId, far.id);
    assert.equal(attempt.receipt.previousScheduledAt, day(48));
    assert.equal(attempt.receipt.scheduledAt, day(45));
    page.once('dialog', dialog => dialog.accept());
    await page.goto('/customers/' + other);
    await panel.getByText('Dolu saat', { exact: true }).waitFor();
  } finally { clearTimeout(timer); release.resolve(); }
  await done.promise;
  assert.equal(await page.locator('#move-heading').count(), 0);
  assert.equal(await page.getByText('Takip öne alındı', { exact: true }).count(), 0);
  assert.equal(await panel.getByText(far.title).count(), 0);
  await panel.getByRole('button', { name: /^Bu takibi öne al · Dolu saat/ }).click();
  assert.equal(await page.locator('#earlier-follow-up').inputValue(), '');
  await shot(page, 'committed-customer-switch');
  await page.close();
  for (const client of [worker, manager]) {
    const plans = await list(client);
    assert.equal(plans.total, 2);
    assert.deepEqual(plans.items, [{ ...far, scheduledAt: day(45),
      scheduledEndsAt: day(45).replace('T09:', 'T10:'), version: 2 }, near]);
  }
  assert.deepEqual(await unrelated(), prior);
  assert.deepEqual(await sibling(), evidence);
  await verify();
  const after = await fingerprint();
  assert.deepEqual(await send(far.id, attempt.data), { status: 200, result: attempt.receipt });
  assert.deepEqual(await fingerprint(), after);
  console.log('FP-03/06 selected later member 48 -> 45, sibling 46 unchanged, committed response after navigation, exact replay');

  // A staff move must retain a real acceptance. No early authorization here.
  const id = await fixture('Başlangıç zamanı', 51, staff, other);
  const url = '/api/job-cards/' + id;
  await result(await worker.post(url + '/accept', { data: action(1) }));
  const state = async () => (await snapshot()).find(row => row.id === id);
  const accepted = await state();
  assert.equal(accepted.status, 'ACCEPTED');
  const start = version => worker.post(url + '/start', { data: action(version) });
  assert.equal((await result(await start(2), 409)).code, 'INVALID_TRANSITION');
  assert.deepEqual(await state(), accepted);
  const scheduledAt = new Date(Math.ceil(Date.now() / 60000) * 60000 + 20 * 60000).toISOString();
  const moved = await send(id, { ...body(51, 2), customerId: other, scheduledAt });
  assert.equal(moved.status, 200, JSON.stringify(moved));
  const ready = await state();
  assert.equal(ready.status, 'ACCEPTED');
  assert.equal(ready.version, 3);
  assert.equal(ready.started_at, null);
  assert.equal(ready.accepted_by, staff);
  assert.deepEqual(ready.accepted_at, accepted.accepted_at);
  assert.equal(ready.scheduled_at.toISOString(), scheduledAt);
  assert.equal((await result(await start(2), 409)).code, 'VERSION_CONFLICT');
  await result(await start(3));
  const running = await state();
  assert.equal(running.status, 'IN_PROGRESS');
  assert.equal(running.version, 4);
  assert.equal(running.staff_completed_at, null);
  assert(running.started_at >= new Date(+ready.scheduled_at - 1800000));
  assert(running.started_at < new Date(+accepted.scheduled_at - 1800000));
  console.log('FP-12 old START 409, acceptance retained, stale START 409, new window START 200');

  const current = await review();
  assert.equal(current.plans.length, 2);
  const baseline = await fingerprint();
  for (const m of members) {
    const purpose = ' ' + m.purpose.toLocaleUpperCase('tr').replaceAll(' ', '  ') + ' ';
    const data = command(purpose, day(53), current.reviewId);
    const duplicate = await result(await manager.post(routine, { data }), 409);
    assert.equal(duplicate.code, 'VERSION_CONFLICT');
    assert.match(duplicate.error, /Bu amaçla açık bir ziyaret/);
  }
  assert.deepEqual(await fingerprint(), baseline);
  console.log('AK-03 normalized V1 routine duplicates rejected on both active purposes');
  const separate = { type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', title: far.title,
    assignedTo: staff, customerId: clinic, scheduledAt: day(53), clientActionId: randomUUID() };
  const duplicate = await result(await worker.post('/api/job-cards/', { data: separate }), 409);
  assert.equal(duplicate.code, 'CUSTOMER_VISIT_DUPLICATE');
  assert.deepEqual(await fingerprint(), baseline);
  assert.deepEqual(duplicate.details, { conflicts: [] });
  for (const client of [worker, manager]) {
    const normalized = { ...separate, clientActionId: randomUUID(),
      title: near.title.toLocaleUpperCase('tr').normalize('NFD').replaceAll(' ', '   ') };
    for (const engagementKind of ['FOLLOW_UP', 'CUSTOMER_VISIT']) {
      const data = { ...normalized, engagementKind, clientActionId: randomUUID() };
      assert.deepEqual(await result(await client.post('/api/job-cards/', { data }), 409), duplicate);
    }
  }
  assert.deepEqual(await fingerprint(), baseline);
  const hidden = 'Ölçü seti takibi';
  const hiddenId = await fixture(hidden, 54, users.staffB.id, clinic, true);
  assert.equal((await list(worker)).total, 2);
  assert.equal((await list(manager)).items.find(item => item.id === hiddenId).source, 'ROUTINE_ROOT');
  const protectedState = await fingerprint();
  const hiddenRequest = { ...separate, title: hidden.toLocaleUpperCase('tr').normalize('NFD'), clientActionId: randomUUID() };
  for (const engagementKind of ['FOLLOW_UP', 'CUSTOMER_VISIT']) {
    const data = { ...hiddenRequest, engagementKind, clientActionId: randomUUID() };
    assert.deepEqual(await result(await worker.post('/api/job-cards/', { data }), 409), duplicate);
  }
  assert.deepEqual(await fingerprint(), protectedState);
  console.log('AK-03 hidden routine: scoped total unchanged, same conflict without identity, no effects');
  // A different need must not be blocked just because the customer is the same.
  const distinct = { ...separate, title: 'Malzeme numunesi', clientActionId: randomUUID() };
  const create = () => worker.post('/api/job-cards/', { data: distinct });
  const created = await result(await create(), 201);
  const createdState = await fingerprint();
  assert.equal((await result(await create(), 201)).id, created.id);
  assert.deepEqual(await fingerprint(), createdState);
  const stale = command('Servis görüşmesi', day(55), current.reviewId);
  assert.equal((await result(await manager.post(routine, { data: stale }), 409)).code, 'VERSION_CONFLICT');
  assert.deepEqual(await fingerprint(), createdState);
  const final = await list(worker);
  assert.equal(final.total, 3);
  assert.equal(final.items.find(item => item.id === created.id).source, 'UNKNOWN_LEGACY');
  assert.deepEqual(final.items.find(item => item.id === near.id), near);
  await verify();
  const visit = { ...separate, engagementKind: 'CUSTOMER_VISIT', title: 'Cihaz kurulumu',
    scheduledAt: day(56), clientActionId: randomUUID() };
  const createVisit = () => manager.post('/api/job-cards/', { data: visit });
  const beforeVisit = await snapshot();
  const added = await result(await createVisit(), 201);
  const afterVisit = await fingerprint();
  assert.equal((await result(await createVisit(), 201)).id, added.id);
  assert.deepEqual(await fingerprint(), afterVisit);
  const jobs = await snapshot();
  assert.equal(jobs.length, beforeVisit.length + 1);
  assert.deepEqual(jobs.filter(job => job.id !== added.id), beforeVisit);
  assert.equal(jobs.find(job => job.id === added.id).engagement_kind, 'CUSTOMER_VISIT');
  await verify();
  console.log('AK-03 FOLLOW_UP and CUSTOMER_VISIT duplicates 409 both roles, hidden plan private, distinct purposes 201 once across replay');
}
