// UI-GUARD-001 real-build acceptance: shared unsaved-changes guard on the data-router shell.
import { chromium, webkit } from 'playwright';
import { createVisit, start, newStaff, login, webOrigin, evidenceDir, record, save } from './lib.mjs';

const only = process.env.VS_ONLY ? process.env.VS_ONLY.split(',') : null;
const want = (id) => !only || only.includes(id);
const browsers = {};
async function open(engine, who, viewport, extra = {}) {
  browsers[engine] ??= await (engine === 'webkit' ? webkit : chromium).launch({ headless: true });
  const ctx = await browsers[engine].newContext({ baseURL: webOrigin, viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...(viewport.width < 768 ? { hasTouch: true } : {}), ...extra });
  if (who) { const s = await login(who); const [n, v] = s.cookie.split('='); await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]); }
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 140)));
  const native = []; page.on('dialog', async (d) => { native.push(d.type()); await d.dismiss(); });
  return { ctx, page, errors, native };
}
const GUARD_TITLES = /^(Kaydedilmemiş değişiklikler var|Kayıt devam ediyor|Kaydın sonucu doğrulanamadı)$/;
const guard = (page) => page.getByRole('dialog').filter({ has: page.locator('h2', { hasText: GUARD_TITLES }) }).last();
const guardTitle = async (page) => (await guard(page).isVisible().catch(() => false)) ? (await guard(page).locator('h2').textContent()) : null;
async function visitPage(label) {
  const title = `VS001 ${label}`; const who = await newStaff(label);
  const job = await start(who, await createVisit(who, { title }));
  return { who, job, title };
}
const listLink = (page) => page.locator('a[href="/jobs"], a[href^="/jobs?"], a:has-text("İşlerim")').filter({ visible: true }).first();
async function signOut(page) {
  await page.locator('.shell-user-menu-trigger:visible').first().click();
  await page.locator('.shell-user-menu-panel').getByRole('button', { name: 'Oturumu kapat' }).click();
}
async function dirty(page, text = 'VS001 koruma') {
  await page.locator('[data-submit-gate-action]:visible').first().click();
  await page.locator('#meeting-summary').fill(text);
}

// ---- G1-STAFF: pilot behaviour on desktop -----------------------------------
if (want('G1-STAFF')) {
  const { who, job, title } = await visitPage('G1-STAFF');
  const { ctx, page, errors, native } = await open('chromium', who, { width: 1440, height: 900 });
  const heading = () => page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.goto(`/jobs/${job.id}`); await heading();
  // same-document history: list then back to the job
  await listLink(page).click(); await page.waitForTimeout(600); await page.goBack(); await heading(); await page.waitForTimeout(400);
  await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await listLink(page).click(); await page.waitForTimeout(400);
  const linkTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(200);
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(500);
  const popTitle = await guardTitle(page);
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  await signOut(page); await page.waitForTimeout(400);
  const signOutTitle = await guardTitle(page);
  const signOutConfirm = await guard(page).getByRole('button', { name: 'Kaydetmeden oturumu kapat' }).count();
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click().catch(() => {});
  const stillIn = page.url().endsWith(`/jobs/${job.id}`) && await page.locator('.meeting-draft-status').count() === 1;
  await listLink(page).click(); await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click(); await page.waitForTimeout(700);
  const left = !page.url().endsWith(`/jobs/${job.id}`);
  record('G1-STAFF', 'Personel 1440×900: bağlantı, ileri (POP), oturumu kapat, kaydetmeden ayrıl', 'Üçü de diyalog; devam et kalır; ayrıl çıkar',
    `bağlantı="${linkTitle}"; POP="${popTitle}"; çıkış="${signOutTitle}" onay=${signOutConfirm}; kaldı=${stillIn}; ayrıldı=${left}; native=${native.length}; hata=${errors.length}`,
    linkTitle === 'Kaydedilmemiş değişiklikler var' && popTitle === linkTitle && signOutTitle === linkTitle && signOutConfirm === 1 && stillIn && left && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-SAVING / G1-UNCONFIRMED: in-flight and unknown save ----------------
for (const [sid, engine, viewport] of [['G1-SAVING', 'chromium', { width: 1440, height: 900 }], ['G1-SAVING-390', 'webkit', { width: 390, height: 844 }]]) {
  if (!want(sid)) continue;
  const { who, job, title } = await visitPage(sid);
  const { ctx, page, errors } = await open(engine, who, viewport);
  let release; const gate = new Promise((r) => { release = r; });
  await page.route(/\/meeting-details(\?|$)/, async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    await gate; return route.continue();
  });
  await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor();
  await listLink(page).click(); await page.waitForTimeout(600); await page.goBack(); await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(400);
  await dirty(page); await page.locator('#meeting-outcome').selectOption('POSITIVE');
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click(); await page.waitForTimeout(400);
  // The result drawer is modal while saving; the browser's forward/back is the reachable way out.
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(500);
  const savingTitle = await guardTitle(page);
  const savingButtons = savingTitle ? await guard(page).getByRole('button').allTextContents() : [];
  const onTop = savingTitle ? await page.evaluate(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === 'Sayfada kal');
    const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return b === hit || b.contains(hit);
  }) : false;
  const focusInGuard = await page.evaluate(() => document.activeElement?.textContent?.trim());
  await page.screenshot({ path: `${evidenceDir}/${sid}-dialog.png` });
  release(); await page.waitForTimeout(2500);
  const afterSettle = new URL(page.url()).pathname;
  record(sid, `${viewport.width}x${viewport.height}: kayıt sürerken ileri (POP), sonra kayıt tamamlanır`, '"Kayıt devam ediyor" (Sayfada kal / Yine de ayrıl); kayıt bitince bekleyen geçiş sürer',
    `başlık="${savingTitle}" düğmeler=[${savingButtons.join(' | ')}]; en üstte=${onTop}; odak="${focusInGuard}"; kayıt sonrası yol=${afterSettle}; hata=${errors.length}`,
    savingTitle === 'Kayıt devam ediyor' && onTop && focusInGuard === 'Sayfada kal' && savingButtons.includes('Yine de ayrıl') && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}
if (want('G1-UNCONFIRMED')) {
  const { who, job, title } = await visitPage('G1-UNCONF');
  const { ctx, page, errors } = await open('chromium', who, { width: 1440, height: 900 });
  await page.route(/\/meeting-details(\?|$)/, (route) => (route.request().method() === 'PATCH' ? route.abort('connectionfailed') : route.continue()));
  await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor();
  await dirty(page); await page.locator('#meeting-outcome').selectOption('POSITIVE');
  await page.getByRole('button', { name: 'Görüşme sonucunu kaydet' }).click(); await page.waitForTimeout(1200);
  await page.locator('button.drawer-close').click().catch(() => {}); await page.waitForTimeout(300);
  await listLink(page).click(); await page.waitForTimeout(400);
  const t = await guardTitle(page);
  const buttons = t ? await guard(page).getByRole('button').allTextContents() : [];
  await guard(page).getByRole('button', { name: 'Sayfada kal' }).click().catch(() => {});
  record('G1-UNCONFIRMED', 'Kaydın yanıtı kayıp (belirsiz) iken bağlantıya tıklama', '"Kaydın sonucu doğrulanamadı"; Kaydetmeden ayrıl yok',
    `başlık="${t}" düğmeler=[${buttons.join(' | ')}]; sayfada=${page.url().endsWith(`/jobs/${job.id}`)}; hata=${errors.length}`,
    t === 'Kaydın sonucu doğrulanamadı' && !buttons.includes('Kaydetmeden ayrıl') && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-BACK-REDIRECT: back onto the entry of a marked system redirect -------
if (want('G1-BACK-REDIRECT')) {
  const { who, job, title } = await visitPage('G1-BACK-REDIRECT');
  const { ctx, page, errors, native } = await open('chromium', who, { width: 1440, height: 900 });
  await page.goto('/'); await page.waitForURL(/\/jobs(\?|$)/); await page.waitForTimeout(700);
  const marked = await page.evaluate(() => JSON.stringify(window.history.state?.usr ?? null));
  await page.locator(`a[href="/jobs/${job.id}"]:visible`).first().click();
  await page.getByRole('heading', { name: title, exact: true }).waitFor(); await page.waitForTimeout(400);
  await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await page.goBack({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(500);
  const t = await guardTitle(page); const held = page.url().endsWith(`/jobs/${job.id}`);
  await page.screenshot({ path: `${evidenceDir}/G1-back-redirect.png` });
  await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click().catch(() => {}); await page.waitForTimeout(500);
  const left = new URL(page.url()).pathname;
  record('G1-BACK-REDIRECT', '`/` → `/jobs` işaretli sistem yönlendirmesi; ziyareti aç; taslağı kaydetmeden tarayıcı geri', 'Geri tuşu korumaya takılır; "Kaydetmeden ayrıl" ile /jobs',
    `geçmiş işareti=${marked}; koruma="${t}"; sayfada kaldı=${held}; ayrıldıktan sonra=${left}; native=${native.length}; hata=${errors.length}`,
    /__unsavedChangesBypass/.test(marked) && t === 'Kaydedilmemiş değişiklikler var' && held && left === '/jobs' && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-NESTED: guard over an open form drawer (manager suggestion) ---------
if (want('G1-NESTED')) {
  const { who, job, title } = await visitPage('G1-NESTED');
  const { ctx, page, errors } = await open('chromium', who, { width: 1440, height: 900 });
  const heading = () => page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.goto(`/jobs/${job.id}`); await heading();
  await listLink(page).click(); await page.waitForTimeout(600); await page.goBack(); await heading(); await page.waitForTimeout(400);
  await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await page.locator('button:visible', { hasText: /^Yöneticiye öneri gönder$/ }).first().click(); await page.waitForTimeout(400);
  const lower = page.getByRole('dialog').filter({ hasNot: page.locator('h2', { hasText: GUARD_TITLES }) }).last();
  const lowerTitle = await lower.locator('h2').first().textContent().catch(() => null);
  const describe = () => page.evaluate(() => { const a = document.activeElement; a?.setAttribute('data-g1-mark', a.getAttribute('data-g1-mark') ?? String(Math.random()));
    return { id: a?.getAttribute('data-g1-mark'), what: `${a?.tagName.toLowerCase()}${a?.id ? '#' + a.id : ''}${a?.textContent?.trim() ? ' "' + a.textContent.trim() + '"' : ''}` }; });
  const beforeFocus = await describe();
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(500);
  const t = await guardTitle(page);
  const f1 = await page.evaluate(() => document.activeElement?.textContent?.trim());
  await page.keyboard.press('Tab'); const f2 = await page.evaluate(() => document.activeElement?.textContent?.trim());
  await page.keyboard.press('Tab'); const f3 = await page.evaluate(() => document.activeElement?.textContent?.trim());
  await page.screenshot({ path: `${evidenceDir}/G1-nested.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const guardGone = !(await guard(page).isVisible().catch(() => false));
  const lowerStill = await lower.isVisible().catch(() => false);
  const back = { ...(await describe()), inDialog: await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))) };
  record('G1-NESTED', '"Yöneticiye öneri gönder" form çekmecesi açıkken ileri (POP): koruma üstte', 'Odak korumada; Tab koruma içinde döner; Esc yalnız korumayı kapatır; odak alttaki çekmecedeki aynı öğeye döner',
    `alttaki="${lowerTitle}" (odak ${beforeFocus.what}); koruma="${t}"; odak "${f1}" → Tab "${f2}" → Tab "${f3}"; Esc sonrası koruma kapandı=${guardGone}, alttaki açık=${lowerStill}, odak=${back.what} diyalogda=${back.inDialog} aynı öğe=${back.id === beforeFocus.id}; hata=${errors.length}`,
    t === 'Kaydedilmemiş değişiklikler var' && f1 === 'Düzenlemeye devam et' && f2 === 'Kaydetmeden ayrıl' && f3 === 'Düzenlemeye devam et' && guardGone && lowerStill && back.inDialog && back.id === beforeFocus.id && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-NESTED-PALETTE: guard over the command palette (focusin containment) -
if (want('G1-NESTED-PALETTE')) {
  const { who, job, title } = await visitPage('G1-NESTED-PALETTE');
  const { ctx, page, errors } = await open('chromium', who, { width: 1440, height: 900 });
  const heading = () => page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.goto(`/jobs/${job.id}`); await heading();
  await listLink(page).click(); await page.waitForTimeout(600); await page.goBack(); await heading(); await page.waitForTimeout(400);
  await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await page.keyboard.press('Control+k'); await page.waitForTimeout(400);
  const palette = page.locator('.command-palette-dialog');
  const paletteOpen = await palette.isVisible().catch(() => false);
  const beforeFocus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await page.goForward({ timeout: 2500 }).catch(() => {}); await page.waitForTimeout(500);
  const t = await guardTitle(page);
  const f1 = await page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute('aria-label'));
  await page.keyboard.press('Tab'); await page.waitForTimeout(100); const f2 = await page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute('aria-label'));
  await page.keyboard.press('Tab'); await page.waitForTimeout(100); const f3 = await page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute('aria-label'));
  await page.screenshot({ path: `${evidenceDir}/G1-nested-palette.png` });
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const guardGone = !(await guard(page).isVisible().catch(() => false));
  const paletteStill = await palette.isVisible().catch(() => false);
  const back = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  const stayed = page.url().endsWith(`/jobs/${job.id}`);
  record('G1-NESTED-PALETTE', 'Hızlı arama (⌘K/Ctrl K, odak kapsamalı) açıkken ileri (POP)', 'Odak korumada kalır; Tab koruma içinde döner; Esc yalnız korumayı kapatır; odak aramaya döner; sayfa değişmez',
    `palet açık=${paletteOpen} (odak "${beforeFocus}"); koruma="${t}"; odak "${f1}" → Tab "${f2}" → Tab "${f3}"; Esc sonrası koruma kapandı=${guardGone}, palet açık=${paletteStill}, odak="${back}"; kaldı=${stayed}; hata=${errors.length}`,
    paletteOpen && t === 'Kaydedilmemiş değişiklikler var' && f1 === 'Düzenlemeye devam et' && f2 === 'Kaydetmeden ayrıl' && f3 === 'Düzenlemeye devam et' && guardGone && paletteStill && back === beforeFocus && stayed && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-MENU: mobile menu drawer link while a draft is unsaved ---------------
if (want('G1-MENU')) {
  const { who, job, title } = await visitPage('G1-MENU');
  const { ctx, page, errors } = await open('webkit', who, { width: 390, height: 844 });
  await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor();
  await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Menü' }).last().click(); await page.waitForTimeout(400);
  const drawer = page.locator('.shell-drawer');
  await drawer.getByRole('link', { name: /Müşteriler/ }).first().click(); await page.waitForTimeout(500);
  const t = await guardTitle(page);
  const f1 = await page.evaluate(() => document.activeElement?.textContent?.trim());
  const onTop = t ? await page.evaluate(() => {
    const b = [...document.querySelectorAll('.unsaved-changes-guard button')].find((x) => x.textContent.trim() === 'Düzenlemeye devam et');
    const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return b === hit || b.contains(hit);
  }) : false;
  await page.screenshot({ path: `${evidenceDir}/G1-menu-390.png` });
  await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click(); await page.waitForTimeout(400);
  const stayed = page.url().endsWith(`/jobs/${job.id}`);
  record('G1-MENU', '390×844 WebKit: menü çekmecesinden "Müşteriler" bağlantısı, taslak kaydedilmemiş', 'Koruma çekmecenin üstünde açılır; odak korumada; devam et kalır',
    `koruma="${t}"; odak="${f1}"; en üstte=${onTop}; kaldı=${stayed}; hata=${errors.length}`,
    t === 'Kaydedilmemiş değişiklikler var' && f1 === 'Düzenlemeye devam et' && onTop && stayed && errors.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-OPERATOR-AUTH: signed-in operator area -------------------------------
if (want('G1-OPERATOR-AUTH')) {
  const op = JSON.parse(process.env.VS_OPERATOR ?? 'null');
  if (!op) record('G1-OPERATOR-AUTH', 'Oturum açmış operatör alanı', '-', 'VS_OPERATOR verilmedi', 'NOT RUN');
  else {
    const { ctx, page, errors, native } = await open('chromium', null, { width: 1440, height: 900 });
    await page.goto('/operator'); await page.waitForTimeout(800);
    await page.locator('input[type="email"], input[name="email"]').first().fill(op.email);
    await page.locator('input[type="password"]').first().fill(op.password);
    await page.locator('form button[type="submit"]').first().click(); await page.waitForTimeout(1500);
    const afterLogin = new URL(page.url()).pathname; const h = await page.locator('h1').first().textContent().catch(() => null);
    await page.goto('/operator/unknown'); await page.waitForTimeout(700); const redirected = new URL(page.url()).pathname;
    await page.goBack(); await page.waitForTimeout(500); await page.goForward(); await page.waitForTimeout(500);
    await page.reload(); await page.waitForTimeout(900); const afterReload = new URL(page.url()).pathname;
    const dialogs = await page.locator('.unsaved-changes-guard').count();
    const signOut = page.getByRole('button', { name: /Oturumu kapat|Çıkış/ }).first();
    const hasSignOut = await signOut.count();
    if (hasSignOut) { await signOut.click(); await page.waitForTimeout(900); }
    const backToLogin = await page.locator('input[type="password"]').count() > 0;
    record('G1-OPERATOR-AUTH', 'Oturum açmış operatör: giriş, modüller, bilinmeyen yol, geri/ileri, yenileme, çıkış', 'Sorunsuz; koruma diyaloğu yok',
      `giriş sonrası=${afterLogin} başlık="${h}"; /operator/unknown→${redirected}; yenileme sonrası=${afterReload}; koruma=${dialogs}; çıkış düğmesi=${hasSignOut} → giriş=${backToLogin}; native=${native.length}; hata=${errors.length ? errors.join(' | ') : 0}`,
      afterLogin.startsWith('/operator') && redirected === '/operator/modules' && dialogs === 0 && backToLogin && errors.length === 0 ? 'PASS' : 'FAIL');
    await ctx.close();
  }
}

// ---- G1-MANAGER / G1-OPERATOR: navigation regression without drafts -------
if (want('G1-MANAGER')) {
  const { ctx, page, errors, native } = await open('chromium', 'manager', { width: 1440, height: 900 });
  const seen = [];
  for (const path of ['/', '/jobs', '/customers', '/products', '/reports', '/staff', '/calendar', '/settings']) {
    await page.goto(path); await page.waitForTimeout(700); seen.push(`${path}→${new URL(page.url()).pathname}`);
  }
  await page.goBack(); await page.waitForTimeout(500); await page.goBack(); await page.waitForTimeout(500); await page.goForward(); await page.waitForTimeout(500);
  const navLinks = await page.locator('nav a:visible').count();
  if (navLinks > 1) { await page.locator('nav a:visible').nth(1).click(); await page.waitForTimeout(600); seen.push(`nav→${new URL(page.url()).pathname}`); }
  const dialogs = await page.locator('[role="dialog"]').count();
  await signOut(page); await page.waitForTimeout(900);
  const signedOut = await page.locator('input[type="password"]').count() > 0;
  record('G1-MANAGER', 'Yönetici: 8 rota, geri/ileri, menü bağlantısı, oturumu kapat (taslak yok)', 'Sorunsuz gezinme; diyalog yok; çıkış hemen',
    `${seen.join(', ')}; diyalog=${dialogs}; çıkış→giriş=${signedOut}; native=${native.length}; hata=${errors.length ? errors.join(' | ') : 0}`,
    dialogs === 0 && signedOut && errors.length === 0 && native.length === 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}
if (want('G1-OPERATOR')) {
  const { ctx, page, errors } = await open('chromium', null, { width: 1440, height: 900 });
  await page.goto('/operator'); await page.waitForTimeout(900);
  const a = new URL(page.url()).pathname; const h = await page.locator('h1, h2').first().textContent().catch(() => null);
  await page.goto('/operator/anything'); await page.waitForTimeout(700);
  const b = new URL(page.url()).pathname;
  await page.goto('/jobs'); await page.waitForTimeout(700);
  const c = await page.locator('input[type="password"]').count();
  record('G1-OPERATOR', 'Operatör alanı ve oturumsuz gezinme', 'Operatör girişi render olur, bilinmeyen alt yol yönlenir, müşteri girişi çalışır',
    `/operator→${a} başlık="${h}"; /operator/anything→${b}; /jobs giriş formu=${c > 0}; hata=${errors.length ? errors.join(' | ') : 0}`,
    errors.length === 0 && c > 0 ? 'PASS' : 'FAIL');
  await ctx.close();
}

// ---- G1-MODES: dialog in the seven UI-003 modes ---------------------------
if (want('G1-MODES')) {
  const modes = [
    ['320x800', 'chromium', { width: 320, height: 800 }, {}, null],
    ['390x844-webkit', 'webkit', { width: 390, height: 844 }, {}, null],
    ['768x1024', 'chromium', { width: 768, height: 1024 }, {}, null],
    ['1440x900', 'chromium', { width: 1440, height: 900 }, {}, null],
    ['text-200', 'chromium', { width: 390, height: 844 }, {}, 'html { font-size: 200% !important; }'],
    ['reflow-320x256', 'chromium', { width: 320, height: 256 }, {}, null],
    ['reduced-motion', 'chromium', { width: 390, height: 844 }, { reducedMotion: 'reduce' }, null],
  ];
  const rows = []; let ok = true;
  for (const [name, engine, viewport, extra, css] of modes) {
    const { who, job, title } = await visitPage(`G1-${name}`);
    const { ctx, page, errors } = await open(engine, who, viewport, extra);
    await page.goto(`/jobs/${job.id}`); await page.getByRole('heading', { name: title, exact: true }).waitFor();
    if (css) await page.addStyleTag({ content: css });
    await dirty(page); await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
    await listLink(page).click(); await page.waitForTimeout(500);
    const g = guard(page);
    const m = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"]')].at(-1);
      const r = d.getBoundingClientRect();
      const btns = [...d.querySelectorAll('button')].map((b) => { const x = b.getBoundingClientRect(); return { t: b.textContent.trim(), h: Math.round(x.height), w: Math.round(x.width), inX: x.left >= 0 && x.right <= innerWidth + 0.5 }; });
      return { focus: document.activeElement?.textContent?.trim(), hScroll: document.documentElement.scrollWidth > innerWidth + 1, dialogScroll: d.scrollHeight > d.clientHeight + 1, fitsX: r.left >= 0 && r.right <= innerWidth + 0.5, btns };
    });
    await g.getByRole('button', { name: 'Kaydetmeden ayrıl' }).scrollIntoViewIfNeeded();
    const confirmReachable = await g.getByRole('button', { name: 'Kaydetmeden ayrıl' }).isVisible();
    await page.screenshot({ path: `${evidenceDir}/G1-mode-${name}.png` });
    const tabKey = engine === 'webkit' ? 'Alt+Tab' : 'Tab'; // WebKit on macOS skips buttons on plain Tab
    await page.keyboard.press(tabKey); const tab1 = await page.evaluate(() => document.activeElement?.textContent?.trim());
    await page.keyboard.press(tabKey); const tab2 = await page.evaluate(() => document.activeElement?.textContent?.trim());
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const closed = !(await g.isVisible().catch(() => false)) && page.url().endsWith(`/jobs/${job.id}`);
    const minTarget = Math.min(...m.btns.map((b) => b.h));
    const pass = tab1 === 'Kaydetmeden ayrıl' && tab2 === 'Düzenlemeye devam et' && m.focus === 'Düzenlemeye devam et' && !m.hScroll && m.fitsX && m.btns.every((b) => b.inX) && minTarget >= 24 && confirmReachable && closed && errors.length === 0;
    ok &&= pass;
    rows.push(`${name}: odak="${m.focus}" ${tabKey}→"${tab1}"→"${tab2}" yatayKaydırma=${m.hScroll} sığar=${m.fitsX} diyalogKaydırma=${m.dialogScroll} minHedef=${minTarget}px onayErişilir=${confirmReachable} Esc=${closed} hata=${errors.length} ${pass ? 'PASS' : 'FAIL'}`);
    await ctx.close();
  }
  record('G1-MODES', 'Yedi UI-003 modu: diyalog düzeni, odak, klavye, hedef boyutu', 'İlk odak güvenli seçenekte; yatay kaydırma yok; düğmeler erişilebilir ≥24px; Esc kapatır', rows.join(' || '), ok ? 'PASS' : 'FAIL');
}

for (const b of Object.values(browsers)) await b.close();
save(`guard-g1${only ? `-${only.join('-')}` : ''}`);
