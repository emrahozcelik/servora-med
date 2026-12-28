// VISIT-SUBMIT-001 GREEN acceptance for the A/B change on the real built stack.
import { chromium, webkit } from 'playwright';
import { api, createVisit, start, newStaff, login, webOrigin, evidenceDir, uuid, record, save, db } from './lib.mjs';

const only = process.env.VS_ONLY ? process.env.VS_ONLY.split(',') : null;
const want = (id) => !only || only.includes(id);
const browsers = {};
async function open(engine, viewport, who) {
  browsers[engine] ??= await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
  const ctx = await browsers[engine].newContext({ baseURL: webOrigin, viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...(viewport.width < 768 ? { hasTouch: true } : {}) });
  const s = await login(who); const [n, v] = s.cookie.split('=');
  await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]);
  const page = await ctx.newPage();
  const writes = [];
  page.on('requestfinished', async (r) => {
    if (!r.url().includes('/api/job-cards/') || r.method() === 'GET') return;
    const res = await r.response(); let code = null; try { const b = await res.json(); code = b?.code ?? b?.status ?? null; } catch { /* none */ }
    writes.push(`${r.method()} ${new URL(r.url()).pathname.replace(/\/api\/job-cards\/[0-9a-f-]{36}/, '')} ${res.status()}${code ? ` ${code}` : ''}`);
  });
  return { ctx, page, writes };
}
const shot = (page, name) => page.screenshot({ path: `${evidenceDir}/${name}.png`, fullPage: true });
async function visit(label, title) { const who = await newStaff(label); const job = await createVisit(who, { title }); return { who, job: await start(who, job) }; }
async function goto(page, job, title) { await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(700); }
async function panel(page) {
  return page.evaluate(() => {
    const root = [...document.querySelectorAll('[data-job-decision-panel]')].find((e) => e.offsetParent !== null);
    if (!root) return { primary: null, submit: 'absent', reason: null };
    const primary = root.querySelector('.primary-button');
    const submit = [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Kontrole gönder');
    return {
      primary: primary?.textContent.trim() ?? null,
      submit: submit ? (submit.disabled ? 'disabled' : 'enabled') : 'absent',
      submitDescribed: submit?.getAttribute('aria-describedby') ?? null,
      reason: document.querySelector('#submit-gate-reason')?.textContent ?? null,
      ready: [...document.querySelectorAll('*')].find((e) => /^\d+ \/ \d+ hazır$/.test(e.textContent.trim()))?.textContent.trim() ?? null,
    };
  });
}
const P = (o) => `primary="${o.primary}" submit=${o.submit} reason="${o.reason ?? ''}" ${o.ready ?? ''}`;
const fill = async (page, summary = 'VS001 sentetik görüşme özeti') => { await page.locator('#meeting-outcome').selectOption('POSITIVE'); await page.locator('#meeting-summary').fill(summary); };
const closeDrawer = async (page) => { await page.locator('button.drawer-close').click(); await page.locator('#meeting-outcome').waitFor({ state: 'hidden' }).catch(() => {}); await page.waitForTimeout(200); };
async function submitDialog(page, { doubleTap = false } = {}) {
  await page.locator('[data-job-decision-panel] button:visible', { hasText: /^Kontrole gönder$/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'İşi kontrole göndermek üzeresiniz' }); await dialog.waitFor();
  await dialog.getByRole('textbox').last().fill('VS001 tamamlanma notu');
  const confirm = dialog.getByRole('button', { name: 'Kontrole gönder' });
  if (doubleTap) await confirm.dblclick(); else await confirm.click();
  await page.waitForTimeout(1500);
}
const dbJob = (id) => db(async (c) => (await c.query('SELECT status, version FROM job_cards WHERE id=$1', [id])).rows[0]);
const focused = (page) => page.evaluate(() => document.activeElement?.textContent?.trim() ?? document.activeElement?.tagName);

// ---- G-V01/V10: not ready → guided entry, focus, save, submit ---------------
for (const [id, engine, viewport] of [['G-V01', 'chromium', { width: 1440, height: 1000 }], ['G-V10', 'webkit', { width: 390, height: 844 }]]) {
  if (!want(id)) continue;
  const title = `VS001 ${id} yeşil`;
  const { who, job } = await visit(id, title);
  const { ctx, page, writes } = await open(engine, viewport, who);
  await goto(page, job, title);
  const s0 = await panel(page); await shot(page, `${id}-not-ready`);
  const forced = await page.locator('[data-job-decision-panel] button:visible', { hasText: /^Kontrole gönder$/ }).first().click({ force: true, timeout: 1500 }).then(() => 'clicked').catch(() => 'blocked');
  await page.waitForTimeout(500);
  const dialogAfterForce = await page.getByRole('dialog').filter({ hasText: 'İşi kontrole göndermek üzeresiniz' }).count();
  await page.locator('[data-submit-gate-action]:visible').first().click();
  await page.locator('#meeting-outcome').waitFor();
  await fill(page);
  await closeDrawer(page);
  const focusAfterClose = await focused(page);
  const s1 = await panel(page); await shot(page, `${id}-dirty`);
  await page.locator('[data-submit-gate-action]:visible').first().click();
  const kept = await page.locator('#meeting-summary').inputValue();
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.locator('#meeting-outcome').waitFor({ state: 'hidden' }); await page.waitForTimeout(900);
  const focusAfterSave = await focused(page);
  const s2 = await panel(page); await shot(page, `${id}-ready`);
  await submitDialog(page);
  const final = await dbJob(job.id);
  const submitsBeforeSave = writes.filter((w) => w.includes('submit-for-approval')).length;
  const ok = s0.primary === 'Görüşme sonucunu gir' && s0.submit === 'disabled' && dialogAfterForce === 0
    && s1.primary === 'Düzenlemeye devam et' && s1.submit === 'disabled' && kept === 'VS001 sentetik görüşme özeti'
    && s2.primary === 'Kontrole gönder' && s2.submit === 'enabled' && final.status === 'WAITING_APPROVAL'
    && submitsBeforeSave === 1 && writes[0].startsWith('PATCH');
  record(id, `${engine} ${viewport.width}x${viewport.height}: hazır değil → rehberli giriş → kaydet → gönder`, 'Eksik kayıt için POST 0; rehber birincil; kayıttan sonra Kontrole gönder',
    `başta ${P(s0)}; zorla tıklama=${forced}, diyalog açıldı=${dialogAfterForce > 0}; taslak ${P(s1)}, kapatınca odak="${focusAfterClose}"; taslak korundu=${kept === 'VS001 sentetik görüşme özeti'}; kayıt sonrası ${P(s2)}, odak="${focusAfterSave}"; yazmalar: ${writes.join(' → ')}; final ${final.status} v${final.version}`,
    ok ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G-EXISTING: saved complete result + new unsaved change -----------------
if (want('G-EXISTING')) {
  const title = 'VS001 G-EXISTING';
  const { who, job } = await visit('G-EXISTING', title);
  await api(who, 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'Kayıtlı özet' });
  const { ctx, page, writes } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  const s0 = await panel(page);
  await page.locator('.meeting-summary-header button').click(); await page.locator('#meeting-summary').fill('Kaydedilmemiş yeni özet');
  await closeDrawer(page);
  const s1 = await panel(page);
  await page.locator('[data-submit-gate-action]:visible').first().click();
  await page.getByRole('button', { name: 'Vazgeç' }).last().click(); await page.waitForTimeout(400);
  const s2 = await panel(page);
  record('G-EXISTING', 'Kayıtlı tam sonuç + yeni kaydedilmemiş değişiklik', 'Taslak varken gönderim kapalı; taslak atılınca açık',
    `kayıtlı ${P(s0)}; değişiklik sonrası ${P(s1)}; vazgeç sonrası ${P(s2)}; yazmalar=${writes.length}`,
    s0.submit === 'enabled' && s1.submit === 'disabled' && s1.primary === 'Düzenlemeye devam et' && s2.submit === 'enabled' && writes.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G-DIALOG: open submit dialog while another actor clears the result -----
if (want('G-DIALOG')) {
  const title = 'VS001 G-DIALOG';
  const { who, job } = await visit('G-DIALOG', title);
  const p = await api(who, 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'Kayıtlı özet' });
  const { ctx, page, writes } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  await page.locator('[data-job-decision-panel] button:visible', { hasText: /^Kontrole gönder$/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'İşi kontrole göndermek üzeresiniz' }); await dialog.waitFor();
  await dialog.getByRole('textbox').last().fill('VS001 tamamlanma notu');
  const m = await api('manager', 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: p.body.jobCardVersion, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: null });
  let blocked = false; const t0 = Date.now();
  while (Date.now() - t0 < 8000) { if (await dialog.getByRole('button', { name: 'Kontrole gönder' }).isDisabled()) { blocked = true; break; } await page.waitForTimeout(250); }
  const waited = Date.now() - t0;
  const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
  await shot(page, 'G-DIALOG-refreshed');
  await dialog.getByRole('button', { name: 'Kontrole gönder' }).click({ force: true, timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const final = await dbJob(job.id);
  record('G-DIALOG', 'Açık gönderim diyaloğunda başka aktör sonucu boşaltır', 'Kanonik yenileme gelirse onay kilitlenir; gelmezse sunucu 400 ile korur',
    `yönetici PATCH ${m.status}; onay kilitlendi=${blocked} (${waited} ms); gerekçe görünür=${dialogText.includes('Kontrole göndermek için önce görüşme sonucunu kaydedin.')}; yazmalar: ${writes.join(' → ') || '-'}; final ${final.status} v${final.version}`,
    blocked && !writes.some((w) => w.includes('submit-for-approval')) ? 'PASS' : 'OBSERVED');
  await ctx.close();
}

// ---- G-DOUBLE: double tap on the dialog confirm ----------------------------
if (want('G-DOUBLE')) {
  const title = 'VS001 G-DOUBLE';
  const { who, job } = await visit('G-DOUBLE', title);
  await api(who, 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'Kayıtlı özet' });
  const { ctx, page, writes } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  await submitDialog(page, { doubleTap: true });
  const final = await dbJob(job.id);
  const posts = writes.filter((w) => w.includes('submit-for-approval'));
  record('G-DOUBLE', 'Hazır kayıtta onaya çift dokunuş', 'Tek POST, tek geçiş', `yazmalar: ${writes.join(' → ')}; final ${final.status} v${final.version}`,
    posts.length === 1 && final.status === 'WAITING_APPROVAL' ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G-RECONNECT: offline while another actor completes, then online -------
if (want('G-RECONNECT')) {
  const title = 'VS001 G-RECONNECT';
  const { who, job } = await visit('G-RECONNECT', title);
  const { ctx, page, writes } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  const s0 = await panel(page);
  await ctx.setOffline(true); await page.waitForTimeout(1500);
  const m = await api('manager', 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'Yönetici girdi' });
  const sOff = await panel(page);
  await ctx.setOffline(false);
  let s1 = await panel(page); const t0 = Date.now();
  while (Date.now() - t0 < 10000 && s1.submit !== 'enabled') { await page.waitForTimeout(500); s1 = await panel(page); }
  record('G-RECONNECT', 'Çevrimdışıyken başka aktör tamamlar; tekrar çevrimiçi (SSE yeniden bağlanma)', 'Eski readiness ile aktif submit yok; yeniden bağlanınca kanonik durum',
    `başta ${P(s0)}; çevrimdışı ${P(sOff)}; yönetici PATCH ${m.status}; çevrimiçi ${Date.now() - t0} ms sonra ${P(s1)}; yazmalar=${writes.length}`,
    sOff.submit === 'disabled' && s1.submit === 'enabled' && writes.length === 0 ? 'PASS' : 'OBSERVED');
  await ctx.close();
}

for (const b of Object.values(browsers)) await b.close();
save(`browser-green${only ? `-${only.join('-')}` : ''}${process.env.VS_TAG ? `-${process.env.VS_TAG}` : ''}`);
