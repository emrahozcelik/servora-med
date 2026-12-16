// UI-GUARD-001 phase 4 real-build check: weekly report draft and contact edit.
// Runs on the VISIT-SUBMIT-001 isolated harness exactly like guard-g1.mjs
// (copy into web/.visit-submit-001/, start env.mjs, same VS_EVIDENCE).
import { chromium, webkit } from 'playwright';
import { api, login, newCustomer, newStaff, uuid, webOrigin, evidenceDir, record, save } from './lib.mjs';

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
async function signOut(page) {
  await page.locator('.shell-user-menu-trigger:visible').first().click();
  await page.locator('.shell-user-menu-panel').getByRole('button', { name: 'Oturumu kapat' }).click();
}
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
async function weeklyReport(label) {
  const who = await newStaff(label);
  const r = await api(who, 'POST', '/api/job-cards/weekly-reports', { clientActionId: uuid(), periodStart: mondayIstanbul() });
  if (r.status !== 201) throw new Error(`weekly create ${r.status} ${JSON.stringify(r.body)}`);
  const jobId = r.body.jobCardId ?? r.body.jobCard?.id ?? r.body.id;
  return { who, jobId };
}
const summary = (page) => page.locator('#weekly-summary');

// ---- G4-WEEKLY: link, POP and sign-out held; a saved draft leaves freely ----
if (want('G4-WEEKLY')) {
  const { who, jobId } = await weeklyReport('G4-WEEKLY');
  const { ctx, page, errors, native } = await open('chromium', who, { width: 1440, height: 900 });
  await page.goto(`/jobs/${jobId}`); await summary(page).waitFor();
  await listLink(page).click(); await page.waitForTimeout(500); await page.goBack(); await summary(page).waitFor(); await page.waitForTimeout(300);
  await summary(page).fill('VS001 haftalık özet, kaydedilmedi');
  await listLink(page).click(); await page.waitForTimeout(400);
  const linkTitle = await guardTitle(page);
  await page.screenshot({ path: `${evidenceDir}/G4-WEEKLY.png` });
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(200);
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const popTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  await signOut(page); await page.waitForTimeout(400);
  const signOutConfirm = await guard(page).getByRole('button', { name: 'Kaydetmeden oturumu kapat' }).count();
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  const kept = page.url().endsWith(`/jobs/${jobId}`) && await summary(page).inputValue() === 'VS001 haftalık özet, kaydedilmedi';
  await page.getByRole('button', { name: 'Taslağı kaydet' }).click();
  await page.getByText('Taslak kaydedildi.').waitFor();
  await listLink(page).click(); await page.waitForTimeout(500);
  const leftAfterSave = page.url().endsWith('/jobs') && await guardTitle(page) === null;
  record('G4-WEEKLY', 'Personel 1440×900 haftalık rapor taslağı: bağlantı, ileri (POP), oturumu kapat; kaydettikten sonra bağlantı',
    'Üçü de diyalog; devam et metni korur; kaydedilmiş taslak serbestçe ayrılır',
    `bağlantı="${linkTitle}"; POP="${popTitle}"; çıkışOnay=${signOutConfirm}; korundu=${kept}; kayıtSonrasıAyrıldı=${leftAfterSave}; native=${native.length}; hata=${errors.length}`,
    linkTitle === 'Kaydedilmemiş değişiklikler var' && popTitle === linkTitle && signOutConfirm === 1 && kept && leftAfterSave && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G4-WEEKLY-SAVING-390: in-flight draft save over the mobile sticky bar ----
if (want('G4-WEEKLY-SAVING-390')) {
  const { who, jobId } = await weeklyReport('G4-WEEKLY-SAVING-390');
  const { ctx, page, errors } = await open('webkit', who, { width: 390, height: 844 });
  let release; const gate = new Promise((r) => { release = r; });
  await page.route(/\/weekly-report(\?|$)/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await gate; return route.continue();
  });
  await page.goto(`/jobs/${jobId}`); await summary(page).waitFor();
  await listLink(page).click(); await page.waitForTimeout(500); await page.goBack(); await summary(page).waitFor(); await page.waitForTimeout(300);
  await summary(page).fill('VS001 mobil özet');
  await page.getByRole('button', { name: 'Taslağı kaydet' }).click(); await page.waitForTimeout(300);
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const title = await guardTitle(page);
  const onTop = await guardOnTop(page, 'Yine de ayrıl');
  await page.screenshot({ path: `${evidenceDir}/G4-WEEKLY-SAVING-390.png` });
  release();
  await page.waitForURL(/\/jobs$/, { timeout: 5000 }).catch(() => {});
  const continued = page.url().endsWith('/jobs') && await guardTitle(page) === null;
  record('G4-WEEKLY-SAVING-390', 'Personel WebKit 390×844: taslak kaydı sürerken ileri (POP), sonra kayıt tamamlanır',
    '"Kayıt devam ediyor" yapışkan çubuğun üstünde; kayıt bitince ayrılış sürer',
    `başlık="${title}"; enÜstte=${onTop}; sürdü=${continued}; hata=${errors.length}`,
    title === 'Kayıt devam ediyor' && onTop && continued && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G4-CONTACT / G4-CONTACT-390: contact edit ------------------------------
async function contactRecord() {
  const customerId = await newCustomer('staff');
  const r = await api('manager', 'POST', `/api/customers/${customerId}/contacts`, { name: 'VS001 Sentetik Kişi', title: 'Dr', phone: null, email: null });
  if (r.status !== 201 && r.status !== 200) throw new Error(`contact create ${r.status} ${JSON.stringify(r.body)}`);
  return { customerId, contactId: r.body.id };
}
const contactTitle = (page) => page.locator('#contact-title');
if (want('G4-CONTACT')) {
  const { customerId, contactId } = await contactRecord();
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  const contactPath = `/customers/${customerId}/contacts/${contactId}`;
  await page.goto(contactPath); await contactTitle(page).waitFor();
  await contactTitle(page).fill('Başhekim');
  await page.getByRole('button', { name: 'Vazgeç' }).click(); await page.waitForTimeout(400);
  const cancelTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(200);
  const kept = page.url().endsWith(contactPath) && await contactTitle(page).inputValue() === 'Başhekim';
  await contactTitle(page).fill('Dr');
  await page.getByRole('button', { name: 'Vazgeç' }).click(); await page.waitForTimeout(500);
  const revertedLeft = page.url().endsWith(`/customers/${customerId}`) && await guardTitle(page) === null;
  await page.goBack(); await contactTitle(page).waitFor();
  await contactTitle(page).fill('Başhekim');
  await page.getByRole('button', { name: 'Bilgileri kaydet' }).click();
  await page.locator('.contact-save-status').getByText('Kaydedildi').waitFor();
  await page.getByRole('button', { name: 'Vazgeç' }).click(); await page.waitForTimeout(500);
  const savedLeft = page.url().endsWith(`/customers/${customerId}`) && await guardTitle(page) === null;
  record('G4-CONTACT', 'Yönetici 1440×900 ilgili kişi: Vazgeç; geri alınan değer; kaydettikten sonra Vazgeç',
    'Değişiklik varken diyalog; aynı değere dönünce ve kayıttan sonra serbest',
    `vazgeç="${cancelTitle}"; korundu=${kept}; geriAlınıncaAyrıldı=${revertedLeft}; kayıtSonrasıAyrıldı=${savedLeft}; native=${native.length}; hata=${errors.length}`,
    cancelTitle === 'Kaydedilmemiş değişiklikler var' && kept && revertedLeft && savedLeft && native.length === 0 && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}
if (want('G4-CONTACT-390')) {
  const { customerId, contactId } = await contactRecord();
  const { ctx, page, errors } = await open('webkit', 'manager', { width: 390, height: 844 });
  const contactPath = `/customers/${customerId}/contacts/${contactId}`;
  await page.goto(contactPath); await contactTitle(page).waitFor();
  await page.getByRole('button', { name: 'Vazgeç' }).click(); await page.waitForURL(new RegExp(`/customers/${customerId}$`));
  await page.goBack(); await contactTitle(page).waitFor();
  await contactTitle(page).fill('Başhekim');
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(400);
  const title = await guardTitle(page);
  const onTop = await guardOnTop(page, 'Kaydetmeden ayrıl');
  await page.screenshot({ path: `${evidenceDir}/G4-CONTACT-390.png` });
  await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click(); await page.waitForTimeout(500);
  const left = page.url().endsWith(`/customers/${customerId}`);
  record('G4-CONTACT-390', 'Yönetici WebKit 390×844 ilgili kişi: ileri (POP)', 'Diyalog en üstte; kaydetmeden ayrıl çıkar',
    `başlık="${title}"; enÜstte=${onTop}; ayrıldı=${left}; hata=${errors.length}`,
    title === 'Kaydedilmemiş değişiklikler var' && onTop && left && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

for (const b of Object.values(browsers)) await b.close();
save(`guard-g4${only ? `-${only.join('-')}` : ''}`);
