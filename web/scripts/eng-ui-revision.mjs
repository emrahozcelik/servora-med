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
  if (mode === 'phone-390') {
    // Lose the committed response, then fail only the canonical read after replay.
    let failedReads = 0;
    await page.route('**/api/job-cards/**', route => {
      const req = route.request();
      if (new URL(req.url()).pathname === path && req.method() === 'GET'
        && writes.length === 3 && failedReads === 0) {
        failedReads++;
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: 'Yeniden kontrole gönder', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').first().fill('Düzeltme tamamlandı.');
    await dialog.getByRole('button', { name: /[Kk]ontrole gönder/ }).click();
    const retry = page.getByRole('button', { name: 'Özgün isteği tekrar dene' }).first();
    await retry.waitFor();
    assert.equal(await comparison.count(), 0);
    const waiting = await ok(send(path));
    assert.equal(waiting.status, 'WAITING_APPROVAL');
    const nextId = (await ok(send(path + '/meeting-details?meetingContractVersion=2'))).history.openSubmissionId;
    assert.ok(nextId && nextId !== sent.meetingSubmissionId);
    await retry.click();
    const receipt = page.locator('[data-job-detail-committed-refresh]');
    await receipt.getByText(/Güncel kayıt henüz yüklenemedi/).waitFor();
    assert.equal(failedReads, 1);
    assert.equal(writes.length, 3);
    assert.equal(writes[1].status, 200);
    assert.deepEqual(writes[1], writes[2]);
    assert.match(await receipt.innerText(), /İş yönetici kontrolüne gönderildi/);
    assert.equal(await page.locator('[data-job-detail-section="revision"]').count(), 0);
    await capture('replay');
    assert.equal(await comparison.count(), 0);
    assert.equal(await retry.count(), 0);
    await receipt.getByRole('button', { name: 'Güncel durumu yenile' }).click();
    await page.getByText('Yönetici kontrolünde', { exact: true }).first().waitFor();
    assert.equal(await comparison.count(), 0);
    assert.equal(writes.length, 3);
    assert.equal((await ok(send(path))).version, waiting.version);
    const nextReason = 'Sunum saatini de ekleyin.';
    const returned = await ok(app.inject({ method: 'POST', url: path + '/request-revision?meetingContractVersion=2',
      headers: { 'x-test-actor': manager }, payload: { ...command(waiting.version),
        meetingSubmissionId: nextId, revisionReason: nextReason } }));
    const nextFrozen = await ok(send(path + '/meeting-submissions/' + nextId));
    assert.notEqual(nextFrozen.resolution.id, frozen.resolution.id);
    const finalSummary = 'Klinik ekibi perşembe 14.00 için sunum istedi.';
    assert.equal(returned.status, 'REVISION_REQUESTED');
    await load();
    await comparison.getByText(nextReason, { exact: true }).waitFor();
    await entry.click();
    assert.equal(await summary.inputValue(), corrected);
    await summary.fill(finalSummary);
    await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
    await toggle.click();
    assert.equal(writes.length, 4);
    assert.equal(writes[3].body.expectedVersion, returned.version);
    assert.deepEqual(await comparison.locator('dd').allTextContents(), [corrected, finalSummary]);
    assert.ok((await comparison.innerText()).includes(nextReason));
    assert.ok(!(await comparison.innerText()).includes(reason));
    assert.deepEqual(await snapshot(), frozen);
    await comparison.evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await capture('next-revision');
    return { comparison: true, heightPx: height, lineEm, changedFields: 1, frozen: true,
      resubmitted: waiting.status, replay: true, failedReads, nextRevision: true };
  }
  const interrupted = mode === 'phone-320' || mode === 'tablet';
  if (mode === 'desktop' || interrupted) {
    // Deny history while the editor is dirty, then control the card recheck separately.
    let releaseRead;
    const cardGate = new Promise(resolve => { releaseRead = resolve; });
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let denied = false;
    const deny = async route => {
      const req = route.request();
      const pathname = new URL(req.url()).pathname;
      if (req.method() !== 'GET') return route.fallback();
      if (pathname === path + '/meeting-submissions/' + sent.meetingSubmissionId) {
        await gate;
        denied = true;
        if (mode === 'phone-320') return route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED' } });
      } else if (!denied || pathname !== path) return route.fallback();
      else if (interrupted) {
        await cardGate;
        if (mode === 'phone-320') return route.abort('internetdisconnected');
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
      }
      return route.fulfill({ status: 404, json: { code: 'JOB_CARD_NOT_FOUND', error: 'İş bulunamadı.' } });
    };
    await page.route('**/api/job-cards/**', deny);
    const historyRead = page.waitForRequest(req => req.url().endsWith('/meeting-submissions/' + sent.meetingSubmissionId));
    await load();
    await historyRead;
    await entry.click();
    await summary.fill('Özel taslak');
    release();
    const checkMasked = async () => {
      assert.equal(await summary.count(), 0);
      assert.equal(await comparison.count(), 0);
      assert.equal(await entry.count(), 0);
      const body = await page.locator('body').innerText();
      for (const text of ['Klinik görüşmesi', 'Anadolu Dental', reason, original, corrected, 'Özel taslak']) {
        assert.ok(!body.includes(text), 'Blocked record remains visible: ' + text);
      }
      assert.equal(writes.length, 1);
    };
    if (interrupted) {
      try {
        await page.getByText('Erişim kontrol ediliyor', { exact: true }).first().waitFor();
        await checkMasked();
        await capture('access-pending');
      } finally { releaseRead(); }
    }
    await page.getByText(interrupted ? 'Erişim doğrulanamadı' : 'İş yüklenemedi', { exact: true }).waitFor();
    await checkMasked();
    await capture(interrupted ? 'access-blocked' : 'access-lost');
    if (mode === 'tablet') {
      const retry = page.getByRole('button', { name: 'Erişimi tekrar kontrol et' });
      await retry.focus();
      await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === path && r.status() === 503),
        page.keyboard.press('Enter'),
      ]);
      await retry.waitFor();
      assert.ok(await retry.evaluate(el => el === document.activeElement));
      await checkMasked();
      await capture('access-retry');
    }
    await page.unroute('**/api/job-cards/**', deny);
    if (interrupted) {
      const retry = page.getByRole('button', { name: 'Erişimi tekrar kontrol et' });
      await retry.focus();
      await page.keyboard.press('Enter');
      await comparison.getByRole('button', { name: 'Karşılaştırmayı tekrar dene' }).click();
      await toggle.click();
      assert.deepEqual(await comparison.locator('dd').allTextContents(), [original, corrected]);
      await entry.click();
      assert.equal(await summary.inputValue(), corrected);
      assert.equal(writes.length, 1);
    }
  }
  const again = await ok(send(submitUrl, 'POST', { ...command(resumed.version), note: 'Düzeltme tamamlandı.' }));
  assert.equal(again.status, 'WAITING_APPROVAL');
  assert.ok(again.meetingSubmissionId);
  assert.notEqual(again.meetingSubmissionId, sent.meetingSubmissionId);
  assert.deepEqual(await snapshot(), frozen);
  await load();
  await page.getByText('Yönetici kontrolünde', { exact: true }).first().waitFor();
  assert.equal(await comparison.count(), 0);
  assert.equal(writes.length, 1);
  return { comparison: true, heightPx: height, lineEm, changedFields: 1, frozen: true, resubmitted: again.status,
    ...(mode === 'desktop' ? { accessLost: true } : {}),
    ...(mode === 'tablet' ? { repeat503Focus: true } : {}),
    ...(interrupted ? { denied: mode === 'phone-320' ? 401 : 404,
      recheck: mode === 'phone-320' ? 'offline' : 503, masked: true, recovered: true } : {}) };
}
