// Run with ENG_UI_REVISION=1 via eng-ui-a.mjs and its disposable PG17 fixture.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function checkRevision({ page, url, mode, app, manager, send, path, patchUrl, capture, writes }) {
  const original = 'Klinik ekibiyle görüşüldü.';
  const corrected = 'Klinik ekibi perşembe günü ürün sunumu istedi.';
  const reason = 'Ekibin talebini ve uygun günü özete ekleyin.';
  const ok = async request => {
    const response = await request;
    assert.equal(response.statusCode, 200, response.body);
    return response.json();
  };
  const command = expectedVersion => ({ expectedVersion, clientActionId: randomUUID() });
  const saved = await ok(send(patchUrl, 'PATCH', { ...command(3), meetingSummary: original,
    meetingAt: new Date(Date.now() - 3600000).toISOString(), draft: { occurrence: 'HELD',
      typedOutcome: 'INTERESTED', followUpIntent: 'CONFIRM_ROUTINE_PLAN' } }));
  const confirmed = await ok(send(patchUrl, 'PATCH', { ...command(saved.jobCardVersion),
    draft: { confirmEffect: saved.draftReadiness.preview.confirmation } }));
  const submitUrl = path + '/submit-for-approval?meetingContractVersion=2';
  const sent = await ok(send(submitUrl, 'POST', { ...command(confirmed.jobCardVersion), note: 'İlk gönderim' }));
  const revised = await ok(app.inject({ method: 'POST', url: path + '/request-revision?meetingContractVersion=2',
    headers: { 'x-test-actor': manager }, payload: { ...command(sent.version),
      meetingSubmissionId: sent.meetingSubmissionId, revisionReason: reason } }));
  assert.equal(revised.status, 'REVISION_REQUESTED');
  const snapshot = () => ok(send(path + '/meeting-submissions/' + sent.meetingSubmissionId));
  const frozen = await snapshot();
  assert.equal(frozen.resolution.resolutionKind, 'REQUEST_REVISION');
  const load = async () => {
    await page.goto(url);
    if (mode === 'text-200') await page.addStyleTag({ content: 'html {font-size:200%!important}' });
  };
  const baseline = Boolean(process.env.ENG_UI_BASELINE);
  const comparison = page.locator('.meeting-revision');
  const entry = page.locator('.meeting-summary-header button');
  await load();
  await entry.waitFor();
  if (!baseline) await comparison.getByText('Görüşme bilgileri son gönderimle aynı.').waitFor();
  await entry.click();
  const summary = page.locator('#meeting-summary');
  assert.equal(await summary.inputValue(), original);
  if (!baseline) await page.locator('.meeting-revision-request').getByText(/Ekibin talebini/).waitFor();
  if (!baseline) await capture('editor');
  await summary.fill(corrected);
  await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
  await page.locator('.meeting-result-facts').getByText(corrected, { exact: true }).first().waitFor();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].status, 200);
  assert.deepEqual(await snapshot(), frozen);
  if (baseline) {
    assert.equal(await comparison.count(), 0);
    await entry.scrollIntoViewIfNeeded();
    await capture('before');
    return { comparison: false };
  }
  const toggle = comparison.locator('summary');
  await toggle.waitFor();
  assert.ok((await toggle.innerText()).includes('Görüşme özeti'));
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await comparison.locator('dd').allTextContents(), [original, corrected]);
  const height = (await toggle.boundingBox()).height;
  assert.ok(height >= 44);
  const lineEm = await toggle.evaluate(el => el.clientWidth / parseFloat(getComputedStyle(el).fontSize));
  if (mode === 'text-200') assert.ok(await toggle.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 32));
  assert.ok(lineEm >= 12, 'Revision text squeezed by the work rail: ' + lineEm);
  await comparison.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await capture('changes');
  const card = await ok(send(path));
  const resumed = await ok(send(path + '/resume', 'POST', command(card.version)));
  await load();
  await toggle.waitFor();
  await toggle.click();
  assert.deepEqual(await comparison.locator('dd').allTextContents(), [original, corrected]);
  const again = await ok(send(submitUrl, 'POST', { ...command(resumed.version), note: 'Düzeltme tamamlandı.' }));
  assert.equal(again.status, 'WAITING_APPROVAL');
  assert.ok(again.meetingSubmissionId);
  assert.notEqual(again.meetingSubmissionId, sent.meetingSubmissionId);
  assert.deepEqual(await snapshot(), frozen);
  await load();
  await page.getByText('Yönetici kontrolünde', { exact: true }).first().waitFor();
  assert.equal(await comparison.count(), 0);
  assert.equal(writes.length, 1);
  return { comparison: true, heightPx: height, lineEm, changedFields: 1, frozen: true, resubmitted: again.status };
}
