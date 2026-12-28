// ENG_UI_CUSTOMER_PLANS=1. Reuse the approval, live follow-up reader and move
// routes from eng-ui-plans. Only the surrounding CRM shell uses fixtures.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkCustomerPlans({ page, url, mode, db, user, actor, capture, customerId,
  before, asViewer, writes, release, reset, approved, index, ok, child }) {
  const endpoint = '/api/job-cards/customers/' + customerId + '/routine-start';
  const management = actor.role !== 'STAFF';
  const starts = [];
  let reviews = 0;
  await page.route('**' + endpoint, async route => {
    const req = route.request();
    const result = await asViewer(endpoint, req.method(), req.postDataJSON() ?? undefined);
    if (req.method() === 'POST') starts.push(result.json());
    else reviews++;
    return route.fulfill({ status: result.statusCode, json: result.json() });
  });
  await page.route('**/api/staff?*', route => route.fulfill({ json: [{
    id: user.id, user: { ...user, lastLoginAt: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
    counters: { open: 2, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  }] }));
  await page.route('**/operational-summary?*', route => route.fulfill({ json: { latestInteraction: null,
    nextPlannedWork: null, pendingReview: { waitingApprovalCount: 0, revisionRequestedCount: 0 },
    latestMeetingOutcome: null, followUp: null } }));
  const cards = async () => (await db.query('SELECT id, version, scheduled_at, status, accepted_by, accepted_at FROM job_cards WHERE customer_id=$1 ORDER BY id', [customerId])).rows;
  const members = async () => (await db.query('SELECT * FROM visit_cycle_members WHERE cycle_id=$1 ORDER BY position',
    [approved.visitCycle.id])).rows;
  const chain = await members();
  assert.equal(chain.length, 2);
  assert.equal(chain[1].job_card_id, before.id);
  await page.goto(new URL('/customers/' + customerId, url).href);
  if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  const panel = page.locator('.routine-start');
  if (management) await panel.getByRole('button', { name: 'Planları incele' }).click();
  const row = panel.locator('li').filter({ has: page.locator('a[href="/jobs/' + before.id + '"]') });
  const choose = row.getByRole('button', { name: /Bu takibi öne al/ });
  await choose.waitFor();
  // The desktop case adds a separate root. It is visible to managers in
  // later cases but must never be offered as a movable follow-up.
  const extraRoot = management && index > 3 ? 1 : 0;
  assert.equal(await panel.locator('li').count(), index + 1 + extraRoot);
  assert.equal(await panel.getByRole('button', { name: /Bu takibi öne al/ }).count(), index + 1);
  assert.ok((await row.innerText()).includes(user.name));
  assert.match(await row.innerText(), /İmplant/);
  assert.doesNotMatch(await panel.innerText(), /[0-9a-f]{8}-[0-9a-f]{4}-|Sürüm/);
  const create = panel.getByRole('button', { name: 'Yeni ziyaret oluştur' });
  assert.equal(await create.count(), management ? 1 : 0);
  await choose.scrollIntoViewIfNeeded();
  await capture('choices');
  const actionGap = await choose.evaluate(button => button.getBoundingClientRect().top
    - button.previousElementSibling.getBoundingClientRect().bottom);
  assert.ok(actionGap >= 8, 'Follow-up details to action gap: ' + actionGap);
  assert.ok((await choose.boundingBox()).height >= 44);
  await choose.focus();
  await page.keyboard.press('Enter');
  const heading = panel.getByRole('heading', { name: 'Takibi öne al' });
  await heading.waitFor();
  assert.ok(await heading.evaluate(el => document.activeElement === el));
  assert.equal(await panel.getByText(/işi yeniden kabul etmeli/).count(), reset ? 1 : 0);
  const time = panel.locator('#earlier-follow-up');
  if (await time.evaluate(el => el.tagName === 'BUTTON')) {
    await time.click();
    const picker = page.locator('.wheel-sheet');
    await picker.getByRole('spinbutton', { name: 'Gün' }).press('ArrowUp');
    await picker.getByRole('button', { name: 'Tamam' }).click();
  } else await time.fill('2099-02-' + (25 - index * 2) + 'T11:00');
  const submit = panel.getByRole('button', { name: 'Takibi öne al', exact: true });
  await submit.scrollIntoViewIfNeeded();
  await capture('move');
  const fieldGap = await panel.locator('#move-heading + .field-group').evaluate(group =>
    group.nextElementSibling.getBoundingClientRect().top - group.getBoundingClientRect().bottom);
  assert.ok(fieldGap >= 12, 'Move form field gap: ' + fieldGap);
  if (mode === 'phone-320') {
    const value = await time.getAttribute('aria-label');
    await ok(asViewer(child + '/bring-forward', 'POST', { clientActionId: randomUUID(), customerId,
      expectedVersion: before.version, expectedVisitCycle: approved.visitCycle, type: 'SALES_MEETING',
      engagementKind: 'FOLLOW_UP', scheduledAt: '2099-03-22T06:00:00.000Z' }));
    await submit.click();
    await panel.getByRole('button', { name: 'Takipleri yenile' }).click();
    await choose.click();
    assert.equal(await time.getAttribute('aria-label'), value);
    assert.equal(writes[0].status, 409);
  }
  const prior = await cards();
  const current = prior.find(card => card.id === before.id);
  await submit.click();
  if (mode === 'phone-390') {
    try {
      await panel.getByRole('button', { name: 'Kontrol ediliyor…' }).waitFor();
    } finally { release(); }
    await panel.getByRole('button', { name: 'Aynı işlemi tekrar dene' }).click();
  }
  await panel.getByRole('heading', { name: 'Takip öne alındı' }).waitFor();
  if (mode === 'phone-390') assert.deepEqual(writes[0], writes[1]);
  await capture('moved');
  assert.equal(starts.length, 0);
  assert.equal(writes.length, ['phone-320', 'phone-390'].includes(mode) ? 2 : 1);
  const { receipt, body } = writes.at(-1);
  assert.equal(receipt.jobCardId, before.id);
  assert.deepEqual(body.expectedVisitCycle, approved.visitCycle);
  assert.deepEqual(receipt.visitCycle, approved.visitCycle);
  assert.equal(receipt.previousScheduledAt, current.scheduled_at.toISOString());
  const moved = await cards();
  assert.deepEqual(moved, prior.map(card => card.id === before.id ? { ...card,
    version: current.version + 1, scheduled_at: new Date(body.scheduledAt),
    ...(reset && { status: 'NEW', accepted_at: null, accepted_by: null }) } : card));
  assert.ok(Date.parse(body.scheduledAt) < current.scheduled_at.getTime());
  assert.deepEqual(await members(), chain);
  if (!management) assert.equal(reviews, 0);
  if (mode === 'desktop') {
    await panel.getByRole('button', { name: 'Planlamaya devam et' }).click();
    await create.click();
    await panel.locator('#routine-purpose').fill('Yeni cihaz eğitimi');
    await panel.locator('#routine-assignedTo').selectOption(user.id);
    await panel.locator('#routine-time').fill('2099-05-08T11:00');
    await panel.getByRole('button', { name: 'Yeni ziyareti planla' }).click();
    await panel.getByRole('link', { name: 'İlk ziyareti görüntüle' }).waitFor();
    assert.equal(starts.length, 1);
    assert.equal(starts[0].source, 'ROUTINE_ROOT');
    const final = await cards();
    assert.equal(final.length, moved.length + 1);
    assert.deepEqual(final.filter(card => card.id !== starts[0].jobCardId), moved);
    assert.deepEqual(await members(), chain);
    await capture('separate');
  }
  return { role: actor.role, openFollowUps: index + 1, source: 'ACTIVE_MEMBER',
    responses: writes.map(w => w.status), acceptanceReset: reset, sameCard: true,
    sameCycle: true, moveCardDelta: 0, separateRoots: starts.length, overflow: 0 };
}
