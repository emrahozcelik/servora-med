// ENG_UI_MANAGER=1 via eng-ui-a.mjs. Real V2 HTTP routes and a disposable PG17 ledger.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkDecision({ page, url, mode, app, manager, send, path, patchUrl, capture, writes }) {
  const ok = async request => {
    const response = await request;
    assert.equal(response.statusCode, 200, response.body.slice(0, 500));
    return response.json();
  };
  const command = expectedVersion => ({ expectedVersion, clientActionId: randomUUID() });
  const end = mode === 'desktop' || mode === 'tablet';
  const proposal = mode === 'phone-320' || mode === 'reduced-motion';
  const original = 'Klinik ekibiyle görüşüldü.';
  const saved = await ok(send(patchUrl, 'PATCH', { ...command(3), meetingSummary: original,
    meetingAt: new Date(Date.now() - 3600000).toISOString(), draft: { occurrence: 'HELD',
      typedOutcome: 'INTERESTED', followUpIntent: end ? 'REQUEST_ROUTINE_END'
        : proposal ? 'CONFIRM_ROUTINE_PLAN' : 'NO_ADDITIONAL_FOLLOW_UP',
      ...(end && { endRequestReason: 'Klinik kapanıyor.' }) } }));
  const confirmed = saved.draftReadiness.preview?.confirmation ? await ok(send(patchUrl, 'PATCH', {
    ...command(saved.jobCardVersion), draft: { confirmEffect: saved.draftReadiness.preview.confirmation } })) : saved;
  const sent = await ok(send(path + '/submit-for-approval?meetingContractVersion=2', 'POST',
    { ...command(confirmed.jobCardVersion), note: 'İlk gönderim' }));
  const read = path + '/meeting-details?meetingContractVersion=2';
  assert.equal((await ok(send(read))).managerReview, undefined);
  const review = (await ok(app.inject({ url: read, headers: { 'x-test-actor': manager } }))).managerReview;
  assert.equal(review.submission.id, sent.meetingSubmissionId);
  assert.equal(review.submission.meetingSummary, original);
  assert.equal(review.targetDays, end ? 7 : 14);
  assert.equal(!!review.currentProposal, proposal);
  await page.goto(url);
  if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  if (mode === 'revision') {
    await page.getByRole('button', { name: 'Düzeltme için personele geri gönder' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText(original, { exact: true }).first().waitFor();
    assert.equal(await dialog.getByRole('radio').count(), 0);
    const reason = 'Görüşülen kişiyi açıklayın.';
    await dialog.getByRole('textbox').first().fill(reason);
    await capture('revision');
    await dialog.getByRole('button', { name: 'Düzeltme için geri gönder' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(writes.length, 1);
    const [revision] = writes;
    assert.equal(new URL(revision.url, url).searchParams.get('meetingContractVersion'), '2');
    assert.equal(revision.body.revisionReason, reason);
    assert.equal(revision.body.meetingSubmissionId, sent.meetingSubmissionId);
    assert.equal(revision.body.meetingDecision, undefined);
    assert.equal(revision.body.expectedVisitCycle, undefined);
    assert.equal(revision.result.status, 'REVISION_REQUESTED');
    return { decision: 'REVISION', responses: [revision.status] };
  }
  await page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByText(original, { exact: true }).first().waitFor();
  assert.equal(await modal.locator('input[type=radio]:checked').count(), 0);
  if (mode === 'one-off') {
    assert.equal(await modal.getByRole('radio').count(), 0);
    assert.ok(await modal.getByRole('button', { name: 'Takipsiz tamamla' }).isEnabled());
    assert.equal(writes.length, 0);
  } else assert.ok(await modal.getByRole('button', { name: 'Kararı onayla' }).isDisabled());
  const choices = modal.locator('.meeting-decision fieldset > label');
  if (await choices.count() > 1) {
    const gap = await choices.evaluateAll(labels => labels[1].getBoundingClientRect().top - labels[0].getBoundingClientRect().bottom);
    assert.ok(gap >= 8, 'Decision target gap: ' + gap);
  }
  await capture('review');
  const close = mode === 'desktop';
  const manual = mode === 'manual';
  const oneOff = mode === 'one-off';
  const label = manual ? 'Farklı tarihle onayla' : oneOff ? 'Takipsiz tamamla' : close ? 'Sonlandırmayı onayla' : end ? 'Talebi reddet ve rutin planı sürdür'
    : proposal ? 'İncelenen öneriyle onayla' : 'Rutin planla onayla';
  if (!oneOff) await modal.getByRole('radio', { name: label }).check();
  if (manual) {
    const confirm = modal.getByRole('button', { name: label, exact: true });
    assert.ok(await confirm.isDisabled());
    const field = modal.locator('#manager-visit');
    await field.fill('2099-03-09T10:00');
    await confirm.click();
    await modal.getByText(/Farklı bir saat seçin veya/).waitFor();
    assert.equal(writes[0].status, 409);
    assert.equal((await ok(send(read))).history.openSubmissionId, sent.meetingSubmissionId);
    await field.fill('2099-03-10T10:00');
  }
  await modal.getByText('Onaylarsanız').scrollIntoViewIfNeeded();
  await capture('effect');
  await modal.getByRole('button', { name: label, exact: true }).click();
  if (mode === 'phone-390') await modal.getByRole('button', { name: 'Aynı işlemi tekrar dene' }).click();
  await modal.waitFor({ state: 'hidden' });
  assert.equal(writes.length, mode === 'phone-390' || manual ? 2 : 1);
  const first = writes[manual ? 1 : 0];
  if (manual) assert.notEqual(first.body.clientActionId, writes[0].body.clientActionId);
  const request = new URL(first.url, url);
  assert.equal(request.pathname, path + '/approve');
  assert.equal(request.searchParams.get('meetingContractVersion'), '2');
  assert.equal(first.body.meetingContractVersion, undefined);
  assert.equal(first.body.meetingSubmissionId, sent.meetingSubmissionId);
  assert.equal(first.body.expectedVersion, sent.version);
  assert.equal(first.body.meetingDecision, manual ? 'ROUTINE_CONTINUE_RESCHEDULED'
    : oneOff ? 'NON_ROUTINE_NO_FOLLOW_UP' : close ? 'ROUTINE_END_ACCEPTED' : end ? 'ROUTINE_END_REJECTED' : 'ROUTINE_CONTINUE');
  assert.equal(first.body.followUp?.scheduledAt, manual ? '2099-03-10T07:00:00.000Z' : review.currentProposal?.proposedAt);
  assert.equal(first.status, 200);
  assert.equal(first.result.status, 'COMPLETED');
  assert.equal(!!first.result.followUpJobCardId, !close && !oneOff);
  if (mode === 'phone-390') assert.deepEqual(writes[1], first);
  const after = await ok(send(read));
  assert.equal(after.managerReview, undefined);
  assert.equal(after.approvedPlan.decision, first.body.meetingDecision);
  assert.equal(after.approvedPlan.managerAdjusted, manual);
  if (manual || proposal) assert.equal(after.approvedPlan.scheduledAt, first.body.followUp.scheduledAt);
  if (oneOff) await page.reload();
  const resultPlan = page.locator('.meeting-result-preview');
  await resultPlan.getByText(close ? 'Rutin ziyaret döngüsü sonlandırıldı.' : oneOff ? 'Görüşme takipsiz tamamlandı.'
    : /^Planlanan ziyaret ·/).first().waitFor();
  let reschedule;
  if (manual) {
    // Move the actual child through the ordinary command. Reopen the parent
    // so a stale in-memory plan cannot satisfy the historical assertion.
    const childPath = '/api/job-cards/' + first.result.followUpJobCardId;
    const child = await ok(send(childPath));
    const originalTime = first.body.followUp.scheduledAt;
    const earlier = '2099-03-10T06:00:00.000Z';
    assert.equal(child.scheduledAt, originalTime);
    const moved = await ok(send(childPath + '/bring-forward', 'POST', {
      ...command(child.version), customerId: child.customerId, type: child.type,
      engagementKind: child.engagementKind, expectedVisitCycle: first.result.visitCycle, scheduledAt: earlier,
    }));
    assert.equal(moved.previousScheduledAt, originalTime);
    assert.equal((await ok(send(childPath))).scheduledAt, earlier);
    assert.deepEqual((await ok(send(read))).approvedPlan, after.approvedPlan);
    const reread = page.waitForResponse(response => {
      const endpoint = new URL(response.url());
      return endpoint.pathname === path + '/meeting-details' && endpoint.searchParams.get('meetingContractVersion') === '2';
    });
    await page.reload();
    const reloaded = await (await reread).json();
    assert.deepEqual(reloaded.approvedPlan, after.approvedPlan);
    const line = resultPlan.getByText(/^Planlanan ziyaret ·/);
    await line.waitFor();
    const display = await line.innerText();
    assert.match(display, /10 Mar 2099 10:00/);
    assert.doesNotMatch(display, /09:00/);
    const row = page.locator('.follow-up-child-row');
    await row.waitFor();
    assert.equal(await row.locator('a').getAttribute('href'), '/jobs/' + child.id);
    assert.match(await row.innerText(), /10 Mar 2099 09:00/);
    reschedule = { childMovedTo: moved.scheduledAt, approvedAfterReload: reloaded.approvedPlan.scheduledAt };
  }
  if (manual || oneOff || close) {
    await resultPlan.scrollIntoViewIfNeeded();
    await capture('approved');
  }
  return { decision: first.body.meetingDecision, responses: writes.map(w => w.status), reschedule };
}
