// UI-GUARD-001 phase 5 real-build check: create screens, the query-keyed
// record, an in-page edit form and a job note. Runs on the VISIT-SUBMIT-001
// isolated harness exactly like guard-g1.mjs (copy into web/.visit-submit-001/,
// start env.mjs, same VS_EVIDENCE). Synthetic data only.
import { chromium, webkit } from 'playwright';
import { createVisit, login, newCustomer, newStaff, evidenceDir, record, save, webOrigin } from './lib.mjs';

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

for (const b of Object.values(browsers)) await b.close();
save(`guard-g5${only ? `-${only.join('-')}` : ''}`);
