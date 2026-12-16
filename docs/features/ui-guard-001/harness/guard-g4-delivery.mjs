// UI-GUARD-001 phase 4 real-build check: the SALE delivery-attempt drawer.
//
// Runs the real web entry (index.html -> src/main.tsx, data-router shell,
// AppShell, production CSS) under Vite with the SALE-003.1C mocked API
// boundary. The fixtures, API routes and drawer helpers are not copied into
// the repository: `build-g4-delivery.sh` concatenates them from
// web/scripts/sale-003-1c-delivery-attempt-capture.mjs in front of this file
// into web/.ui-guard-g4/ (a local, uncommitted copy). Run from web/:
//   sh ../docs/features/ui-guard-001/harness/build-g4-delivery.sh
//   GUARD_EVIDENCE=/absolute/output node .ui-guard-g4/guard-g4-delivery.mjs
//
// The leave is a same-document browser forward (POP): with the drawer open,
// in-app links are behind the drawer mask, so history navigation is how a
// user leaves the page.
import { chromium as guardChromium, webkit as guardWebkit } from 'playwright';

const guardEvidence = resolve(process.env.GUARD_EVIDENCE ?? '.ui-evidence/ui-guard-g4-delivery');
mkdirSync(guardEvidence, { recursive: true });
const GUARD_TITLES = /^(Kaydedilmemiş değişiklikler var|Kayıt devam ediyor|Kaydın sonucu doğrulanamadı)$/;
const guard = (page) => page.getByRole('dialog').filter({ has: page.locator('h2', { hasText: GUARD_TITLES }) }).last();
const guardTitle = async (page) => (await guard(page).isVisible().catch(() => false))
  ? (await guard(page).locator('h2').textContent()) : null;
const results = [];
function recordCase(id, scenario, expected, observed, pass) {
  results.push({ id, scenario, expected, observed, status: pass ? 'PASS' : 'FAIL' });
}
const drawerForm = (page) => page.locator('[data-sale-delivery-attempt-form="true"]');
const noteField = (page) => page.locator('[data-sale-delivery-attempt-form="true"] textarea[id$="-note"]');

/** Sale page with one same-document entry behind it: /jobs/:sale -> /jobs -> back. */
async function saleWithForwardEntry(browser, url, variant, entry) {
  const opened = await openScenario(browser, url, entry, variant);
  const { page } = opened;
  await page.locator('a[href="/jobs"]').filter({ visible: true }).first().click();
  await page.waitForURL(/\/jobs$/);
  await page.goBack();
  await page.locator('[data-sale-delivery-section="ready"]').waitFor();
  return opened;
}
async function leaveForward(page) {
  await page.goForward({ timeout: 2500 }).catch(() => {});
  await page.waitForTimeout(400);
}
/** The guard dialog is the top layer at its confirm button (not under the drawer or sticky bars). */
async function guardOnTop(page, label) {
  return page.evaluate((name) => {
    const button = Array.from(document.querySelectorAll('.unsaved-changes-guard button'))
      .find((node) => node.textContent?.trim() === name);
    if (!button) return false;
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit && button.contains(hit)) && box.right <= window.innerWidth && box.left >= 0;
  }, label);
}

const firstAttempt = continuity({ availableAction: 'OPEN_FIRST' });
const guardVite = await createServer({
  server: { host: '127.0.0.1', port: 0, fs: { allow: [repoRoot, ...(existsSync(resolve(scriptDir, '../node_modules')) ? [realpathSync(resolve(scriptDir, '../node_modules'))] : [])] } },
  logLevel: 'error',
});
const engines = {};
try {
  await guardVite.listen();
  const url = 'http://127.0.0.1:' + guardVite.httpServer.address().port;
  engines.chromium = await guardChromium.launch();
  engines.webkit = await guardWebkit.launch();

  // G4-DELIVERY-DIRTY: untouched passes, edited asks, stay keeps the input, leave goes.
  for (const [id, engine, variant] of [
    ['G4-DELIVERY-DIRTY', 'chromium', { width: 1440, height: 900 }],
    ['G4-DELIVERY-DIRTY-390', 'webkit', { width: 390, height: 844 }],
  ]) {
    const { page, context, counters } = await saleWithForwardEntry(engines[engine], url, variant, { continuity: firstAttempt });
    await openDrawer(page);
    await leaveForward(page);
    const untouchedLeft = page.url().endsWith('/jobs') && await guardTitle(page) === null;
    await page.goBack(); await page.locator('[data-sale-delivery-section="ready"]').waitFor();
    await openDrawer(page);
    await noteField(page).fill('Kapıda bırakıldı');
    await leaveForward(page);
    const title = await guardTitle(page);
    const onTop = await guardOnTop(page, 'Kaydetmeden ayrıl');
    await page.screenshot({ path: `${guardEvidence}/${id}.png` });
    await guard(page).getByRole('button', { name: 'Düzenlemeye devam et' }).click();
    await page.waitForTimeout(300);
    const stayed = page.url().endsWith('/jobs/' + saleId) && await drawerForm(page).isVisible()
      && await noteField(page).inputValue() === 'Kapıda bırakıldı';
    await leaveForward(page);
    await guard(page).getByRole('button', { name: 'Kaydetmeden ayrıl' }).click();
    await page.waitForTimeout(500);
    const left = page.url().endsWith('/jobs');
    const pass = untouchedLeft && title === 'Kaydedilmemiş değişiklikler var' && onTop && stayed && left
      && counters.errors.length === 0 && counters.posts.length === 0;
    recordCase(id, `${engine} ${variant.width}x${variant.height}: açık çekmece, ileri (POP)`,
      'Dokunulmamış çekmece ayrılır; not yazılınca diyalog en üstte; devam et girdiyi korur; ayrıl çıkar',
      `dokunulmamışAyrıldı=${untouchedLeft}; başlık="${title}"; enÜstte=${onTop}; kaldı=${stayed}; ayrıldı=${left}; post=${counters.posts.length}; hata=${counters.errors.length}`, pass);
    await context.close();
  }

  // G4-DELIVERY-SAVING: in-flight POST holds the leave; the commit continues it.
  {
    const { page, context, counters } = await saleWithForwardEntry(engines.chromium, url, { width: 1440, height: 900 },
      { continuity: firstAttempt, postOutcome: 'success' });
    let release; const gate = new Promise((done) => { release = done; });
    await page.route('**/api/job-cards/*/delivery-attempts', async (route) => { await gate; await route.fallback(); });
    await openDrawer(page);
    await submitDrawer(page);
    await page.waitForTimeout(200);
    await leaveForward(page);
    const title = await guardTitle(page);
    release();
    await page.waitForURL(/\/jobs$/, { timeout: 4000 }).catch(() => {});
    const continued = page.url().endsWith('/jobs') && await guardTitle(page) === null;
    const pass = title === 'Kayıt devam ediyor' && continued && counters.posts.length === 1 && counters.errors.length === 0;
    recordCase('G4-DELIVERY-SAVING', 'chromium 1440x900: istek sürerken ileri (POP), sonra 201',
      '"Kayıt devam ediyor"; sunucu onayından sonra ayrılış kendiliğinden sürer',
      `başlık="${title}"; sürdü=${continued}; post=${counters.posts.length}; hata=${counters.errors.length}`, pass);
    await context.close();
  }

  // G4-DELIVERY-UNCONFIRMED: a lost answer keeps the exact retry here only.
  {
    const { page, context, counters } = await saleWithForwardEntry(engines.chromium, url, { width: 1440, height: 900 },
      { continuity: firstAttempt });
    await page.route('**/api/job-cards/*/delivery-attempts', (route) => route.abort('failed'));
    await openDrawer(page);
    await submitDrawer(page);
    await page.getByText('İşlemin sonucu doğrulanamadı', { exact: false }).first().waitFor();
    await leaveForward(page);
    const title = await guardTitle(page);
    await page.screenshot({ path: `${guardEvidence}/G4-DELIVERY-UNCONFIRMED.png` });
    await guard(page).getByRole('button', { name: 'Sayfada kal' }).click();
    await page.waitForTimeout(300);
    const retry = await drawerForm(page).locator('button[type="submit"]').textContent();
    const stayed = page.url().endsWith('/jobs/' + saleId) && retry?.trim() === 'Tekrar dene';
    const pass = title === 'Kaydın sonucu doğrulanamadı' && stayed && counters.errors.length === 0;
    recordCase('G4-DELIVERY-UNCONFIRMED', 'chromium 1440x900: yanıt kayboldu, ileri (POP)',
      '"Kaydın sonucu doğrulanamadı"; sayfada kal "Tekrar dene" ile kalır',
      `başlık="${title}"; kaldı=${stayed}; hata=${counters.errors.length}`, pass);
    await context.close();
  }
} finally {
  writeFileSync(resolve(guardEvidence, 'guard-g4-delivery.json'), JSON.stringify({ results }, null, 2) + '\n');
  for (const engine of Object.values(engines)) await engine.close();
  await guardVite.close();
}
for (const row of results) console.log(`${row.status} ${row.id}: ${row.observed}`);
if (results.some((row) => row.status !== 'PASS')) process.exitCode = 1;
