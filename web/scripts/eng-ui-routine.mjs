// ENG_UI_ROUTINE=1 via eng-ui-a.mjs. The job routes and database are real.
import assert from 'node:assert/strict';

export async function checkRoutine({ page, url, mode, app, db, user, actor, capture, customerId, index }) {
  const endpoint = '/api/job-cards/customers/' + customerId + '/routine-start';
  const send = payload => app.inject({ url: endpoint, method: payload ? 'POST' : 'GET',
    headers: { 'x-test-actor': actor.id }, payload });
  const read = async () => {
    const result = await send();
    assert.equal(result.statusCode, 200, result.body.slice(0, 300));
    return result.json();
  };
  const initial = await read();
  assert.equal(initial.routineStartVersion, 2);
  assert.equal(initial.hasLegacyHistory, true);
  assert.deepEqual(initial.plans.map(p => p.source).sort(), ['NON_ROUTINE', 'UNKNOWN_LEGACY']);
  const writes = [];
  const previous = mode === 'tablet' && (await db.query(
    `INSERT INTO users(organization_id,name,email,password_hash,role)
     VALUES ($1,'Eski Sorumlu','previous@eng.invalid','synthetic','STAFF') RETURNING id`, [user.organizationId])).rows[0];
  const profile = person => ({
    id: person.id, user: { ...person, lastLoginAt: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
    counters: { open: 2, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  });
  await page.route('**/api/staff?*', async route => {
    const json = [profile(user)];
    if (previous && (await db.query('SELECT is_active FROM users WHERE id=$1', [previous.id])).rows[0].is_active)
      json.push(profile({ ...user, id: previous.id, name: 'Eski Sorumlu' }));
    return route.fulfill({ json });
  });
  await page.route('**/customers/*/jobs?*', async route => {
    const items = (await read()).plans.map(plan => ({ ...plan, priority: 'normal', dueDate: null,
      createdAt: '2026-12-01', updatedAt: '2026-12-01', completedAt: null, childCount: null,
      assignee: { id: user.id, name: user.name }, customer: { id: customerId, name: 'Anadolu Dental' },
      contact: null, followUp: null }));
    return route.fulfill({ json: { items, total: items.length, limit: 20, offset: 0 } });
  });
  await page.route('**/operational-summary?*', route => route.fulfill({ json: { latestInteraction: null,
    nextPlannedWork: null, pendingReview: { waitingApprovalCount: 0, revisionRequestedCount: 0 },
    latestMeetingOutcome: null, followUp: null } }));
  await page.route('**' + endpoint, async route => {
    const body = route.request().postDataJSON() ?? undefined;
    const result = await send(body);
    if (body) {
      writes.push({ body, status: result.statusCode, response: result.json() });
      if (mode === 'phone-390' && writes.length === 1 && result.statusCode === 200) return route.abort('connectionfailed');
    }
    return route.fulfill({ status: result.statusCode, json: result.json() });
  });
  await page.clock.setFixedTime(new Date('2099-02-' + (10 + index) + 'T07:00:00Z'));
  await page.goto(new URL('/customers/' + customerId, url).href);
  if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  const panel = page.locator('.routine-start');
  const enter = panel.getByRole('button', { name: /Planları incele/ });
  await enter.waitFor();
  if (mode === 'desktop') { await enter.focus(); await page.keyboard.press('Enter'); }
  else await enter.click();
  const form = panel.locator('form');
  await form.waitFor();
  assert.ok(await panel.locator('h2').evaluate(el => el === document.activeElement));
  assert.equal(await panel.locator('li').count(), 2);
  assert.match(await panel.innerText(), /Tek seferlik görüşme/);
  for (const plan of initial.plans) {
    const row = panel.locator('li').filter({ has: page.locator('a[href="/jobs/' + plan.id + '"]') });
    assert.equal((await row.innerText()).includes('Rutin bağlantısı belirsiz'), plan.source === 'UNKNOWN_LEGACY');
  }
  assert.equal((await panel.innerText()).match(/rutin bağlantısı belirsiz/gi)?.length, 1);
  await panel.locator('h2').evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await capture('review');
  await form.getByLabel('Yeni ziyaretin amacı').fill('Yeni cihaz eğitimi');
  assert.equal(await form.locator('textarea, input[type=checkbox]').count(), 0);
  assert.match(await panel.innerText(), /Mevcut görüşme planları korunacak/);
  await form.getByRole('combobox').selectOption(previous ? previous.id : user.id);
  const time = form.locator('#routine-time');
  if (await time.evaluate(el => el.tagName === 'BUTTON')) {
    await time.click();
    const picker = page.locator('.wheel-sheet');
    await picker.getByRole('spinbutton', { name: 'Gün' }).press('ArrowUp');
    if (mode === 'phone-390') await capture('wheel');
    await picker.getByRole('button', { name: 'Tamam' }).click();
  } else await time.fill('2099-02-' + (11 + index) + 'T10:00');
  const submit = form.getByRole('button', { name: 'Yeni ziyareti planla' });
  if (mode === 'phone-320') {
    await db.query("UPDATE job_cards SET title='Güncel görüşme',version=version+1 WHERE customer_id=$1 AND status='NEW'", [customerId]);
    await submit.click();
    const refresh = form.getByRole('button', { name: 'Planları yenile' });
    await refresh.waitFor();
    await capture('conflict');
    await refresh.click();
    await panel.getByText('Güncel görüşme', { exact: true }).waitFor();
    assert.equal(await form.getByLabel('Yeni ziyaretin amacı').inputValue(), 'Yeni cihaz eğitimi');
  }
  await submit.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const height = (await submit.boundingBox()).height;
  assert.ok(height >= 44);
  await capture('ready-to-plan');
  if (previous) await db.query('UPDATE users SET is_active=false WHERE id=$1', [previous.id]);
  await submit.click();
  if (previous) {
    await form.locator('#routine-issue').waitFor();
    assert.equal(writes[0].status, 403);
    assert.equal(writes[0].body.assignedTo, previous.id);
    assert.equal(await form.getByRole('combobox').inputValue(), '');
    assert.equal(await form.locator('option[value="' + previous.id + '"]').count(), 0);
    assert.equal(writes.length, 1);
    await form.getByRole('combobox').selectOption(user.id);
    await submit.click();
  }
  if (mode === 'phone-390') {
    const retry = form.getByRole('button', { name: 'Aynı işlemi tekrar dene' });
    await retry.waitFor();
    await capture('retry');
    const errorGap = await form.locator('#routine-issue').evaluate(error =>
      error.getBoundingClientRect().top - error.previousElementSibling.getBoundingClientRect().bottom);
    assert.ok(errorGap >= 12, 'Visit fields to error gap: ' + errorGap);
    await form.getByRole('button', { name: 'Kapat', exact: true }).click();
    assert.equal(await form.count(), 0);
    await panel.getByRole('button', { name: 'Oluşturma sonucunu incele' }).click();
    assert.equal(writes.length, 1);
    assert.ok(await form.getByRole('combobox').isDisabled());
    await retry.click();
  }
  const receipt = panel.getByRole('link', { name: 'İlk ziyareti görüntüle' });
  await receipt.waitFor();
  await page.getByText('Yeni cihaz eğitimi', { exact: true }).first().waitFor();
  assert.ok((await panel.innerText()).includes('İlk sorumlu · ' + user.name));
  for (const { body } of writes) {
    assert.equal(body.commandVersion, 2);
    assert.ok(!('reason' in body || 'confirmIndependent' in body));
  }
  await capture('receipt');
  assert.deepEqual(writes.map(w => w.status), mode === 'phone-320' ? [409, 200] : mode === 'phone-390' ? [200, 200] : previous ? [403, 200] : [200]);
  if (previous) {
    const [first, next] = writes.map(write => write.body);
    assert.notEqual(first.clientActionId, next.clientActionId);
    assert.deepEqual(next, { ...first, clientActionId: next.clientActionId, assignedTo: user.id });
  }
  if (mode === 'phone-390') assert.deepEqual(writes[1], writes[0]);
  if (mode === 'phone-320') {
    assert.notEqual(writes[0].body.clientActionId, writes[1].body.clientActionId);
    assert.notEqual(writes[0].body.reviewId, writes[1].body.reviewId);
    assert.equal(writes[0].body.scheduledAt, writes[1].body.scheduledAt);
  }
  const final = await read();
  for (const old of initial.plans) {
    const expected = mode === 'phone-320' && old.status === 'NEW'
      ? { ...old, title: 'Güncel görüşme', version: old.version + 1 } : old;
    assert.deepEqual(final.plans.find(p => p.id === old.id), expected);
  }
  const root = final.plans.find(p => p.source === 'ROUTINE_ROOT');
  assert.equal(final.plans.length, 3);
  assert.equal(root.id, writes.at(-1).response.jobCardId);
  assert.equal(await receipt.getAttribute('href'), '/jobs/' + root.id);
  assert.equal(root.visitCycle, null);
  assert.equal(root.sourceJobCardId, null);
  assert.equal(root.assignedTo, user.id);
  assert.equal(root.purpose, 'Yeni cihaz eğitimi');
  assert.equal(root.scheduledAt, '2099-02-' + (11 + index) + 'T07:00:00.000Z');
  assert.equal(root.scheduledEndsAt, '2099-02-' + (11 + index) + 'T08:00:00.000Z');
  assert.equal((await db.query('SELECT count(*)::int n FROM visit_cycles WHERE customer_id=$1', [customerId])).rows[0].n, 0);
  return { role: actor.role, statuses: writes.map(w => w.status), openBefore: 2, openAfter: 3,
    roots: 1, cycles: 0, submitHeight: height, overflow: 0 };
}
