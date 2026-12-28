// VISIT-SUBMIT-001 C: unsaved meeting draft asks before reload (beforeunload) on the real built stack.
import { chromium, webkit } from 'playwright';
import { createVisit, start, newStaff, login, webOrigin, evidenceDir, record, save } from './lib.mjs';

for (const [id, engine, viewport] of [['C-V07-chromium', chromium, { width: 1440, height: 1000 }], ['C-V07-webkit', webkit, { width: 390, height: 844 }]]) {
  const title = `VS001 ${id}`;
  const who = await newStaff(id);
  const job = await start(who, await createVisit(who, { title }));
  const browser = await engine.launch({ headless: true });
  const ctx = await browser.newContext({ baseURL: webOrigin, viewport, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', ...(viewport.width < 768 ? { hasTouch: true } : {}) });
  const s = await login(who); const [n, v] = s.cookie.split('=');
  await ctx.addCookies([{ name: n, value: v, domain: '127.0.0.1', path: '/', httpOnly: true }]);
  const page = await ctx.newPage();
  const dialogs = [];
  let accept = false;
  page.on('dialog', async (d) => { dialogs.push(d.type()); if (accept) await d.accept(); else await d.dismiss(); });
  const heading = () => page.getByRole('heading', { name: title, exact: true }).waitFor();
  await page.goto(`/jobs/${job.id}`); await heading(); await page.waitForTimeout(700);

  // 1. Clean page: reload proceeds without a prompt.
  await page.reload(); await heading(); await page.waitForTimeout(500);
  const cleanDialogs = dialogs.length;

  // 2. Dirty draft: reload is intercepted; dismiss keeps the page and the draft.
  await page.locator('[data-submit-gate-action]:visible').first().click();
  await page.locator('#meeting-summary').waitFor();
  await page.locator('#meeting-outcome').selectOption('POSITIVE');
  await page.locator('#meeting-summary').fill('VS001 C kaydedilmemiş taslak');
  await page.locator('button.drawer-close').click(); await page.waitForTimeout(300);
  await page.reload({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(800);
  const dirtyDialogs = dialogs.slice(cleanDialogs);
  const draftStatus = await page.locator('.meeting-draft-status').count();
  await page.locator('[data-submit-gate-action]:visible').first().click();
  const kept = await page.locator('#meeting-summary').inputValue().catch(() => null);
  await page.screenshot({ path: `${evidenceDir}/${id}-kept.png`, fullPage: false });

  // 3. Accepting the prompt leaves; the draft is discarded (no autosave, by design).
  accept = true;
  await page.reload().catch(() => {}); await heading(); await page.waitForTimeout(700);
  const afterAccept = await page.locator('.meeting-draft-status').count();

  record(id, `${viewport.width}x${viewport.height}: kaydedilmemiş taslakla yenileme`, 'Temizken uyarı yok; taslakta tarayıcı onayı; vazgeçince taslak korunur; onaylayınca sayfa yenilenir',
    `temiz yenilemede diyalog=${cleanDialogs}; taslakla diyaloglar=[${dirtyDialogs.join(',')}]; vazgeç sonrası taslak bildirimi=${draftStatus}, alan="${kept}"; onay sonrası taslak bildirimi=${afterAccept}`,
    cleanDialogs === 0 && dirtyDialogs.includes('beforeunload') && draftStatus === 1 && kept === 'VS001 C kaydedilmemiş taslak' && afterAccept === 0 ? 'PASS' : 'FAIL');
  await browser.close();
}
save('c-unload');
