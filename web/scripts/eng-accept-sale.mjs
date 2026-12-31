// V1 only. The visit, sale, pair decisions, delivery
// and follow-up all use the published server through the two real sessions.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkLinkedSale({ sessions, org, staff, rows, day, path, move, fingerprint, shot }) {
  const worker = sessions.STAFF.request;
  const manager = sessions.MANAGER.request;
  const customer = randomUUID();
  const contact = randomUUID();
  const title = 'Klinik malzeme görüşmesi';
  const saleTitle = 'Klinik implant seti';
  const start = new Date(Math.floor(Date.now() / 60000) * 60000 + 600000).toISOString();
  await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
    VALUES ($1,$2,'Satış ve takip kliniği','clinic','active',$3)`, [customer, org, staff]);
  await rows(`INSERT INTO contacts(id,organization_id,customer_id,name,title)
    VALUES ($1,$2,$3,'Klinik yetkilisi','Dr.')`, [contact, org, customer]);
  const created = await worker.post('/api/job-cards/', { data: { clientActionId: randomUUID(),
    type: 'SALES_MEETING', title, assignedTo: staff, customerId: customer, contactId: contact,
    engagementKind: 'CUSTOMER_VISIT', scheduledAt: start } });
  assert.equal(created.status(), 201, await created.text());
  const { id: visit, version } = await created.json();
  const [{ id: productId }] = await rows("SELECT id FROM products WHERE organization_id=$1 AND sku='F4-001'", [org]);
  const items = [{ productId, quantity: 2 }];
  const job = id => '/api/job-cards/' + id;
  const saleData = () => rows(`SELECT
    (SELECT jsonb_agg(d ORDER BY d.job_card_id) FROM job_card_sale_details d) AS details,
    (SELECT jsonb_agg(i ORDER BY i.id) FROM job_card_sale_items i) AS items`);
  const effects = async () => [await fingerprint(), await saleData()];
  async function command(actor, action, input, expected = 200, method = 'post') {
    const data = { clientActionId: randomUUID(), ...input };
    const send = () => actor[method](job(visit) + '/' + action + '?includeSaleCapability=true', { data });
    const before = expected >= 400 ? await effects() : null;
    const response = await send();
    const result = await response.json();
    assert.equal(response.status(), expected, action + ' ' + result.code + ' ' + result.error);
    if (before) {
      assert.deepEqual(await effects(), before);
    } else {
      const saved = await effects();
      const retry = await send();
      assert.equal(retry.status(), expected);
      assert.deepEqual(await retry.json(), result);
      assert.deepEqual(await effects(), saved);
    }
    return result;
  }
  const started = await command(worker, 'start', { expectedVersion: version });
  const met = await command(worker, 'meeting-details', { expectedVersion: started.version, metContactId: contact }, 200, 'patch');
  const at = new Date().toISOString();
  const sale = await command(worker, 'sales', { expectedSourceVersion: met.jobCardVersion,
    title: saleTitle, soldAt: at, saleContactId: contact, items }, 201);
  const linked = sale.jobCardId;
  assert(linked && linked !== visit);
  assert.equal((await worker.get(job(linked))).status(), 404);
  assert.equal((await worker.get(job(visit) + '/meeting-details/follow-up-time?expectedVersion=2')).status(), 404);
  const details = await command(worker, 'meeting-details', { expectedVersion: met.jobCardVersion, meetingAt: at,
    outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    meetingSummary: 'Klinik ile ürün kullanımı için takip planlandı.', nextFollowUpAt: null }, 200, 'patch');
  let versions = { expectedVersion: details.jobCardVersion, expectedSaleVersion: sale.version };
  const state = async (status, saleStatus = status) => {
    const cards = await rows(`SELECT id,status,version,sale_source_visit_id FROM job_cards
      WHERE id=$1 OR sale_source_visit_id=$1 ORDER BY sale_source_visit_id NULLS FIRST`, [visit]);
    assert.deepEqual(cards, [
      { id: visit, status, version: versions.expectedVersion, sale_source_visit_id: null },
      { id: linked, status: saleStatus, version: versions.expectedSaleVersion, sale_source_visit_id: visit },
    ]);
  };
  async function transition(actor, name, status, extra = {}) {
    const result = await command(actor, name, { ...versions, ...extra });
    assert.equal(result.linkedSaleJobCardId, linked);
    assert.equal(result.status, status);
    versions = { expectedVersion: versions.expectedVersion + 1, expectedSaleVersion: versions.expectedSaleVersion + 1 };
    assert.equal(result.version, versions.expectedVersion);
    await state(status);
    return result;
  }
  await state('IN_PROGRESS', 'ACCEPTED');
  const submit = () => transition(worker, 'submit-for-approval', 'WAITING_APPROVAL',
    { note: 'Görüşme ve satış birlikte tamamlandı.' });
  async function preview(role, kind, name, copy) {
    const page = await sessions[role].page.context().newPage();
    page.setDefaultTimeout(11000);
    try {
      // Opening the card acknowledges its notifications. Isolate that
      // intentional write from the no-effect check on the dialog itself.
      const read = page.waitForResponse(r => r.url().endsWith('/api/notifications/read-by-entity')
        && r.request().postDataJSON().entityId === visit);
      await page.goto('/jobs/' + visit);
      assert.equal((await read).status(), 204);
      const before = await effects();
      await page.getByRole('button', { name, exact: true }).click();
      const panel = page.locator('section[data-sale-pair="' + kind + '"]');
      const link = panel.locator('a[href="/jobs/' + linked + '"]');
      await link.waitFor();
      assert.equal(await link.innerText(), saleTitle);
      assert((await panel.innerText()).includes(copy));
      await panel.scrollIntoViewIfNeeded();
      await shot(page, role + '-pair-' + kind);
      assert.deepEqual(await effects(), before);
    } finally { await page.close(); }
  }
  await preview('STAFF', 'submit', 'Kontrole gönder', 'Bu gönderim bağlı satış kaydını da onaya gönderir');
  await submit();
  await transition(worker, 'withdraw-from-approval', 'IN_PROGRESS');
  await submit();
  await transition(manager, 'request-revision', 'REVISION_REQUESTED', { revisionReason: 'Ürün miktarını kontrol edin.' });
  await transition(worker, 'resume', 'IN_PROGRESS');
  await submit();
  console.log('SALE pair submit, withdraw, revision, resume and resubmit verified with replay');
  await preview('MANAGER', 'approve', 'Kontrolü tamamla ve işi kapat', 'Bu onay bağlı satış kaydını da tamamlar');
  const approval = { note: 'Miktar doğrulandı.', delivery: { scheduledAt: day(35), assignedTo: staff, items } };
  const stale = await command(manager, 'approve', { ...versions, ...approval,
    expectedSaleVersion: versions.expectedSaleVersion - 1 }, 409);
  assert.equal(stale.code, 'VERSION_CONFLICT');
  const result = await transition(manager, 'approve', 'COMPLETED', approval);
  const delivery = result.deliveryJobCardId;
  const follow = result.followUpJobCardId;
  assert(delivery && follow && delivery !== follow);
  const links = await rows(`SELECT id,type,source_job_card_id,delivery_source_sale_id FROM job_cards
    WHERE source_job_card_id=$1 OR delivery_source_sale_id=$2 ORDER BY type`, [visit, linked]);
  assert.deepEqual(links, [
    { id: delivery, type: 'PRODUCT_DELIVERY', source_job_card_id: null, delivery_source_sale_id: linked },
    { id: follow, type: 'SALES_MEETING', source_job_card_id: visit, delivery_source_sale_id: null },
  ]);
  const lines = await rows(`SELECT product_id,quantity::text FROM job_card_delivery_items WHERE job_card_id=$1`, [delivery]);
  assert.deepEqual(lines, [{ product_id: productId, quantity: '2.000' }]);
  const saleState = async () => [await saleData(), await rows(`SELECT to_jsonb(j) AS card,
    (SELECT jsonb_agg(i ORDER BY i.id) FROM job_card_delivery_items i WHERE i.job_card_id=j.id) AS lines,
    (SELECT jsonb_agg(r ORDER BY r.id) FROM job_card_schedule_revisions r WHERE r.job_card_id=j.id) AS revisions,
    (SELECT jsonb_agg(a ORDER BY a.id) FROM job_card_activity_logs a WHERE a.job_card_id=j.id) AS events
    FROM job_cards j WHERE j.id=ANY($1::uuid[]) ORDER BY j.id`, [[visit, linked, delivery]])];
  const untouched = await saleState();
  const planUrl = path(customer) + 'follow-up-plans';
  const initial = await (await worker.get(planUrl)).json();
  assert.equal(initial.total, 1);
  const [plan] = initial.items;
  assert.equal(plan.id, follow);
  assert.equal(plan.source, 'UNKNOWN_LEGACY');
  assert.equal(plan.visitCycle, null);
  assert.equal(plan.nextStep, 'REVIEW_EARLIER_TIME');
  const data = { customerId: customer, type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP',
    expectedVersion: plan.version, expectedVisitCycle: null, clientActionId: randomUUID(), scheduledAt: day(2) };
  const change = () => worker.post(move(follow), { data });
  const changed = await change();
  assert.equal(changed.status(), 200, await changed.text());
  const receipt = await changed.json();
  assert.equal(receipt.jobCardId, follow);
  assert.equal(receipt.scheduledAt, day(2));
  const saved = await effects();
  const replay = await change();
  assert.equal(replay.status(), 200);
  assert.deepEqual(await replay.json(), receipt);
  assert.deepEqual(await effects(), saved);
  assert.deepEqual(await saleState(), untouched);
  console.log('SALE earlier V1 follow-up and replay preserved visit, sale, delivery, lines, activities and revisions');
  for (const [role, session] of Object.entries(sessions)) {
    const page = await session.page.context().newPage();
    try {
      await page.setViewportSize(role === 'STAFF' ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.goto('/jobs/' + visit);
      const link = page.locator('.related-sales a[href="/jobs/' + linked + '"]');
      await link.waitFor();
      assert.equal(await link.innerText(), saleTitle);
      await link.click();
      const source = page.locator('[data-sale-source] a[href="/jobs/' + visit + '"]');
      await source.waitFor();
      await page.reload();
      await source.waitFor();
      assert.equal(await source.innerText(), title);
      await source.scrollIntoViewIfNeeded();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(page, role + '-linked-sale');
      const plans = await (await session.request.get(planUrl)).json();
      assert.equal(plans.total, 1);
      assert.equal(plans.items[0].id, follow);
      assert.equal(plans.items[0].scheduledAt, day(2));
      assert.equal(plans.items[0].source, 'UNKNOWN_LEGACY');
    } finally { await page.close(); }
  }
  console.log('SALE stale approval', stale.code, 'no effects, approval replay one delivery and one separate V1 follow-up, both roles reloaded sale');
}
