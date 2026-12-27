// ENG_UI_PLANS=1 via eng-ui-a.mjs. Approve a real routine, then move its child as the assigned staff member.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkPlans({ page, url, mode, app, staff, manager, send, path, patchUrl, capture,
  writes, customerId, index }) {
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
  const before = await ok(send(child));
  const list = '/api/job-cards/customers/' + customerId + '/follow-up-plans';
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
    const response = await send(pathname + search, req.method(), body);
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
  await page.goto(new URL('/jobs/new-meeting?customerId=' + customerId, url).href);
  if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  const row = page.locator('.meeting-follow-ups li').filter({ has: page.locator('a[href="/jobs/' + before.id + '"]') });
  const select = row.getByRole('button', { name: /Bu takibi öne al/ });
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
  await page.locator('.schedule-quick-chip').filter({ hasText: /14:00/ }).first().click();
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
  await capture('move');
  await page.getByRole('button', { name: 'Takibi öne al', exact: true }).click();
  if (mode === 'phone-390') {
    try {
      const saving = page.getByRole('button', { name: 'Kontrol ediliyor…' });
      await saving.waitFor();
      assert.ok(await saving.isDisabled());
      await capture('pending');
    } finally { release(); }
    const retry = page.getByRole('button', { name: 'Özgün isteği tekrar dene' });
    await retry.waitFor();
    await capture('retry');
    await retry.click();
  }
  await page.getByRole('heading', { name: 'Takip öne alındı' }).waitFor();
  await capture('receipt');
  assert.equal(writes.length, mode === 'phone-390' ? 2 : 1);
  if (writes.length === 2) assert.deepEqual(writes[1], writes[0]);
  const { body, receipt } = writes[0];
  assert.equal(body.expectedVersion, before.version);
  assert.deepEqual(body.expectedVisitCycle, approved.visitCycle);
  assert.equal(body.customerId, customerId);
  assert.equal(receipt.jobCardId, before.id);
  assert.equal(receipt.previousScheduledAt, before.scheduledAt);
  assert.ok(receipt.scheduledAt.endsWith('T11:00:00.000Z'));
  const after = await ok(send(child));
  assert.equal(after.version, before.version + 1);
  assert.equal(after.scheduledAt, receipt.scheduledAt);
  assert.equal(after.status, before.status);
  const refreshed = await ok(send(list));
  assert.equal(refreshed.total, index + 1);
  assert.deepEqual(refreshed.items.find(item => item.id === before.id).visitCycle, approved.visitCycle);
  return { previous: before.scheduledAt, scheduledAt: after.scheduledAt, responses: writes.map(w => w.status),
    versionDelta: after.version - before.version, selectionHeight: bounds.height, overflow: 0 };
}
