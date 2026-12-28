// ENG_UI_PLANS=1 via eng-ui-a.mjs. Approve a real routine, then move its child as staff, manager or admin.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkPlans({ page, url, mode, app, db, staff, manager, customerPlans, user, actor, send, path, patchUrl, capture,
  writes, customerId, index, staffPair }) {
  const ok = async request => {
    const response = await request;
    assert.equal(response.statusCode, 200, response.body.slice(0, 500));
    return response.json();
  };
  const command = expectedVersion => ({ expectedVersion, clientActionId: randomUUID() });
  const saved = await ok(send(patchUrl, 'PATCH', { ...command(3), meetingSummary: 'Klinik ekibiyle görüşüldü.',
    meetingAt: new Date(Date.now() - 3600000).toISOString(), draft: { occurrence: 'HELD',
      typedOutcome: 'INTERESTED', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' } }));
  const sent = await ok(send(path + '/submit-for-approval?meetingContractVersion=2', 'POST',
    { ...command(saved.jobCardVersion), note: 'İlk gönderim' }));
  const day = 24 - index * 2;
  const approved = await ok(app.inject({ method: 'POST', url: path + '/approve?meetingContractVersion=2',
    headers: { 'x-test-actor': manager }, payload: { ...command(sent.version), meetingSubmissionId: sent.meetingSubmissionId,
      meetingDecision: 'ROUTINE_CONTINUE_RESCHEDULED', followUp: { type: 'SALES_MEETING', assignedTo: staff,
        scheduledAt: '2099-03-' + day + 'T07:00:00.000Z', followUpInstructions: 'İmplant seçeneklerini görüşün.' } } }));
  const child = '/api/job-cards/' + approved.followUpJobCardId;
  let before = await ok(send(child));
  if (['desktop', 'tablet', 'phone-390'].includes(mode)) {
    await ok(send(child + '/accept', 'POST', command(before.version)));
    before = await ok(send(child));
    assert.equal(before.status, 'ACCEPTED');
  }
  const reset = actor.role !== 'STAFF' && before.status === 'ACCEPTED';
  const asViewer = (url, method, payload) => app.inject({ url, method, payload, headers: { 'x-test-actor': actor.id } });
  const list = '/api/job-cards/customers/' + customerId + '/follow-up-plans';
  const scopedReads = [];
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/job-cards/**', async route => {
    const req = route.request();
    const { pathname, search } = new URL(req.url());
    if (pathname === '/api/job-cards/available-slots') {
      const result = await send(pathname, req.method(), req.postDataJSON());
      return route.fulfill({ status: result.statusCode, json: result.json() });
    }
    if (pathname !== list && pathname !== child + '/bring-forward') return route.fallback();
    const body = req.postDataJSON() ?? undefined;
    const response = await asViewer(pathname + search, req.method(), body);
    if (staffPair && pathname === list) scopedReads.push(response.json());
    if (req.method() === 'POST') {
      writes.push({ body, status: response.statusCode, receipt: response.json() });
      if (mode === 'phone-390' && writes.length === 1) await pending;
      if (mode === 'phone-390' && writes.length === 1 && response.statusCode === 200) return route.abort('connectionfailed');
    }
    const headers = response.headers['x-bring-forward-enabled'] ? { 'x-bring-forward-enabled': 'true' } : {};
    return route.fulfill({ status: response.statusCode, headers, json: response.json() });
  });
  // Earlier matrix entries remain open and sort before the new March plan.
  await page.clock.setFixedTime(new Date('2099-02-' + (24 - index * 2) + 'T06:00:00Z'));
  if (customerPlans) {
    const { checkCustomerPlans } = await import('./eng-ui-customer-plans.mjs');
    const check = () => checkCustomerPlans({ page, url, mode, db, user, actor, capture, customerId, before,
      asViewer, writes, release, reset, approved, index, ok, child });
    if (!staffPair) return check();
    return { cardId: before.id, assignee: actor.id, check: async () => {
      const result = await check();
      assert.ok(scopedReads.length > 0);
      for (const { total, items } of scopedReads) {
        assert.equal(total, 1);
        assert.deepEqual(items.map(item => [item.id, item.assignedTo]), [[before.id, actor.id]]);
      }
      return { ...result, scopedTotal: 1, ownCardOnly: true };
    } };
  }
  await page.goto(new URL('/jobs/new-meeting?customerId=' + customerId, url).href);
  if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  const row = page.locator('.meeting-follow-ups li').filter({ has: page.locator('a[href="/jobs/' + before.id + '"]') });
  const select = row.getByRole('button', { name: /Bu takibi öne al/ });
  const separate = page.getByRole('button', { name: 'Ayrı iş oluştur' });
  await separate.waitFor();
  assert.equal(await page.getByRole('button', { name: 'Görüşme / ziyareti planla' }).count(), 0);
  await separate.click();
  await page.locator('.schedule-quick-chip').filter({ hasText: /14:00/ }).first().click();
  await page.getByRole('button', { name: 'Açık takipleri göster' }).click();
  if (index === 6) {
    const next = page.getByRole('button', { name: 'Sonraki sayfa' });
    await next.waitFor();
    const pager = page.getByRole('navigation', { name: 'Açık takip sayfaları' });
    const previous = await pager.getByRole('button', { name: 'Önceki sayfa' }).boundingBox();
    const forward = await next.boundingBox();
    assert.ok(previous.height >= 44 && forward.height >= 44);
    assert.equal(previous.y, forward.y);
    await next.click();
  }
  await select.waitFor();
  await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await capture('plans');
  const bounds = await select.boundingBox();
  assert.ok(bounds.height >= 44);
  if (mode === 'desktop') { await select.focus(); await page.keyboard.press('Enter'); }
  else await select.click();
  const heading = page.getByRole('heading', { name: 'Takibi öne al' });
  await heading.waitFor();
  assert.ok(await heading.evaluate(el => el === document.activeElement));
  assert.equal(writes.length, 0);
  if (mode === 'phone-390') {
    await page.locator('#earlier-follow-up').click();
    const picker = page.locator('.wheel-sheet');
    await picker.waitFor();
    await capture('wheel');
    await picker.getByRole('button', { name: 'Vazgeç' }).click();
    await picker.waitFor({ state: 'hidden' });
  }
  if (mode === 'desktop') {
    const field = page.locator('#earlier-follow-up');
    const old = await field.inputValue();
    await field.fill('2099-04-01T11:00');
    await page.getByRole('button', { name: 'Takibi öne al', exact: true }).click();
    await page.locator('#move-error').waitFor();
    await capture('invalid');
    assert.equal(writes.length, 0);
    await field.fill(old);
  }
  assert.equal(await page.getByText(/işi yeniden kabul etmeli/).count(), reset ? 1 : 0);
  if (mode === 'phone-320') {
    // Another actor wins after the selection. The proposed time still fits.
    const value = await page.locator('#earlier-follow-up').getAttribute('aria-label');
    assert.match(value, /14:00/);
    await ok(app.inject({ url: child + '/bring-forward', method: 'POST', headers: { 'x-test-actor': manager },
      payload: { ...command(before.version), customerId, type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP',
        expectedVisitCycle: approved.visitCycle, scheduledAt: '2099-03-22T06:00:00.000Z' } }));
    await page.getByRole('button', { name: 'Takibi öne al', exact: true }).click();
    const refresh = page.getByRole('button', { name: 'Takipleri yenile' });
    await refresh.waitFor();
    await capture('conflict');
    await refresh.click();
    await select.click();
    await heading.waitFor();
    assert.equal(await page.locator('#earlier-follow-up').getAttribute('aria-label'), value);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].status, 409);
    before = await ok(send(child));
  }
  await capture('move');
  await page.getByRole('button', { name: 'Takibi öne al', exact: true }).click();
  if (mode === 'phone-390') {
    try {
      const saving = page.getByRole('button', { name: 'Kontrol ediliyor…' });
      await saving.waitFor();
      assert.ok(await saving.isDisabled());
      await capture('pending');
    } finally { release(); }
    const retry = page.getByRole('button', { name: 'Aynı işlemi tekrar dene' });
    await retry.waitFor();
    await capture('retry');
    await retry.click();
  }
  await page.getByRole('heading', { name: 'Takip öne alındı' }).waitFor();
  await capture('receipt');
  assert.equal(await page.getByText(/kabulü kaldırıldı/).count(), reset ? 1 : 0);
  assert.equal(writes.length, ['phone-390', 'phone-320'].includes(mode) ? 2 : 1);
  if (mode === 'phone-390') assert.deepEqual(writes[1], writes[0]);
  if (mode === 'phone-320') {
    assert.notEqual(writes[0].body.clientActionId, writes[1].body.clientActionId);
    assert.equal(writes[0].body.scheduledAt, writes[1].body.scheduledAt);
  }
  const { body, receipt } = writes.at(-1);
  assert.equal(body.expectedVersion, before.version);
  assert.deepEqual(body.expectedVisitCycle, approved.visitCycle);
  assert.equal(body.customerId, customerId);
  assert.equal(receipt.jobCardId, before.id);
  assert.equal(receipt.previousScheduledAt, before.scheduledAt);
  assert.ok(receipt.scheduledAt.endsWith('T11:00:00.000Z'));
  const after = await ok(send(child));
  assert.equal(after.version, before.version + 1);
  assert.equal(after.scheduledAt, receipt.scheduledAt);
  assert.equal(after.status, reset ? 'NEW' : before.status);
  const physical = async () => (await db.query(`SELECT status, version, scheduled_at, accepted_at, accepted_by,
    (SELECT count(*) FROM in_app_notifications WHERE entity_id = $1) AS notifications,
    (SELECT count(*) FROM job_card_activity_logs WHERE job_card_id = $1) AS events
    FROM job_cards WHERE id = $1`, [before.id])).rows[0];
  const moved = await physical();
  assert.equal(moved.status, after.status);
  assert.equal(moved.accepted_by, after.status === 'ACCEPTED' ? staff : null);
  assert.equal(moved.accepted_at !== null, after.status === 'ACCEPTED');
  if (mode === 'desktop') {
    // A late replay must return the original receipt without revoking the new acceptance.
    await ok(send(child + '/accept', 'POST', command(after.version)));
    const accepted = await physical();
    assert.equal(accepted.status, 'ACCEPTED');
    assert.equal(accepted.accepted_by, staff);
    assert.ok(accepted.accepted_at);
    assert.deepEqual(await ok(asViewer(child + '/bring-forward', 'POST', body)), receipt);
    assert.deepEqual(await physical(), accepted);
  }
  const refreshed = await ok(send(list));
  assert.equal(refreshed.total, index + 1);
  assert.deepEqual(refreshed.items.find(item => item.id === before.id).visitCycle, approved.visitCycle);
  return { role: actor.role, ...(mode === 'desktop' && { replayAfterReaccept: 'unchanged' }), statusBefore: before.status, statusAfter: after.status,
    previous: before.scheduledAt, scheduledAt: after.scheduledAt, responses: writes.map(w => w.status),
    versionDelta: after.version - before.version, selectionHeight: bounds.height, overflow: 0 };
}
