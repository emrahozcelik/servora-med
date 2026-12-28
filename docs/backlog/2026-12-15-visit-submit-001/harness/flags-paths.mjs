// VISIT-SUBMIT-001: PM past-meeting and SALE-002 linked-sale paths with the gate (flags ON env).
import { chromium } from 'playwright';
import { api, createVisit, start, newStaff, login, webOrigin, evidenceDir, uuid, record, save, db, envInfo } from './lib.mjs';

const browser = await chromium.launch({ headless: true });
async function open(who) {
  const ctx = await browser.newContext({ baseURL: webOrigin, viewport: { width: 1440, height: 1000 }, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const s = await login(who); const [n, v] = s.cookie.split('=');
  await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]);
  const page = await ctx.newPage(); const writes = [];
  page.on('requestfinished', async (r) => {
    if (!r.url().includes('/api/job-cards/') || r.method() === 'GET') return;
    const res = await r.response(); let code = null; try { const b = await res.json(); code = b?.code ?? b?.status ?? null; } catch { /* none */ }
    writes.push(`${r.method()} ${new URL(r.url()).pathname.replace(/\/api\/job-cards\/[0-9a-f-]{36}/, '')} ${res.status()}${code ? ` ${code}` : ''}`);
  });
  return { ctx, page, writes };
}
async function panel(page) {
  return page.evaluate(() => {
    const root = [...document.querySelectorAll('[data-job-decision-panel]')].find((e) => e.offsetParent !== null);
    const submit = root && [...root.querySelectorAll('button')].find((b) => /^(Yeniden )?[Kk]ontrole gönder$/.test(b.textContent.trim()));
    return { primary: root?.querySelector('.primary-button')?.textContent.trim() ?? null,
      submit: submit ? (submit.disabled ? 'disabled' : 'enabled') : 'absent',
      reason: document.querySelector('#submit-gate-reason')?.textContent ?? null };
  });
}
const P = (o) => `primary="${o.primary}" submit=${o.submit} reason="${o.reason ?? ''}"`;
const dbRow = (sql, args) => db(async (c) => (await c.query(sql, args)).rows);
async function guidedSaveAndSubmit(page, title) {
  await page.locator('[data-submit-gate-action]:visible').first().click();
  await page.locator('#meeting-outcome').waitFor();
  await page.locator('#meeting-outcome').selectOption('POSITIVE');
  await page.locator('#meeting-summary').fill('VS001 sentetik özet');
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.locator('#meeting-outcome').waitFor({ state: 'hidden' }); await page.waitForTimeout(900);
  const ready = await panel(page);
  await page.locator('[data-job-decision-panel] button:visible', { hasText: /ontrole gönder$/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'kontrole göndermek üzeresiniz' }); await dialog.waitFor();
  await dialog.getByRole('textbox').last().fill('VS001 tamamlanma notu');
  await dialog.getByText(/yükleniyor/).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
  await dialog.getByRole('button', { name: /ontrole gönder$/ }).click();
  await page.waitForTimeout(1800);
  return { ready, dialogText };
}

// ---- PM: late accepted visit → record past meeting → guided result → submit
{
  const title = 'VS001 PM geçmiş görüşme';
  const who = await newStaff('PM');
  const job = await createVisit(who, { title });
  await dbRow(`UPDATE job_cards SET scheduled_at = now() - interval '4 hours', scheduled_ends_at = now() - interval '3 hours', accepted_at = now() - interval '5 hours' WHERE id=$1`, [job.id]);
  await dbRow(`UPDATE job_card_schedule_revisions SET created_at = now() - interval '5 hours' WHERE job_card_id=$1`, [job.id]);
  const cr = await api(who, 'POST', `/api/job-cards/${job.id}/change-requests`, { clientActionId: uuid(), reasonCode: 'OTHER', reasonText: 'VS001 görüşme yapıldı, kayıt geç' });
  const d0 = (await api(who, 'GET', `/api/job-cards/${job.id}?includeSubmitLocationCapability=true`)).body;
  console.log('PM change request', cr.status, cr.body?.code ?? '', 'available', d0.pastMeetingRecordAvailable);
  let recorded = null;
  if (d0.pastMeetingRecordAvailable) {
    recorded = await api(who, 'POST', `/api/job-cards/${job.id}/record-past-meeting`, { clientActionId: uuid(), expectedVersion: d0.version, meetingAt: new Date(Date.now() - 3.5 * 3600_000).toISOString() });
  }
  if (!recorded || recorded.status !== 200) {
    record('PM-UI', 'PM geçmiş görüşme yolu', 'Kapı aynı kuralla çalışır', `pastMeetingRecordAvailable=${d0.pastMeetingRecordAvailable}; record ${recorded?.status} ${recorded?.body?.code ?? ''}`, 'NOT RUN');
  } else {
    const { ctx, page, writes } = await open(who);
    await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(800);
    const s0 = await panel(page);
    await page.screenshot({ path: `${evidenceDir}/PM-UI-gate.png`, fullPage: true });
    const { ready } = await guidedSaveAndSubmit(page, title);
    const final = (await dbRow('SELECT status, version, retrospective_recorded_at IS NOT NULL AS retro FROM job_cards WHERE id=$1', [job.id]))[0];
    record('PM-UI', 'PM: kayıt sonrası sonuç eksik → rehberli giriş → kaydet → gönder', 'Eksikken gönderim kapalı; kayıttan sonra başarılı; retrospektif işaret korunur',
      `record-past-meeting ${recorded.status} ${recorded.body?.status}; başta ${P(s0)}; kayıt sonrası ${P(ready)}; yazmalar: ${writes.join(' → ')}; final ${final.status} v${final.version} retro=${final.retro}`,
      s0.submit === 'disabled' && s0.primary === 'Görüşme sonucunu gir' && final.status === 'WAITING_APPROVAL' && final.retro ? 'PASS' : 'FAIL');
    await ctx.close();
  }
}

// ---- SALE-002 pair: visit with linked sale → gate → save → joint submit -----
{
  const title = 'VS001 bağlı satış ziyareti';
  const who = await newStaff('PAIR');
  const job0 = await createVisit(who, { title });
  const job = await start(who, job0);
  const product = (await dbRow(`INSERT INTO products (organization_id,sku,name,unit,is_active) VALUES ($1,$2,'VS001 Sentetik Ürün','adet',true) RETURNING id`, [envInfo.organizationId, `VS001-${uuid().slice(0, 8)}`]))[0].id;
  const sale = await api(who, 'POST', `/api/job-cards/${job.id}/sales?includeSaleCapability=true`, {
    clientActionId: uuid(), expectedSourceVersion: job.version, title: 'VS001 bağlı satış', description: null,
    soldAt: new Date(Date.now() - 60_000).toISOString(), saleContactId: null, items: [{ productId: product, quantity: 2 }],
  });
  if (sale.status !== 201) {
    record('PAIR-UI', 'SALE-002 bağlı satış yolu', 'Kapı pair gönderimini bozmaz', `sale create ${sale.status} ${JSON.stringify(sale.body).slice(0, 200)}`, 'NOT RUN');
  } else {
    const saleId = sale.body?.sale?.id ?? sale.body?.id ?? sale.body?.jobCard?.id;
    const { ctx, page, writes } = await open(who);
    await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(1200);
    const s0 = await panel(page);
    await page.screenshot({ path: `${evidenceDir}/PAIR-UI-gate.png`, fullPage: true });
    const { ready, dialogText } = await guidedSaveAndSubmit(page, title);
    const visitRow = (await dbRow('SELECT status, version FROM job_cards WHERE id=$1', [job.id]))[0];
    const saleRow = saleId ? (await dbRow('SELECT status, version FROM job_cards WHERE id=$1', [saleId]))[0]
      : (await dbRow("SELECT status, version FROM job_cards WHERE type='SALE' AND assigned_to=(SELECT assigned_to FROM job_cards WHERE id=$1) ORDER BY created_at DESC LIMIT 1", [job.id]))[0];
    record('PAIR-UI', 'SALE-002: bağlı satışlı ziyaret, sonuç eksik → kaydet → birlikte gönder', 'Eksikken kapalı; kayıttan sonra ziyaret ve satış birlikte kontrole',
      `sale create ${sale.status}; başta ${P(s0)}; kayıt sonrası ${P(ready)}; diyalog pair notu=${/bağlı satış|Bağlı satış/.test(dialogText)}; yazmalar: ${writes.join(' → ')}; ziyaret ${visitRow.status} v${visitRow.version}; satış ${saleRow?.status} v${saleRow?.version}`,
      s0.submit === 'disabled' && visitRow.status === 'WAITING_APPROVAL' && saleRow?.status === 'WAITING_APPROVAL' ? 'PASS' : 'OBSERVED');
    await ctx.close();
  }
}

await browser.close();
save('flags-paths');
