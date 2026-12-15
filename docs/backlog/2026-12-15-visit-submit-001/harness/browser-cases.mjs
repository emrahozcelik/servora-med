// VISIT-SUBMIT-001 browser cases: built web (vite preview of dist) + built API + isolated PG17.
import { chromium, webkit } from 'playwright';
import { api, createVisit, start, newStaff, login, webOrigin, evidenceDir, uuid, record, save, db } from './lib.mjs';

const only = process.env.VS_ONLY ? process.env.VS_ONLY.split(',') : null;
const browsers = {};
async function open(engine, viewport, who, extra = {}) {
  browsers[engine] ??= await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
  const ctx = await browsers[engine].newContext({ baseURL: webOrigin, viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...(viewport.width < 768 ? { isMobile: engine !== 'webkit' ? true : undefined, hasTouch: true } : {}), ...extra });
  const s = await login(who); const [n, v] = s.cookie.split('=');
  await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]);
  const page = await ctx.newPage();
  const net = []; const t0 = Date.now();
  page.on('request', (r) => { if (r.url().includes('/api/job-cards/')) r._vs = Date.now(); });
  page.on('requestfinished', async (r) => {
    if (!r.url().includes('/api/job-cards/') || r.method() === 'GET' && !/\/api\/job-cards\/[0-9a-f-]{36}(\?|$)/.test(r.url())) return;
    const res = await r.response(); let code = null; let ver = null;
    try { const b = await res.json(); code = b?.code ?? b?.status ?? null; ver = b?.version ?? b?.jobCardVersion ?? null; } catch { /* none */ }
    net.push({ t: (r._vs ?? Date.now()) - t0, ms: Date.now() - (r._vs ?? Date.now()), method: r.method(), path: new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id'), status: res.status(), code, ver });
  });
  page.on('requestfailed', (r) => { if (r.url().includes('/api/job-cards/')) net.push({ t: Date.now() - t0, method: r.method(), path: new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id'), status: 'FAILED', code: r.failure()?.errorText }); });
  return { ctx, page, net };
}
const shot = (page, name) => page.screenshot({ path: `${evidenceDir}/${name}.png`, fullPage: true });
const netStr = (net) => net.filter((n) => n.method !== 'GET' || n.status !== 200).map((n) => `${n.method} ${n.path.replace('/api/job-cards/:id', '')} ${n.status}${n.code ? ` ${n.code}` : ''}${n.ver ? ` v${n.ver}` : ''}${n.ms !== undefined ? ` ${n.ms}ms` : ''}`).join(' → ');
async function visit(label, title) {
  const who = await newStaff(label); const job = await createVisit(who, { title }); const s = await start(who, job);
  return { who, job: s };
}
async function goto(page, job, title) {
  await page.goto(`/jobs/${job.id}`);
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.waitForTimeout(600);
}
async function panelState(page) {
  return page.evaluate(() => {
    const q = (sel) => [...document.querySelectorAll(sel)];
    const btn = (t) => q('button').filter((b) => b.textContent.trim() === t && b.offsetParent !== null).map((b) => (b.disabled ? 'disabled' : 'enabled'));
    const primary = q('[data-job-decision-panel] .primary-button').filter((b) => b.offsetParent !== null).map((b) => b.textContent.trim());
    const ready = q('*').find((e) => /^\d+ \/ \d+ hazır$/.test(e.textContent.trim()))?.textContent.trim() ?? null;
    return { submit: btn('Kontrole gönder').join('|') || 'absent', primary: primary.join('|'), ready, draftNotice: Boolean(document.querySelector('.meeting-draft-status')) };
  });
}
const S = (o) => `submit=${o.submit} primary=[${o.primary}] readiness=${o.ready} draftNotice=${o.draftNotice}`;
async function openDrawer(page) {
  await page.locator('.meeting-summary-header button').click();
  await page.locator('#meeting-outcome').waitFor();
}
async function fillResult(page, summary = 'VS001 sentetik görüşme özeti') {
  await page.locator('#meeting-outcome').selectOption('POSITIVE');
  await page.locator('#meeting-summary').fill(summary);
}
async function closeDrawerKeepDraft(page) {
  await page.locator('button.drawer-close').click();
  await page.locator('#meeting-outcome').waitFor({ state: 'hidden' }).catch(() => {});
}
async function submitViaUi(page, { note = 'VS001 tamamlanma notu' } = {}) {
  await page.locator('button:visible', { hasText: /^Kontrole gönder$/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'İşi kontrole göndermek üzeresiniz' });
  await dialog.waitFor();
  const warning = await dialog.getByText('Kaydedilmemiş görüşme değişiklikleri var', { exact: false }).count();
  await dialog.getByRole('textbox').last().fill(note);
  // Wait for the mandatory follow-up suggestion (CUSTOMER_VISIT) to settle before confirming.
  await dialog.getByText(/Takip önerisi yükleniyor/).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(800);
  const confirm = dialog.getByRole('button', { name: 'Kontrole gönder' });
  const confirmDisabled = await confirm.isDisabled();
  if (!confirmDisabled) await confirm.click();
  await page.waitForTimeout(1200);
  return { warning: warning > 0, confirmDisabled };
}
async function dbJob(id) { return db(async (c) => (await c.query('SELECT status, version FROM job_cards WHERE id=$1', [id])).rows[0]); }
const want = (id) => !only || only.includes(id);

// ---------- V01 + production-like UI sequence (desktop Chromium) -------------
if (want('V01')) {
  const title = 'VS001 V01 ziyaret';
  const { who, job } = await visit('V01', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  const s0 = await panelState(page); await shot(page, 'V01-before-desktop');
  record('V01', 'Sonuç girilmeden gönderim ekranı (desktop)', 'Aktif submit yok; ana eylem sonucu girmek',
    S(s0), s0.submit === 'enabled' ? 'RED' : 'PASS');
  // Production-like: submit #1 with nothing entered
  const a1 = await submitViaUi(page);
  const afterFirst = { drawerOpen: await page.locator('#meeting-outcome').isVisible(), errors: await page.locator('.field-error').allInnerTexts() };
  await shot(page, 'PRODSEQ-UI-1-after-first-400');
  // User fills the drawer but closes it without saving, then submits again
  await fillResult(page);
  await closeDrawerKeepDraft(page);
  const s1 = await panelState(page); await shot(page, 'PRODSEQ-UI-2-dirty-draft');
  const a2 = await submitViaUi(page);
  await shot(page, 'PRODSEQ-UI-3-after-second-400');
  const drawerAfter2 = await page.locator('#meeting-outcome').isVisible();
  const kept = drawerAfter2 ? await page.locator('#meeting-summary').inputValue() : null;
  // Save, then submit successfully
  if (!drawerAfter2) await openDrawer(page);
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.locator('#meeting-outcome').waitFor({ state: 'hidden' });
  await page.waitForTimeout(500);
  const s2 = await panelState(page);
  const a3 = await submitViaUi(page);
  const final = await dbJob(job.id);
  await shot(page, 'PRODSEQ-UI-4-submitted');
  record('PROD-SEQ-UI', 'UI: boş submit → taslak doldur/kaydetmeden kapat → submit → kaydet → submit',
    'Üretim ağ dizisiyle aynı (400, 400, PATCH 200 v3, 200 v4)',
    `net: ${netStr(net)} | 1. submit sonrası çekmece açık=${afterFirst.drawerOpen} hatalar=${afterFirst.errors.join(' / ')} | taslak sonrası ${S(s1)} | 2. diyalog uyarısı=${a2.warning} onay kapalı=${a2.confirmDisabled} | 2. 400 sonrası taslak korundu=${kept === 'VS001 sentetik görüşme özeti'} | kayıt sonrası ${S(s2)} | final ${final.status} v${final.version}`,
    final.status === 'WAITING_APPROVAL' ? 'REPRODUCED' : 'FAIL', { net });
  record('V03', 'Alanları doldur, kaydetme, submit', 'Submit yapılamaz; kaydetmeye yönlendirir; veri korunur',
    `${S(s1)}; diyalog uyarı=${a2.warning}, onay butonu kapalı=${a2.confirmDisabled}; sunucu 400 MEETING_NOT_READY; taslak korundu=${kept === 'VS001 sentetik görüşme özeti'}`,
    a2.confirmDisabled ? 'PASS' : 'RED');
  await ctx.close();
}

// ---------- V04: slow PATCH, submit race / double tap -------------------------
if (want('V04')) {
  const title = 'VS001 V04 ziyaret';
  const { who, job } = await visit('V04', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  await page.route(/\/meeting-details(\?|$)/, async (route) => { if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 3000)); await route.continue(); });
  await goto(page, job, title);
  await openDrawer(page); await fillResult(page);
  const save = page.getByRole('button', { name: 'Görüşme sonucunu kaydet' });
  await save.click(); await save.click({ force: true, timeout: 500 }).catch(() => {}); // double tap
  await page.waitForTimeout(300);
  const during = await panelState(page);
  const submitsBefore = net.filter((n) => n.path.endsWith('/submit-for-approval')).length;
  let raceClick = 'not-clickable';
  const btn = page.locator('button', { hasText: /^Kontrole gönder$/ }).first();
  try { await btn.click({ force: true, timeout: 700 }); raceClick = 'force-clicked'; } catch (e) { raceClick = `blocked:${String(e.message).split('\n')[0].slice(0, 60)}`; }
  const dialogOpened = await page.getByRole('dialog').filter({ hasText: 'İşi kontrole göndermek üzeresiniz' }).count();
  await page.waitForTimeout(4000);
  const patches = net.filter((n) => n.method === 'PATCH').length;
  const submitsDuring = net.filter((n) => n.path.endsWith('/submit-for-approval')).length - submitsBefore;
  const after = await panelState(page);
  record('V04', 'Kaydetme 3 sn gecikir; çift dokunma; kayıt sürerken submit', 'PATCH kesinleşmeden submit yok; tek PATCH',
    `kayıt sürerken (çekmece açık) ${S(during)}; submit zorla tıklama=${raceClick}, diyalog açıldı=${dialogOpened > 0}, kayıt sürerken submit isteği=${submitsDuring}; PATCH sayısı=${patches}; net: ${netStr(net)}; sonra ${S(after)}`,
    patches === 1 && during.submit !== 'enabled' && submitsDuring === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---------- V05: PATCH never reaches server (offline / abort) ----------------
if (want('V05')) {
  const title = 'VS001 V05 ziyaret';
  const { who, job } = await visit('V05', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  let abort = true;
  await page.route(/\/meeting-details(\?|$)/, async (route) => { if (route.request().method() === 'PATCH' && abort) { abort = false; return route.abort('internetdisconnected'); } return route.continue(); });
  await goto(page, job, title);
  await openDrawer(page); await fillResult(page);
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.waitForTimeout(800);
  const msg = await page.locator('.meeting-result-unknown, .detail-feedback').allInnerTexts();
  await shot(page, 'V05-patch-not-reached');
  await closeDrawerKeepDraft(page).catch(() => {});
  const s = await panelState(page);
  const dbv = await dbJob(job.id);
  await openDrawer(page).catch(() => {});
  const retry = page.locator('[data-original-retry]');
  const retried = await retry.count() ? (await retry.click(), true) : false;
  await page.waitForTimeout(1000);
  const after = await panelState(page); const dbAfter = await dbJob(job.id);
  record('V05', 'PATCH sunucuya hiç ulaşmaz', 'Taslak korunur; kaydedilmediği açık; submit engelli; güvenli tekrar',
    `mesaj=${msg.join(' / ').slice(0, 160)}; panel ${S(s)}; DB v${dbv.version}; özgün istek tekrar=${retried}; sonra ${S(after)} DB v${dbAfter.version}; net: ${netStr(net)}`,
    s.submit !== 'enabled' && dbAfter.version === 3 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---------- V06: PATCH commits, response lost; offline→online ------------------
if (want('V06')) {
  const title = 'VS001 V06 ziyaret';
  const { who, job } = await visit('V06', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  let lose = true; const bodies = [];
  await page.route(/\/meeting-details(\?|$)/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    bodies.push(route.request().postData());
    if (lose) { lose = false; await route.fetch(); return route.abort('connectionfailed'); }
    return route.continue();
  });
  await goto(page, job, title);
  await openDrawer(page); await fillResult(page);
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.waitForTimeout(800);
  const dbCommitted = await dbJob(job.id);
  await ctx.setOffline(true); await page.waitForTimeout(300);
  await closeDrawerKeepDraft(page).catch(() => {});
  const sOff = await panelState(page);
  await ctx.setOffline(false); await page.waitForTimeout(1500);
  const sOn = await panelState(page);
  await openDrawer(page).catch(() => {});
  const retry = page.locator('[data-original-retry]');
  if (await retry.count()) await retry.click();
  await page.waitForTimeout(1200);
  const sAfter = await panelState(page);
  const acts = await db(async (c) => (await c.query("SELECT count(*)::int n FROM job_card_activity_logs WHERE job_card_id=$1 AND event_type='MEETING_DETAILS_UPDATED'", [job.id])).rows[0].n);
  record('V06', 'PATCH commit olur, yanıt kaybolur; offline→online; özgün replay', 'Sahte başarı/veri kaybı yok; aynı istek replay; tek activity',
    `DB commit v${dbCommitted.version}; offline ${S(sOff)}; online ${S(sOn)}; replay sonrası ${S(sAfter)}; aynı gövde=${bodies.length >= 2 && bodies[0] === bodies[1]}; MEETING_DETAILS_UPDATED x${acts}; net: ${netStr(net)}`,
    sOff.submit !== 'enabled' && acts === 1 && bodies[0] === bodies[1] ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---------- V07 + V11: stale readiness (other actor saves), slow network ------
if (want('V11')) {
  const title = 'VS001 V11 ziyaret';
  const { who, job } = await visit('V11', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  const s0 = await panelState(page);
  // Manager completes the result from another session (no realtime event for meeting PATCH)
  const m = await api('manager', 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'Yönetici tarafından girildi' });
  await page.waitForTimeout(3000);
  const s1 = await panelState(page);
  const a = await submitViaUi(page);
  const s2 = await panelState(page); const final = await dbJob(job.id);
  await shot(page, 'V11-stale-after-submit');
  const conflictText = (await page.locator('.detail-feedback, [role=alert]').allInnerTexts()).join(' / ').slice(0, 200);
  record('V11', 'Başka aktör kaydı değiştirir; sayfa eski readiness/version ile', 'Kopya gönderim yok; canonical refresh/çatışma yönetimi',
    `ilk ${S(s0)}; yönetici PATCH ${m.status} v${m.body?.jobCardVersion}; 3 sn sonra sayfa ${S(s1)}; submit net: ${netStr(net)}; mesaj=${conflictText}; sonra ${S(s2)}; final ${final.status} v${final.version}`,
    'OBSERVED');
  await ctx.close();
}
if (want('V07')) {
  const title = 'VS001 V07 ziyaret';
  const { who, job } = await visit('V07', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  await page.route('**/api/**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await goto(page, job, title);
  await openDrawer(page); await fillResult(page);
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.waitForTimeout(200);
  const duringSave = await panelState(page);
  await page.waitForTimeout(4000);
  const afterSave = await panelState(page);
  // Reload while a local draft exists
  await openDrawer(page); await page.locator('#meeting-summary').fill('VS001 kaydedilmemiş yerel değişiklik');
  await closeDrawerKeepDraft(page);
  const dirty = await panelState(page);
  await page.reload(); await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(3500);
  const afterReload = await panelState(page);
  await openDrawer(page); const kept = await page.locator('#meeting-summary').inputValue();
  record('V07', 'Yüksek gecikme (her API 1.5 sn); kayıt sırasında CTA; yenileme', 'Yanlış aktif CTA yok; kayıtlı/yerel ayrımı korunur',
    `kayıt sürerken ${S(duringSave)}; kayıt sonrası ${S(afterSave)}; yerel taslak ${S(dirty)}; yenileme sonrası ${S(afterReload)}, özet alanı="${kept}"`,
    'OBSERVED');
  await ctx.close();
}

// ---------- V09: geolocation denied / timeout / unavailable (UI) --------------
if (want('V09')) {
  for (const mode of ['denied', 'timeout', 'unavailable']) {
    const title = `VS001 V09 ${mode}`;
    const { who, job } = await visit(`V09-${mode}`, title);
    await api(who, 'PATCH', `/api/job-cards/${job.id}/meeting-details`, { clientActionId: uuid(), expectedVersion: job.version, meetingAt: new Date(Date.now() - 60_000).toISOString(), outcome: 'POSITIVE', meetingSummary: 'VS001 V09' });
    const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
    if (mode !== 'denied') {
      const code = mode === 'timeout' ? 3 : 2;
      await page.addInitScript((c) => { navigator.geolocation.getCurrentPosition = (_ok, err) => setTimeout(() => err({ code: c, message: 'vs001', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }), 50); }, code);
    }
    await goto(page, job, title);
    await submitViaUi(page);
    await page.waitForTimeout(1500);
    const final = await dbJob(job.id);
    const loc = await db(async (c) => (await c.query("SELECT new_value, metadata FROM job_card_activity_logs WHERE job_card_id=$1 AND event_type='JOB_SUBMITTED_FOR_APPROVAL'", [job.id])).rows[0]);
    record(`V09-${mode}`, `UI konum ${mode}`, 'Gönderim engellenmez; eksik görüşme bilgisiyle karışmaz',
      `final ${final.status} v${final.version}; net: ${netStr(net)}; konum=${JSON.stringify(loc?.metadata?.location ?? loc?.metadata ?? null).slice(0, 160)}`,
      final.status === 'WAITING_APPROVAL' ? 'PASS' : 'FAIL');
    await ctx.close();
  }
}

// ---------- V10: mobile WebKit 390x844 + lifecycle background/foreground ------
if (want('V10')) {
  const title = 'VS001 V10 mobil';
  const { who, job } = await visit('V10', title);
  const { page, net, ctx } = await open('webkit', { width: 390, height: 844 }, who);
  await goto(page, job, title);
  const s0 = await panelState(page); await shot(page, 'V10-mobile-webkit-before');
  await openDrawer(page); await fillResult(page, 'VS001 mobil taslak');
  await page.locator('#meeting-summary').focus();
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide')); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('focus')); });
  await page.waitForTimeout(2000);
  const kept = await page.locator('#meeting-summary').inputValue().catch(() => null);
  const focusId = await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName);
  await shot(page, 'V10-mobile-webkit-draft-after-lifecycle');
  await closeDrawerKeepDraft(page);
  const s1 = await panelState(page); await shot(page, 'V10-mobile-webkit-dirty');
  const a = await submitViaUi(page);
  const final = await dbJob(job.id);
  record('V10', 'Mobil 390x844 WebKit; arka plan/ön plan benzeri olay; kaydedilmemiş taslak', 'Form ve odak korunur; hazır değilken submit aktif değil',
    `ilk ${S(s0)}; lifecycle sonrası taslak="${kept}" odak=${focusId}; taslakla ${S(s1)}; submit diyalog uyarı=${a.warning} onay kapalı=${a.confirmDisabled}; net: ${netStr(net)}; final ${final.status} v${final.version}. Gerçek iOS/telefon araması: NOT RUN`,
    s0.submit === 'enabled' ? 'RED' : 'PASS');
  await ctx.close();
}

// ---------- V12: valid flow in UI + manager view -----------------------------
if (want('V12')) {
  const title = 'VS001 V12 geçerli';
  const { who, job } = await visit('V12', title);
  const { page, net, ctx } = await open('chromium', { width: 1440, height: 1000 }, who);
  await goto(page, job, title);
  await openDrawer(page); await fillResult(page);
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click();
  await page.locator('#meeting-outcome').waitFor({ state: 'hidden' }); await page.waitForTimeout(500);
  const s = await panelState(page);
  await submitViaUi(page);
  const final = await dbJob(job.id);
  await ctx.close();
  const mgr = await open('chromium', { width: 1440, height: 1000 }, 'manager');
  await goto(mgr.page, job, title); await shot(mgr.page, 'V12-manager-view');
  const mgrButtons = await mgr.page.locator('[data-job-decision-panel] button').allInnerTexts();
  record('V12-ui', 'Geçerli kayıt → submit → yönetici görünümü', 'WAITING_APPROVAL; yönetici onay/düzeltme görür',
    `kayıt sonrası ${S(s)}; net: ${netStr(net)}; final ${final.status} v${final.version}; yönetici butonları=${mgrButtons.map((t) => t.trim()).join(', ')}`,
    final.status === 'WAITING_APPROVAL' ? 'PASS' : 'FAIL');
  await mgr.ctx.close();
}

for (const b of Object.values(browsers)) await b.close();
save(`browser-cases${only ? `-${only.join('-')}` : ''}`);
