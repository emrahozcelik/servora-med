// ENG_UI_ACK=1 uses the same disposable PG17 cluster as the ENG acceptance flows.
import assert from 'node:assert/strict';

export async function checkAck({ page, url, app, db, user, manager, capture, customerId, race, startedClaim, resumeClaim }) {
  const title = 'Başlamış görüşme';
  const calls = [];
  let original;
  const send = payload => app.inject({ method: 'POST', url: '/api/job-cards',
    headers: { 'x-test-actor': manager }, payload }).then(result => result);
  const finishOriginal = async () => {
    resumeClaim.resolve();
    const response = await original;
    assert.equal(response.statusCode, race === 'confirmed' ? 409 : 201, response.body);
    calls[0].status = response.statusCode;
    calls[0].id = response.json().id;
  };
  await page.route('**/api/staff?*', route => route.fulfill({ json: [{
    id: user.id, user: { ...user, lastLoginAt: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedJobCount: 0, completedThisMonth: 0, overdue: 0 },
  }] }));
  const reads = [];
  await page.route(/\/api\/job-cards\/[0-9a-f-]{36}(?:\/meeting-details)?(?:\?|$)/, async route => {
    const { pathname, search } = new URL(route.request().url());
    const result = await app.inject({ method: 'GET', url: pathname + search, headers: { 'x-test-actor': manager } });
    if (!pathname.endsWith('/meeting-details')) reads.push({ status: result.statusCode, id: result.json().id });
    return route.fulfill({ status: result.statusCode, json: result.json() });
  });
  async function verifyDetail() {
    await page.waitForURL(/\/jobs\/[0-9a-f-]{36}$/);
    const id = calls.at(-1).id;
    assert.equal(new URL(page.url()).pathname, '/jobs/' + id);
    await page.getByRole('heading', { name: title, exact: true }).first().waitFor();
    assert.deepEqual(reads.at(-1), { status: 200, id });
  }
  await page.route('**/api/job-cards', async route => {
    const body = route.request().postDataJSON();
    if (race && !original) {
      original = send(body);
      calls.push({ body });
      await startedClaim.promise;
      return route.abort('connectionfailed');
    }
    const result = await send(body);
    const response = result.json();
    calls.push({ body, status: result.statusCode, id: response.id });
    if (race === 'original' && calls.length === 2) await finishOriginal();
    if (race && race !== 'original' && calls.length === 3) await finishOriginal();
    if (race === 'original' && calls.length === 3 && result.statusCode === 409) assert.equal(response.code, 'CLIENT_ACTION_REUSED');
    if (!race && calls.length === 2 && result.statusCode === 201) return route.abort('connectionfailed');
    if (![201, 409].includes(result.statusCode)) console.error(result.body.slice(0, 300));
    return route.fulfill({ status: result.statusCode, json: response });
  });
  await page.route('**/follow-up-plans?*', route => route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } }));
  await page.goto(new URL('/jobs/new-meeting?customerId=' + customerId, url).href);
  await page.locator('#meeting-title').fill(title);
  await page.locator('#meeting-engagement-kind').selectOption('PRODUCT_DEMO');
  await page.locator('#meeting-assignee').selectOption(user.id);
  const now = new Date(Date.now() - 5 * 60000);
  const value = new Date(now.getTime() + 3 * 3600000).toISOString().slice(0, 16);
  await page.locator('#meeting-scheduled-at').fill(value);
  await page.getByRole('button', { name: 'Görüşme / ziyareti planla' }).click();
  if (race) await page.locator('[data-original-retry]').click();
  const form = page.locator('.past-start-acknowledgement-form');
  if (race === 'lookup') {
    const check = form.getByRole('button', { name: 'İlk işlemi tekrar dene' });
    await check.waitFor({ timeout: 5000 });
    await check.click();
    await form.getByText('Başlangıç saati geçti. Müşteriyle görüştüyseniz teyit verebilirsiniz.').waitFor();
    await capture('status-choice');
    await check.click();
  } else {
    await form.locator('select').selectOption('CUSTOMER_WAITING');
    await form.locator('textarea').fill('Müşteri bekliyor.');
    const gap = await form.locator('.review-buttons').evaluate(row =>
      row.getBoundingClientRect().top - row.previousElementSibling.getBoundingClientRect().bottom);
    assert.ok(gap >= 12, 'Acknowledgement fields to actions gap: ' + gap);
    await form.getByRole('button', { name: 'Onayla ve devam et' }).click();
  }
  if (race) {
    if (race === 'original') {
      const recover = form.getByRole('button', { name: 'İlk işlemi tekrar dene' });
      await recover.waitFor({ timeout: 5000 });
      assert.equal(await form.locator('select, textarea, button[type=button]').count(), 0);
      await capture('original-recovery');
      await recover.click();
    }
    await verifyDetail();
    assert.deepEqual(calls.map(c => c.status), race !== 'confirmed' ? [201, 409, 409, 201] : [409, 409, 201]);
    assert.deepEqual(calls[0].body, calls[1].body);
    if (race !== 'confirmed') assert.deepEqual(calls[0], calls[3]);
    const { pastStartAcknowledgement, ...baseline } = calls[2].body;
    assert.deepEqual(baseline, calls[0].body);
    if (race === 'lookup') assert.equal(pastStartAcknowledgement, undefined);
    else assert.equal(pastStartAcknowledgement.code, 'CUSTOMER_WAITING');
    const { rows } = await db.query(`SELECT j.id, a.ack_code FROM job_cards j
      JOIN job_card_assignment_offers a ON a.job_card_id=j.id
      JOIN job_card_activity_logs l ON l.job_card_id=j.id AND l.event_type='JOB_CREATED'
      WHERE j.customer_id=$1 AND j.title=$2`, [customerId, title]);
    assert.deepEqual(rows, [{ id: calls.at(-1).id, ack_code: race !== 'confirmed' ? null : 'CUSTOMER_WAITING' }]);
    const ledger = await db.query(`SELECT status FROM processed_actions
      WHERE client_action_id=$1 AND user_id=$2 AND operation_key='JOB_CREATE'`, [baseline.clientActionId, manager]);
    assert.deepEqual(ledger.rows, [{ status: 'completed' }]);
    return { race, statuses: calls.map(c => c.status), creations: rows.length, receipts: ledger.rowCount };
  }
  const retry = form.getByRole('button', { name: 'Aynı işlemi tekrar dene' });
  await retry.waitFor();
  assert.equal(await form.locator('select:enabled,textarea:enabled,button[type=button]:enabled').count(), 0);
  await page.keyboard.press('Escape');
  await capture('ack-retry');
  await retry.click();
  await form.waitFor({ state: 'hidden' });
  await verifyDetail();
  assert.deepEqual(calls.map(c => c.status), [409, 201, 201]);
  assert.deepEqual(calls[1], calls[2]);
  const { rows } = await db.query(`SELECT j.id, a.ack_code, a.ack_text FROM job_cards j
    JOIN job_card_assignment_offers a ON a.job_card_id=j.id
    JOIN job_card_activity_logs l ON l.job_card_id=j.id AND l.event_type='JOB_CREATED'
    WHERE j.customer_id=$1 AND j.title=$2`, [customerId, title]);
  assert.deepEqual(rows, [{ id: calls[1].id, ack_code: 'CUSTOMER_WAITING', ack_text: 'Müşteri bekliyor.' }]);
  return { statuses: calls.map(c => c.status), identicalRetry: true, creations: rows.length };
}
