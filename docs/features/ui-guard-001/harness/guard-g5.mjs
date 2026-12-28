// UI-GUARD-001 phase 5 real-build check: create screens, the query-keyed
// record, an in-page edit form and a job note. Runs on the VISIT-SUBMIT-001
// isolated harness exactly like guard-g1.mjs (copy into web/.visit-submit-001/,
// start env.mjs, same VS_EVIDENCE). Synthetic data only. The G5-CAL* and
// G5-BACKUP cases need env.mjs started with VS_MODULES_ON=1 (calendar and
// backup feature flags in the isolated environment only).
import { chromium, webkit } from 'playwright';
import { api, createVisit, login, newCustomer, newStaff, start, uuid, evidenceDir, record, save, webOrigin } from './lib.mjs';

const only = process.env.VS_ONLY ? process.env.VS_ONLY.split(',') : null;
const want = (id) => !only || only.includes(id);
const browsers = {};
async function open(engine, who, viewport) {
  browsers[engine] ??= await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
  const ctx = await browsers[engine].newContext({ baseURL: webOrigin, viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...(viewport.width < 768 ? { hasTouch: true } : {}) });
  const s = await login(who); const [n, v] = s.cookie.split('=');
  await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 140)));
  const native = []; page.on('dialog', async (d) => { native.push(d.type()); await d.dismiss(); });
  return { ctx, page, errors, native };
}
const GUARD_TITLES = /^(Kaydedilmemiş değişiklikler var|Kayıt devam ediyor|Kaydın sonucu doğrulanamadı)$/;
const guard = (page) => page.getByRole('dialog').filter({ has: page.locator('h2', { hasText: GUARD_TITLES }) }).last();
const guardTitle = async (page) => (await guard(page).isVisible().catch(() => false)) ? (await guard(page).locator('h2').textContent()) : null;
const listLink = (page) => page.locator('a[href="/jobs"], a[href^="/jobs?"], a:has-text("İşlerim")').filter({ visible: true }).first();
/** The guard is the top layer at its confirm button and fits the viewport. */
async function guardOnTop(page, label) {
  return page.evaluate((name) => {
    const button = Array.from(document.querySelectorAll('.unsaved-changes-guard button')).find((node) => node.textContent?.trim() === name);
    if (!button) return false;
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit && button.contains(hit)) && box.left >= 0 && box.right <= window.innerWidth;
  }, label);
}
function mondayIstanbul() {
  const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' }));
  today.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

// ---- G5-TASK: create screen; untouched, state-only chip, typed, after create ----
if (want('G5-TASK')) {
  const { ctx, page, errors, native } = await open('chromium', 'staff', { width: 1440, height: 900 });
  const title = page.locator('#task-title');
  await page.goto('/jobs/new-task'); await title.waitFor(); await page.waitForTimeout(300);
  await listLink(page).click(); await page.waitForTimeout(400);
  const untouchedLeft = page.url().endsWith('/jobs') && await guardTitle(page) === null;
  await page.goBack(); await title.waitFor(); await page.waitForTimeout(300);
  // Keystrokes into a clean controlled field must stay (the first keystroke
  // is the one that turns the form dirty).
  await title.click(); await page.keyboard.type('VS001 yazım');
  const typedKept = await title.inputValue() === 'VS001 yazım';
  await title.fill('');
  await page.locator('.schedule-quick-chip').first().click();
  await listLink(page).click(); await page.waitForTimeout(400);
  const chipTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  await title.fill('VS001 genel görev');
  await listLink(page).click(); await page.waitForTimeout(400);
  const typedTitle = await guardTitle(page);
  await page.screenshot({ path: `${evidenceDir}/G5-TASK.png` });
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  await page.getByRole('button', { name: 'Görevi oluştur' }).click();
  await page.waitForURL(/\/jobs\/[0-9a-f-]{36}$/, { timeout: 8000 }).catch(() => {});
  const createdLeft = /\/jobs\/[0-9a-f-]{36}$/.test(page.url()) && await guardTitle(page) === null;
  record('G5-TASK', 'Personel 1440×900 yeni genel görev: dokunulmamış, yalnız hızlı zaman çipi, yazılmış başlık, oluşturma sonrası',
    'Dokunulmamış çıkar; çip ve başlık diyalog açar; oluşturma sonrası yönlendirme tutulmaz',
    `dokunulmamışÇıktı=${untouchedLeft}; yazımKaldı=${typedKept}; çip="${chipTitle}"; başlık="${typedTitle}"; oluşturmaSonrası=${createdLeft}; native=${native.length}; hata=${errors.length}`,
    untouchedLeft && typedKept && chipTitle === 'Kaydedilmemiş değişiklikler var' && typedTitle === chipTitle && createdLeft && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-WEEKLY-QUERY: create screen keyed by its query (default record) ------
if (want('G5-WEEKLY-QUERY')) {
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  const instructions = page.locator('#weekly-instructions');
  const path = `/jobs/new-weekly-report?periodStart=${mondayIstanbul()}`;
  async function openNewWeekly() {
    await page.locator('.new-job-menu-trigger:visible').first().click();
    await page.locator('.new-job-menu-item', { hasText: 'Haftalık Rapor' }).click();
    await page.waitForTimeout(400);
  }
  await page.goto(path); await instructions.waitFor(); await page.waitForTimeout(500);
  await openNewWeekly();
  const untouchedLeft = new URL(page.url()).search === '' && await guardTitle(page) === null;
  await page.goto(path); await instructions.waitFor(); await page.waitForTimeout(500);
  await instructions.click(); await page.keyboard.type('VS001 saha ziyaretlerini ekleyin');
  await openNewWeekly();
  const heldTitle = await guardTitle(page);
  await page.screenshot({ path: `${evidenceDir}/G5-WEEKLY-QUERY.png` });
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(200);
  const kept = new URL(page.url()).search.startsWith('?periodStart=') && await instructions.inputValue() === 'VS001 saha ziyaretlerini ekleyin';
  await openNewWeekly();
  await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click(); await page.waitForTimeout(400);
  const leftToOtherRecord = new URL(page.url()).pathname === '/jobs/new-weekly-report' && new URL(page.url()).search === '';
  record('G5-WEEKLY-QUERY', 'Yönetici 1440×900 haftalık rapor isteği ?periodStart=…: "Yeni iş → Haftalık Rapor" aynı yolun sorgusuz kaydına gider',
    'Dokunulmamış çıkar; yazılmış not diyalog açar (sorgu kayıt kimliğidir); kal korur; kaydetmeden ayrıl sorgusuz sayfaya gider',
    `dokunulmamışÇıktı=${untouchedLeft}; başlık="${heldTitle}"; korundu=${kept}; ayrıldı=${leftToOtherRecord}; native=${native.length}; hata=${errors.length}`,
    untouchedLeft && heldTitle === 'Kaydedilmemiş değişiklikler var' && kept && leftToOtherRecord && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-CUSTOMER-EDIT-390: in-page form keyed by the pathname, WebKit --------
if (want('G5-CUSTOMER-EDIT-390')) {
  const customerId = await newCustomer('staff');
  const { ctx, page, errors, native } = await open('webkit', 'manager', { width: 390, height: 844 });
  const summary = page.locator('summary', { hasText: 'Genel bilgileri düzenle' });
  await page.goto(`/customers/${customerId}`); await summary.waitFor();
  await listLink(page).click(); await page.waitForTimeout(500); await page.goBack(); await summary.waitFor(); await page.waitForTimeout(300);
  await summary.click();
  const name = page.locator('.customer-edit-disclosure input[name="name"]');
  // fill, not keyboard typing: WebKit mobile ignores End, so typed text would
  // land mid-value. Keystroke retention is covered by G5-TASK and G5-WEEKLY-QUERY.
  const typed = `${await name.inputValue()} düzenlendi`;
  await name.fill(typed);
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const title = await guardTitle(page);
  const onTop = await guardOnTop(page, 'Kaydetmeden ayrıl');
  await page.screenshot({ path: `${evidenceDir}/G5-CUSTOMER-EDIT-390.png` });
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(200);
  const kept = page.url().endsWith(`/customers/${customerId}`) && typed.endsWith(' düzenlendi') && await name.inputValue() === typed;
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click(); await page.waitForTimeout(500);
  const left = page.url().endsWith('/jobs');
  record('G5-CUSTOMER-EDIT-390', 'Yönetici WebKit 390×844 müşteri genel bilgileri: ileri (POP)',
    'Diyalog en üstte; kal formu korur; kaydetmeden ayrıl ileri gider',
    `başlık="${title}"; enÜstte=${onTop}; korundu=${kept}; ayrıldı=${left}; native=${native.length}; hata=${errors.length}`,
    title === 'Kaydedilmemiş değişiklikler var' && onTop && kept && left && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-NOTE-SAVING: job note held during the POST, continues when stored ----
if (want('G5-NOTE-SAVING')) {
  const who = await newStaff('G5-NOTE-SAVING');
  const job = await createVisit(who);
  const { ctx, page, errors } = await open('chromium', who, { width: 1440, height: 900 });
  const note = page.locator('#job-note');
  let release; const gate = new Promise((r) => { release = r; });
  await page.route(/\/notes(\?|$)/, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await gate; return route.continue();
  });
  await page.goto(`/jobs/${job.id}`); await note.waitFor();
  await listLink(page).click(); await page.waitForTimeout(500); await page.goBack(); await note.waitFor(); await page.waitForTimeout(300);
  await note.fill('VS001 klinik yarın aranacak');
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const dirtyTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  await note.locator('xpath=ancestor::form').locator('button[type="submit"]').click(); await page.waitForTimeout(300);
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const savingTitle = await guardTitle(page);
  await page.screenshot({ path: `${evidenceDir}/G5-NOTE-SAVING.png` });
  release();
  await page.waitForURL(/\/jobs$/, { timeout: 5000 }).catch(() => {});
  const continued = page.url().endsWith('/jobs') && await guardTitle(page) === null;
  record('G5-NOTE-SAVING', 'Personel 1440×900 iş notu: yazılmış not ile ileri (POP), sonra gönderim sürerken ileri',
    'Önce "Kaydedilmemiş değişiklikler var", sonra "Kayıt devam ediyor"; not kaydedilince ayrılış sürer',
    `kirli="${dirtyTitle}"; kayıt="${savingTitle}"; sürdü=${continued}; hata=${errors.length}`,
    dirtyTitle === 'Kaydedilmemiş değişiklikler var' && savingTitle === 'Kayıt devam ediyor' && continued && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-TYPING: keystrokes stay in every controlled phase 5 text field ------
// Regression for the form tracker updating React state before React handled
// the same event, which reset the controlled field (found in this sweep).
if (want('G5-TYPING')) {
  const staffWho = await newStaff('G5-TYPING');
  const visit = await createVisit(staffWho);
  const screens = [
    ['staff', '/jobs/new-task', '#task-title'],
    ['staff', '/jobs/new-meeting', '#meeting-title'],
    ['manager', '/jobs/new-delivery', '#delivery-note'],
    ['manager', '/jobs/new-weekly-report', '#weekly-instructions'],
    ['staff', '/jobs/new-sale', '#sale-description'],
    [staffWho, `/jobs/${visit.id}`, '#job-note'],
    ['manager', '/products/new', '#product-name'],
    ['manager', '/customers/new', '#customer-name'],
    ['admin', '/users/new', '#user-name'],
  ];
  const rows = [];
  for (const [who, path, selector] of screens) {
    const { ctx, page, errors } = await open('chromium', who, { width: 1440, height: 900 });
    await page.goto(path);
    const field = page.locator(selector);
    const found = await field.waitFor({ timeout: 8000 }).then(() => true, () => false);
    let kept = false;
    if (found) {
      await page.waitForTimeout(300);
      await field.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('VS001 yazım');
      await page.waitForTimeout(200);
      kept = await field.inputValue() === 'VS001 yazım';
    }
    rows.push(`${path.replace(/[0-9a-f-]{36}/g, ':id')} ${selector}=${found ? kept : 'yok'}${errors.length ? ` hata=${errors.length}` : ''}`);
    await ctx.close();
  }
  const ok = rows.every((row) => row.includes('=true') && !row.includes('hata='));
  record('G5-TYPING', 'Faz 5 oluşturma/düzenleme ekranlarında boş bir alana klavye ile yazma (Chromium 1440×900)',
    'Her alanda yazılan metin kalır; sayfa hatası yok', rows.join('; '), ok ? 'PASS' : 'FAIL');
}

// Shared: dirty leave, stay keeps the value, "Kaydetmeden ayrıl" leaves.
async function dirtyLeave(page, field, value, leaveAction, leftCheck) {
  await field.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(value);
  await page.waitForTimeout(200);
  const typedKept = await field.inputValue() === value;
  await leaveAction(); await page.waitForTimeout(400);
  const title = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {}); await page.waitForTimeout(200);
  // The form may be gone when the leave was not held: read without waiting.
  const kept = await field.inputValue({ timeout: 2000 }).catch(() => null) === value;
  await leaveAction(); await page.waitForTimeout(400);
  await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click().catch(() => {}); await page.waitForTimeout(500);
  return { typedKept, title, kept, left: await leftCheck() };
}
const dirtyOk = (r) => r.typedKept && r.title === 'Kaydedilmemiş değişiklikler var' && r.kept && r.left;
const dirtyText = (r) => `yazımKaldı=${r.typedKept}; başlık="${r.title}"; korundu=${r.kept}; ayrıldı=${r.left}`;
const calendarTitle = (page) => page.locator('.calendar-form input[required]').first();
async function openNewPlan(page) {
  // Desktop: the page header's "Yeni plan"; mobile: "Kişisel plan ekle".
  await page.getByRole('button', { name: /^(Yeni plan|Kişisel plan ekle)$/ }).filter({ visible: true }).first().click();
  await calendarTitle(page).waitFor();
}

// ---- G5-CALENDAR: new plan drawer; untouched, dirty, unconfirmed ------------
// The drawer is modal (its backdrop covers the navigation), so the leave is
// browser forward: an in-app POP to /jobs.
if (want('G5-CALENDAR')) {
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  const forward = () => page.goForward({ timeout: 2500 }).catch(() => {});
  async function backToCalendar() {
    await page.goBack({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(800);
  }
  await page.goto('/calendar'); await page.waitForTimeout(1500);
  await listLink(page).click(); await page.waitForTimeout(500);
  await backToCalendar();
  await openNewPlan(page); await page.waitForTimeout(300);
  await forward(); await page.waitForTimeout(400);
  const untouchedLeft = page.url().endsWith('/jobs') && await guardTitle(page) === null;
  await backToCalendar();
  await openNewPlan(page);
  const r = await dirtyLeave(page, calendarTitle(page), 'VS001 takvim planı', forward, async () => page.url().endsWith('/jobs'));
  await page.screenshot({ path: `${evidenceDir}/G5-CALENDAR.png` });
  // Unknown outcome: the POST is aborted, the exact retry is kept in the drawer.
  await backToCalendar();
  await openNewPlan(page);
  await calendarTitle(page).fill('VS001 belirsiz plan');
  await page.route(/\/api\/calendar\/events(\?|$)/, (route) => route.request().method() === 'POST' ? route.abort('connectionreset') : route.continue());
  await page.locator('.calendar-form button[type="submit"]').click(); await page.waitForTimeout(800);
  await forward(); await page.waitForTimeout(400);
  const unconfirmedTitle = await guardTitle(page);
  await page.screenshot({ path: `${evidenceDir}/G5-CALENDAR-UNCONFIRMED.png` });
  await guard(page).getByRole('button', { name: 'Sayfada kal' }).click().catch(() => {}); await page.waitForTimeout(200);
  const retryKept = await page.locator('.calendar-form [data-original-retry], .calendar-form button', { hasText: /tekrar dene/i }).filter({ visible: true }).count() > 0;
  record('G5-CALENDAR', 'Yönetici 1440×900 takvim "Yeni plan" çekmecesi, ileri (POP): dokunulmamış, yazılmış başlık, belirsiz sonuçlu kayıt',
    'Dokunulmamış çıkar; yazılmış başlık diyalog açar, kal korur, kaydetmeden ayrıl çıkar; belirsiz sonuçta "Kaydın sonucu doğrulanamadı" ve tekrar deneme korunur',
    `dokunulmamışÇıktı=${untouchedLeft}; ${dirtyText(r)}; belirsiz="${unconfirmedTitle}"; tekrarDenemeKaldı=${retryKept}; native=${native.length}; hata=${errors.length}`,
    untouchedLeft && dirtyOk(r) && unconfirmedTitle === 'Kaydın sonucu doğrulanamadı' && retryKept && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-CALENDAR-TIME-390: only the wheel time changes (state, no control) --
if (want('G5-CALENDAR-TIME-390')) {
  const { ctx, page, errors, native } = await open('webkit', 'manager', { width: 390, height: 844 });
  await page.goto('/calendar'); await page.waitForTimeout(1500);
  await listLink(page).click(); await page.waitForTimeout(500);
  await page.goBack({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(800);
  await openNewPlan(page); await page.waitForTimeout(300);
  const trigger = page.locator('#calendar-event-starts-at');
  const before = (await trigger.textContent())?.trim();
  await trigger.click(); await page.waitForTimeout(300);
  await page.locator('[role="spinbutton"][aria-label="Saat"]').filter({ visible: true }).first().press('ArrowUp');
  await page.locator('.wheel-sheet-actions button', { hasText: 'Tamam' }).filter({ visible: true }).first().click(); await page.waitForTimeout(300);
  const after = (await trigger.textContent())?.trim();
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const title = await guardTitle(page);
  const onTop = await guardOnTop(page, 'Kaydetmeden ayrıl');
  await page.screenshot({ path: `${evidenceDir}/G5-CALENDAR-TIME-390.png` });
  record('G5-CALENDAR-TIME-390', 'Yönetici WebKit 390×844 takvim "Yeni plan": yalnız başlangıç saati tekerlekle değişir, ileri (POP)',
    'Diyalog en üstte (tekerlek değeri yalnız React durumunda)',
    `saatDeğişti=${before !== after}; başlık="${title}"; enÜstte=${onTop}; native=${native.length}; hata=${errors.length}`,
    before !== after && title === 'Kaydedilmemiş değişiklikler var' && onTop && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-CALENDAR-QUERY: a ?event= change keeps the open drawer and draft -----
if (want('G5-CALENDAR-QUERY')) {
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  await page.goto('/calendar'); await page.waitForTimeout(1500);
  // A saved plan for today gives an event to select (?event=…). A rerun may
  // hit a time conflict with the plan from an earlier run; any VS001 plan works.
  await openNewPlan(page);
  await calendarTitle(page).fill('VS001 seçilecek plan');
  await page.locator('.calendar-form button[type="submit"]').click(); await page.waitForTimeout(1200);
  if (await calendarTitle(page).isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Formu kapat' }).first().click().catch(() => {}); await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(400);
  }
  const created = page.locator('button[data-event-id]', { hasText: 'VS001' }).filter({ visible: true }).first();
  const createdVisible = await created.waitFor({ timeout: 5000 }).then(() => true, () => false);
  let queryKept = false; let noDialog = false; let urlChanged = false;
  if (createdVisible) {
    await created.click(); await page.waitForTimeout(500);
    const withEvent = new URL(page.url()).search.includes('event=');
    await openNewPlan(page);
    await calendarTitle(page).fill('VS001 açık taslak');
    await page.goBack(); await page.waitForTimeout(600);
    urlChanged = withEvent && !new URL(page.url()).search.includes('event=');
    noDialog = await guardTitle(page) === null;
    queryKept = await calendarTitle(page).isVisible() && await calendarTitle(page).inputValue() === 'VS001 açık taslak';
  }
  record('G5-CALENDAR-QUERY', 'Yönetici 1440×900 takvim: ?event= seçiliyken "Yeni plan" çekmecesinde taslak, tarayıcı geri (sorgu değişir, yol aynı)',
    'Diyalog yok (aynı kayıt, samePathname); çekmece ve taslak korunur',
    `planGörünür=${createdVisible}; sorguDeğişti=${urlChanged}; diyalogYok=${noDialog}; taslakKorundu=${queryKept}; native=${native.length}; hata=${errors.length}`,
    createdVisible && urlChanged && noDialog && queryKept && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-BACKUP: schedule form keyed by ?section= (default record) ----------
if (want('G5-BACKUP')) {
  const { ctx, page, errors, native } = await open('chromium', 'admin', { width: 1440, height: 900 });
  const daily = page.locator('#backup-daily-retention');
  const overviewTab = () => page.getByRole('link', { name: 'Genel bakış' }).filter({ visible: true }).first().click();
  await page.goto('/settings/data-management/backup-recovery?section=schedule'); await daily.waitFor(); await page.waitForTimeout(500);
  await overviewTab(); await page.waitForTimeout(500);
  const untouchedLeft = new URL(page.url()).search === '?section=overview' && await guardTitle(page) === null;
  await page.goBack(); await daily.waitFor(); await page.waitForTimeout(400);
  const original = await daily.inputValue();
  const changed = String(Number(original) === 9 ? 8 : 9);
  const r = await dirtyLeave(page, daily, changed, overviewTab, async () => new URL(page.url()).search === '?section=overview');
  await page.screenshot({ path: `${evidenceDir}/G5-BACKUP.png` });
  await page.goBack(); await daily.waitFor(); await page.waitForTimeout(400);
  await daily.fill(changed);
  await page.getByRole('button', { name: 'Zamanlamayı kaydet' }).click();
  await page.getByText('Zamanlama politikası kaydedildi.').waitFor({ timeout: 5000 }).catch(() => {});
  await overviewTab(); await page.waitForTimeout(500);
  const savedLeft = new URL(page.url()).search === '?section=overview' && await guardTitle(page) === null;
  record('G5-BACKUP', 'Yönetici (admin) 1440×900 yedekleme "Zamanlama": "Genel bakış" sekmesine geçiş (?section= değişir)',
    'Dokunulmamış geçer; değiştirilmiş saklama diyalog açar (sorgu bölümü seçer); kaydedilmiş politika serbestçe geçer',
    `dokunulmamışGeçti=${untouchedLeft}; ${dirtyText(r)}; kayıtSonrasıGeçti=${savedLeft}; native=${native.length}; hata=${errors.length}`,
    untouchedLeft && dirtyOk(r) && savedLeft && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-VISIT-SALE: sale from a started visit ------------------------------
if (want('G5-VISIT-SALE')) {
  const who = await newStaff('G5-VISIT-SALE');
  const visit = await start(who, await createVisit(who));
  const { ctx, page, errors, native } = await open('chromium', who, { width: 1440, height: 900 });
  const title = page.locator('#sale-title');
  await page.goto(`/jobs/${visit.id}/new-sale`);
  const found = await title.waitFor({ timeout: 8000 }).then(() => true, () => false);
  let r = { typedKept: false, title: null, kept: false, left: false }; let untouchedLeft = false;
  if (found) {
    await page.waitForTimeout(400);
    await listLink(page).click(); await page.waitForTimeout(400);
    untouchedLeft = page.url().endsWith('/jobs') && await guardTitle(page) === null;
    await page.goBack(); await title.waitFor(); await page.waitForTimeout(400);
    r = await dirtyLeave(page, title, 'VS001 ziyaret satışı', () => listLink(page).click(), async () => page.url().endsWith('/jobs'));
  }
  record('G5-VISIT-SALE', 'Personel 1440×900 başlamış ziyaretten satış kaydı', 'Dokunulmamış çıkar; yazılmış başlık diyalog açar, kal korur, kaydetmeden ayrıl çıkar',
    `formAçıldı=${found}; dokunulmamışÇıktı=${untouchedLeft}; ${dirtyText(r)}; native=${native.length}; hata=${errors.length}`,
    found && untouchedLeft && dirtyOk(r) && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G5-FOLLOW-UP: follow-up from a completed general task ------------------
async function completedTask(who) {
  const s = await login(who);
  let r = await api(who, 'POST', '/api/job-cards', { clientActionId: uuid(), type: 'GENERAL_TASK', title: `VS001 kaynak görev ${Date.now()}`, assignedTo: s.user.id, priority: 'normal' });
  if (r.status !== 201) throw new Error(`task ${r.status} ${JSON.stringify(r.body)}`);
  let job = r.body;
  job = await start(who, job);
  r = await api(who, 'POST', `/api/job-cards/${job.id}/submit-for-approval`, { clientActionId: uuid(), expectedVersion: job.version, note: 'VS001 tamamlandı', locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' } });
  if (r.status !== 200) throw new Error(`submit ${r.status} ${JSON.stringify(r.body)}`);
  r = await api('manager', 'POST', `/api/job-cards/${job.id}/approve`, { clientActionId: uuid(), expectedVersion: r.body.version ?? r.body.jobCard?.version });
  if (r.status !== 200) throw new Error(`approve ${r.status} ${JSON.stringify(r.body)}`);
  return job.id;
}
if (want('G5-FOLLOW-UP')) {
  const who = await newStaff('G5-FOLLOW-UP');
  const sourceId = await completedTask(who);
  // Follow-up creation is a management action.
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  const instructions = page.locator('#follow-up-instructions');
  await page.goto(`/jobs/new-follow-up?source=${sourceId}`);
  const found = await instructions.waitFor({ timeout: 8000 }).then(() => true, () => false);
  let r = { typedKept: false, title: null, kept: false, left: false }; let untouchedLeft = false;
  if (found) {
    await page.waitForTimeout(600);
    await listLink(page).click(); await page.waitForTimeout(400);
    untouchedLeft = page.url().endsWith('/jobs') && await guardTitle(page) === null;
    await page.goBack(); await instructions.waitFor(); await page.waitForTimeout(600);
    r = await dirtyLeave(page, instructions, 'VS001 takip talimatı', () => listLink(page).click(), async () => page.url().endsWith('/jobs'));
  }
  record('G5-FOLLOW-UP', 'Yönetici 1440×900 tamamlanmış görevden takip işi (?source=…)', 'Dokunulmamış çıkar (sayfanın doldurduğu öneriler sayılmaz); yazılmış talimat diyalog açar, kal korur, kaydetmeden ayrıl çıkar',
    `formAçıldı=${found}; dokunulmamışÇıktı=${untouchedLeft}; ${dirtyText(r)}; native=${native.length}; hata=${errors.length}`,
    found && untouchedLeft && dirtyOk(r) && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

for (const b of Object.values(browsers)) await b.close();
save(`guard-g5${only ? `-${only.join('-')}` : ''}`);
