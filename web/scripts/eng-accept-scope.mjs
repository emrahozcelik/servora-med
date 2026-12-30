import assert from 'node:assert/strict';

export async function checkCustomerSwitch(page, customer, other, local, fingerprint, shot) {
  const before = await fingerprint();
  await page.goto('/jobs/new-meeting?customerId=' + customer);
  const open = page.getByRole('button', { name: /^Bu takibi öne al · İmplant takibi/ });
  await open.click();
  await page.locator('#earlier-follow-up').fill(local(7));
  // Delay the real A list returned when leaving the move form. Switch to B
  // while that read is pending, then allow A's response to arrive last.
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  const done = Promise.withResolvers();
  await page.route('**/customers/' + customer + '/follow-up-plans?*', async route => {
    try {
      const response = await route.fetch();
      ready.resolve(response.status());
      await release.promise;
      await route.fulfill({ response });
    } finally { done.resolve(); }
  }, { times: 1 });
  try {
    await page.locator('form[aria-labelledby="move-heading"]').getByText('Vazgeç').click();
    const timeout = setTimeout(() => ready.reject(new Error('No pending A read after cancellation')), 9000);
    try { assert.equal(await ready.promise, 200); } finally { clearTimeout(timeout); }
    const select = page.locator('#meeting-customer');
    await select.click();
    await select.fill('Synthetic Customer B');
    const list = page.waitForResponse(r => r.url().includes('/customers/' + other + '/follow-up-plans?'));
    await page.locator('.customer-search-popup:visible').getByText('F4 Synthetic Customer B', { exact: true }).first().click();
    assert.equal((await list).status(), 200);
  } finally { release.resolve(); }
  await done.promise;
  await page.locator('.meeting-follow-ups').getByText('Dolu saat', { exact: true }).waitFor();
  assert.equal(await open.count(), 0);
  assert.equal(await page.locator('#move-heading').count(), 0);
  await page.getByRole('button', { name: /^Bu takibi öne al · Dolu saat/ }).click();
  assert.equal(await page.locator('#earlier-follow-up').inputValue(), '');
  assert.equal(await page.getByText('Takip öne alındı', { exact: true }).count(), 0);
  await shot(page, 'switched-customer');
  assert.deepEqual(await fingerprint(), before);
  console.log('FP-06 delayed A read after switching to B: no selection, draft, receipt or mutation');
}

export async function checkScope({ sessions, db, org, staff, users, fixture, customer, history,
  send, body, read, fingerprint, shot }) {
  // Mutate the fixture between the staff read and write in each case.
  const started = await fixture('Başlamış takip', 31);
  const transferred = await fixture('Devredilen takip', 32);
  const lapsed = await fixture('Süresi dolan teklif', 33);
  for (const id of [started, transferred, lapsed]) {
    assert.equal((await read(id)).nextStep, 'REVIEW_EARLIER_TIME');
  }
  await db.query(`UPDATE job_cards SET status='IN_PROGRESS', accepted_at=now()-interval '1 hour',
    accepted_by=assigned_to, started_at=now(), version=version+1 WHERE id=$1`, [started]);
  await db.query('UPDATE job_cards SET assigned_to=$1,version=version+1 WHERE id=$2',
    [users.staffB.id, transferred]);
  await db.query(`INSERT INTO job_card_assignment_offers
    (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,opened_by,acceptance_due_at,state)
    VALUES ($1,$2,$3,now()-interval '2 days','CREATE',$4,now()-interval '1 day','OPEN')`,
  [org, lapsed, staff, users.manager.id]);
  const changed = await fingerprint();
  for (const [id, status] of [[started, 409], [transferred, 404], [lapsed, 409]]) {
    const rejected = await send(id, body(8));
    assert.equal(rejected.status, status);
    assert(!Object.hasOwn(rejected.result, 'jobCardId'));
  }
  assert.equal((await read(started)).nextStep, 'OPEN_JOB');
  assert.equal(await read(transferred), undefined);
  assert.equal((await read(lapsed)).nextStep, 'REVIEW_ASSIGNMENT');
  assert.deepEqual(await fingerprint(), changed);
  console.log('FP-12 started 409, transferred 404, expired 409, no retargeting');

  for (const [role, { page: previous, request }] of Object.entries(sessions)) {
    const page = await previous.context().newPage();
    page.setDefaultTimeout(9000);
    const { rows } = await db.query(`SELECT id FROM job_cards WHERE organization_id=$1 AND customer_id=$2
      AND type='SALES_MEETING' AND ($3::boolean OR assigned_to=$4) ORDER BY created_at DESC,id`,
    [org, customer, role === 'MANAGER', staff]);
    assert(rows.length > 6 && rows.length <= 12);
    const links = page.locator('.visit-history a[href^="/jobs/"]');
    await page.goto('/customers/' + customer);
    const pager = page.getByRole('navigation', { name: 'Ziyaret geçmişi sayfaları' });
    for (const offset of [0, 6]) {
      const expected = rows.slice(offset, offset + 6).map(r => r.id);
      const response = await request.get(history + '?limit=6&offset=' + offset);
      assert.equal(response.status(), 200);
      const result = await response.json();
      assert.equal(result.total, rows.length);
      assert.deepEqual(result.items.map(item => item.id), expected);
      if (offset) await pager.getByRole('button', { name: 'Sonraki sayfa' }).click();
      await page.locator('.visit-history a[href="/jobs/' + expected[0] + '"]').waitFor({ state: 'attached' });
      const visible = await links.evaluateAll(nodes => nodes.map(n => n.pathname.split('/').pop()));
      assert.deepEqual(visible.sort(), expected.sort());
    }
    await pager.scrollIntoViewIfNeeded();
    await shot(page, role + '-history-page-2');
    await page.close();
    console.log(role, 'two history pages, exact scoped IDs, totals and links', rows.length);
  }
}

// Keep this negative fixture outside the two history pages compared above.
export async function checkIntegrity({ sessions, db, org, users, staff, fixture, path, body, send, fingerprint, shot }) {
  const { request, page: previous } = sessions.STAFF;
  const page = await previous.context().newPage();
  page.setDefaultTimeout(10000);
  const { rows: [customer] } = await db.query(`INSERT INTO customers
    (organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,'Kabul kliniği','clinic','active',$2) RETURNING id`, [org, staff]);
  const plans = path(customer.id) + 'follow-up-plans';
  const history = path(customer.id) + 'visit-history';
  const list = async () => {
    const response = await request.get(plans);
    assert.equal(response.status(), 200);
    return response.json();
  };
  const empty = await list();
  assert.deepEqual(empty.items, []);
  assert.equal(empty.total, 0);
  await page.goto('/jobs/new-meeting?customerId=' + customer.id);
  await page.getByText('Görüntüleyebileceğiniz açık takip yok.', { exact: true }).waitFor();
  const id = await fixture('Takip kontrolü', 38, staff, customer.id, true);
  await db.query(`INSERT INTO job_card_assignment_offers
    (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,opened_by,acceptance_due_at,state)
    VALUES ($1,$2,$3,now()-interval '2 days','CREATE',$4,now()-interval '1 day','OPEN')`,
  [org, id, staff, users.manager.id]);
  const blocked = await list();
  assert.equal(blocked.total, 1);
  assert.equal(blocked.items[0].nextStep, 'REVIEW_ASSIGNMENT');
  await page.reload();
  await page.getByText('Atama durumunu inceleyin.', { exact: true }).waitFor();
  const moveButtons = page.locator('button[aria-label^="Bu takibi öne al"]');
  assert.equal(await moveButtons.count(), 0);
  // A second creation log contradicts the existing marked origin. Keep the
  // original proof intact and remove only our synthetic duplicate before dump.
  const initial = await fingerprint();
  const { rows: [duplicate] } = await db.query(`INSERT INTO job_card_activity_logs
    (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
    VALUES ($1,$2,$3,'JOB_CREATED','{}',gen_random_uuid()) RETURNING id`, [org, id, users.manager.id]);
  try {
    const broken = await fingerprint();
    for (const url of [plans, history]) {
      const r = await request.get(url);
      const result = await r.json();
      assert.equal(r.status(), 500);
      assert.equal(result.code, 'MEETING_SOURCE_INTEGRITY_VIOLATION');
      assert(!Object.hasOwn(result, 'items'));
    }
    const rejected = await send(id, { ...body(36), customerId: customer.id });
    assert.equal(rejected.status, 500);
    assert.equal(rejected.result.code, 'MEETING_SOURCE_INTEGRITY_VIOLATION');
    await page.reload();
    await page.getByText(/Açık takipler doğrulanamadı/).waitFor();
    assert.equal(await moveButtons.count(), 0);
    assert.equal(await page.locator('#meeting-engagement-kind').count(), 0);
    await shot(page, 'integrity-error');
    assert.deepEqual(await fingerprint(), broken);
  } finally {
    await db.query('DELETE FROM job_card_activity_logs WHERE id=$1 AND job_card_id=$2', [duplicate.id, id]);
  }
  await page.getByRole('button', { name: 'Tekrar dene', exact: true }).click();
  await page.getByText('Atama durumunu inceleyin.', { exact: true }).waitFor();
  assert.deepEqual(await fingerprint(), initial);
  assert.deepEqual(await list(), blocked);
  await page.close();
  console.log('FP-13 real empty, read-only, inconsistent marked proof refused on both reads and move, retry recovered');
}
