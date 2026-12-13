/**
 * UI-009 P-02.3 focused routed AppShell acceptance runner.
 *
 * Covers the two owner-approved pilot surfaces inside the real routed AppShell
 * with deterministic synthetic API fixtures:
 *   1. CRM Contact Edit (`/customers/:customerId/contacts/:contactId`, MANAGER)
 *   2. Staff Change Request Drawer (`/jobs/:jobId`, STAFF)
 *
 * Usage:
 *   cd web && npm run build && node scripts/ui-009-p02-3-acceptance.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { preview } from 'vite';

const webRoot = resolve(process.env.P023_WEB_ROOT ?? fileURLToPath(new URL('../', import.meta.url)));
const outDir = resolve(process.env.P023_EVIDENCE_DIR ?? resolve(webRoot, '../docs/evidence/ui-009-p02-3'));

function resolveGitSha(cwd) {
  if (process.env.P023_SOURCE_SHA) return process.env.P023_SOURCE_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unavailable';
  }
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

import { MODES, setupRoutedPage, jobId, contactId, customerId } from './ui-009-p02-pilots.mjs';

async function measureRegion(page, regionSelector, controlSelectors, bottomActionSelector) {
  return page.evaluate(({ regionSelector, controlSelectors, bottomActionSelector }) => {
    const region = document.querySelector(regionSelector);
    if (!region) throw new Error(`Region not found: ${regionSelector}`);
    const drawer = document.querySelector('.form-drawer');
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const regionOverflow = region.scrollWidth > region.clientWidth + 1;
    const drawerOverflow = drawer ? drawer.scrollWidth > drawer.clientWidth + 1 : false;

    const controls = {};
    const targetViolations = [];
    for (const [key, sel] of Object.entries(controlSelectors)) {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`Control not found: ${key} (${sel})`);
      const rect = el.getBoundingClientRect();
      const width = Math.round(rect.width * 100) / 100;
      const height = Math.round(rect.height * 100) / 100;
      controls[key] = { width, height };
      if (width < 43.99 || height < 43.99) {
        targetViolations.push({ key, width, height });
      }
    }

    // Scroll bottom primary action into view and verify 5-point hit test and non-occlusion.
    const action = document.querySelector(bottomActionSelector);
    if (!action) throw new Error(`Bottom action not found: ${bottomActionSelector}`);
    action.scrollIntoView({ block: 'center', inline: 'nearest' });
    const ar = action.getBoundingClientRect();
    const bottomNav = document.querySelector('.mobile-bottom-nav, nav.bottom-nav');
    const bottomNavTop = bottomNav ? bottomNav.getBoundingClientRect().top : window.innerHeight;
    const effectiveBottom = drawer ? window.innerHeight : Math.min(window.innerHeight, bottomNavTop);
    const pts = [
      [ar.left + ar.width * 0.5, ar.top + ar.height * 0.5],
      [ar.left + 8, ar.top + 8],
      [ar.right - 8, ar.top + 8],
      [ar.left + 8, ar.bottom - 8],
      [ar.right - 8, ar.bottom - 8],
    ];
    let hitPass = 0;
    for (const [x, y] of pts) {
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === action || action.contains(hit))) hitPass += 1;
    }

    return {
      overflow: {
        docOverflow,
        regionOverflow,
        drawerOverflow,
        docScrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      },
      controls,
      targetViolations,
      bottomAction: {
        label: action.textContent?.trim() ?? '',
        top: Math.round(ar.top * 100) / 100,
        bottom: Math.round(ar.bottom * 100) / 100,
        effectiveBottom: Math.round(effectiveBottom * 100) / 100,
        occluded: ar.bottom > effectiveBottom + 1 || ar.top < -1,
        hitPoints: hitPass,
      },
    };
  }, { regionSelector, controlSelectors, bottomActionSelector });
}

await mkdir(outDir, { recursive: true });
const server = await preview({
  root: webRoot,
  preview: { host: '127.0.0.1', port: 0, strictPort: false },
});
const baseUrl = server.resolvedUrls.local[0].replace(/\/$/, '');
const sourceSha = resolveGitSha(webRoot);
const browser = await chromium.launch();

const results = [];
const screenshots = [];

async function saveShot(page, filename) {
  const fullPath = resolve(outDir, filename);
  await page.screenshot({ path: fullPath });
  const digest = await sha256File(fullPath);
  screenshots.push({ file: filename, ...digest });
}

try {
  for (const mode of MODES) {
    // --- PILOT A: CRM Contact Edit ---
    {
      const session = await setupRoutedPage(browser, baseUrl, mode, 'MANAGER');
      const { page, waitReady, getMutationCount } = session;
      await page.goto(`${baseUrl}/customers/${customerId}/contacts/${contactId}`);
      await page.locator('form.record-form input#contact-name').waitFor();
      await waitReady();

      const initialRequired = await page.locator('form.record-form .field-required-tag').allTextContents();
      assert.deepEqual(initialRequired.map((s) => s.trim()), ['· Zorunlu']);
      assert.equal(await page.locator('form.record-form .field-error').count(), 0, `${mode.name} CRM premature errors`);

      const metrics = await measureRegion(
        page,
        'form.record-form',
        {
          name: '#contact-name',
          title: '#contact-title',
          phone: '#contact-phone',
          email: '#contact-email',
          cancel: 'form.record-form .form-actions button[type="button"]',
          save: 'form.record-form .form-actions button[type="submit"]',
        },
        'form.record-form .form-actions button[type="submit"]',
      );
      assert.equal(metrics.overflow.docOverflow, false, `${mode.name} CRM docOverflow`);
      assert.equal(metrics.overflow.regionOverflow, false, `${mode.name} CRM formOverflow`);
      assert.deepEqual(metrics.targetViolations, [], `${mode.name} CRM targets < 44px: ${JSON.stringify(metrics.targetViolations)}`);
      assert.equal(metrics.bottomAction.hitPoints, 5, `${mode.name} CRM bottom save hitPoints`);
      assert.equal(metrics.bottomAction.occluded, false, `${mode.name} CRM bottom save occluded`);

      // Trigger simultaneous whitespace name + invalid email, verify focus on #contact-name
      await page.fill('#contact-name', '   ');
      await page.fill('#contact-email', 'bozuk');
      await page.locator('form.record-form button[type="submit"]').click();
      await page.locator('#contact-name-error').waitFor();

      const invalidCheck = await page.evaluate(() => {
        const name = document.querySelector('#contact-name');
        const title = document.querySelector('#contact-title');
        const phone = document.querySelector('#contact-phone');
        const email = document.querySelector('#contact-email');
        const nr = name.getBoundingClientRect();
        const tr = title.getBoundingClientRect();
        const pr = phone.getBoundingClientRect();
        const er = email.getBoundingClientRect();
        return {
          activeId: document.activeElement?.id ?? null,
          nameInvalid: name.getAttribute('aria-invalid'),
          emailInvalid: email.getAttribute('aria-invalid'),
          titleInvalid: title.getAttribute('aria-invalid'),
          phoneInvalid: phone.getAttribute('aria-invalid'),
          nameError: document.querySelector('#contact-name-error')?.textContent?.trim() ?? null,
          emailError: document.querySelector('#contact-email-error')?.textContent?.trim() ?? null,
          row1TopDelta: Math.round(Math.abs(nr.top - tr.top) * 100) / 100,
          row2TopDelta: Math.round(Math.abs(pr.top - er.top) * 100) / 100,
        };
      });
      assert.equal(getMutationCount(), 0, `${mode.name} CRM invalid submit must not call API`);
      assert.equal(invalidCheck.activeId, 'contact-name', `${mode.name} CRM first invalid focus`);
      assert.equal(invalidCheck.nameInvalid, 'true');
      assert.equal(invalidCheck.emailInvalid, 'true');
      assert.equal(invalidCheck.titleInvalid, null);
      assert.equal(invalidCheck.phoneInvalid, null);
      assert.equal(invalidCheck.nameError, 'Ad soyad zorunludur.');
      assert.equal(invalidCheck.emailError, 'Geçerli bir e-posta adresi girin.');
      if (mode.name === 'desktop-1440') {
        assert.ok(invalidCheck.row1TopDelta <= 1, `desktop row1 top delta ${invalidCheck.row1TopDelta}`);
        assert.ok(invalidCheck.row2TopDelta <= 1, `desktop row2 top delta ${invalidCheck.row2TopDelta}`);
      }

      if (mode.saveShots) {
        if (mode.name === 'text-200' || mode.name === 'reflow-400') {
          await page.evaluate(() => document.activeElement?.scrollIntoView({ block: 'center', inline: 'nearest' }));
        } else {
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        await page.waitForTimeout(100);
        await saveShot(page, `crm-${mode.name}-invalid.png`);
      }

      // Fix name and re-submit -> focus moves to #contact-email
      await page.fill('#contact-name', 'Dr. Deniz Kaya');
      await page.locator('form.record-form button[type="submit"]').click();
      const secondFocus = await page.evaluate(() => document.activeElement?.id ?? null);
      assert.equal(secondFocus, 'contact-email', `${mode.name} CRM second invalid focus`);
      assert.equal(getMutationCount(), 0);

      results.push({
        surface: 'crm-contact-edit',
        mode: mode.name,
        viewport: { width: mode.width, height: mode.height },
        textScale: mode.textScale,
        reducedMotion: mode.reducedMotion,
        ...metrics,
        invalidCheck,
        secondInvalidFocus: secondFocus,
        status: 'PASS',
      });
      await session.close();
    }

    // --- PILOT B: Staff Change Request Drawer ---
    {
      const session = await setupRoutedPage(browser, baseUrl, mode, 'STAFF');
      const { page, waitReady, getMutationCount } = session;
      await page.goto(`${baseUrl}/jobs/${jobId}`);
      const trigger = page.locator('[data-change-request-action="true"]');
      await trigger.waitFor();
      await waitReady();

      const triggerText = (await trigger.textContent())?.trim();
      assert.equal(triggerText, 'Yöneticiye öneri gönder', `${mode.name} Staff trigger label`);

      await trigger.click();
      await page.locator('form.change-request-form').waitFor();
      await page.waitForTimeout(160);

      const drawerCopy = await page.evaluate(() => ({
        title: document.querySelector('.form-drawer-header h2')?.textContent?.trim() ?? null,
        schedule: document.querySelector('[data-change-request-schedule="true"]')?.textContent?.trim() ?? null,
        help: document.querySelector('#change-request-text-help')?.textContent?.trim() ?? null,
        preview: document.querySelector('.change-request-preview p')?.textContent?.trim() ?? null,
      }));
      assert.equal(drawerCopy.title, 'Yöneticiye öneri');
      assert.ok(drawerCopy.schedule?.includes('13 Ara') && drawerCopy.schedule?.includes('14 Ara'), `${mode.name} overnight schedule: ${drawerCopy.schedule}`);
      assert.ok(drawerCopy.help?.includes('Durumu kısaca açıklayın.'));
      assert.equal(drawerCopy.preview, 'Yöneticiniz önerinizi inceler. İşin durumu ve varsa planı kendiliğinden değişmez.');

      const metrics = await measureRegion(
        page,
        'form.change-request-form',
        {
          close: '.form-drawer-header .drawer-close',
          reason: '#change-request-reason',
          text: '#change-request-text',
          cancel: 'form.change-request-form .review-buttons button[type="button"]',
          submit: 'form.change-request-form .review-buttons button[type="submit"]',
        },
        'form.change-request-form .review-buttons button[type="submit"]',
      );
      assert.equal(metrics.overflow.docOverflow, false, `${mode.name} Staff docOverflow`);
      assert.equal(metrics.overflow.regionOverflow, false, `${mode.name} Staff formOverflow`);
      assert.equal(metrics.overflow.drawerOverflow, false, `${mode.name} Staff drawerOverflow`);
      assert.deepEqual(metrics.targetViolations, [], `${mode.name} Staff targets < 44px: ${JSON.stringify(metrics.targetViolations)}`);
      assert.equal(metrics.bottomAction.hitPoints, 5, `${mode.name} Staff bottom submit hitPoints`);
      assert.equal(metrics.bottomAction.occluded, false, `${mode.name} Staff bottom submit occluded`);

      // Isolated missing-reason validation: textarea has text, must stay valid and preserved, focus on #change-request-reason
      await page.fill('#change-request-text', 'Klinik kapalı.');
      await page.locator('form.change-request-form button[type="submit"]').click();
      await page.locator('#change-request-reason-error').waitFor();

      const invalidCheck = await page.evaluate(() => ({
        activeId: document.activeElement?.id ?? null,
        reasonInvalid: document.querySelector('#change-request-reason')?.getAttribute('aria-invalid'),
        textInvalid: document.querySelector('#change-request-text')?.getAttribute('aria-invalid'),
        reasonError: document.querySelector('#change-request-reason-error')?.textContent?.trim() ?? null,
        textValue: document.querySelector('#change-request-text')?.value ?? null,
      }));
      assert.equal(getMutationCount(), 0);
      assert.equal(invalidCheck.activeId, 'change-request-reason', `${mode.name} Staff first invalid focus`);
      assert.equal(invalidCheck.reasonInvalid, 'true');
      assert.equal(invalidCheck.textInvalid, null);
      assert.equal(invalidCheck.reasonError, 'Bir neden seçin.');
      assert.equal(invalidCheck.textValue, 'Klinik kapalı.');

      if (mode.saveShots) {
        await saveShot(page, `staff-${mode.name}-invalid.png`);
      }

      // Per-reason hint changes without clearing text
      await page.selectOption('#change-request-reason', 'CUSTOMER_POSTPONED');
      const afterSelect = await page.evaluate(() => ({
        help: document.querySelector('#change-request-text-help')?.textContent?.trim() ?? null,
        textValue: document.querySelector('#change-request-text')?.value ?? null,
      }));
      assert.ok(afterSelect.help?.includes('Varsa müşterinin istediği tarihi yazın.'));
      assert.equal(afterSelect.textValue, 'Klinik kapalı.');

      // Escape closes drawer and restores focus to opener
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      const escapeCheck = await page.evaluate(() => ({
        drawerOpen: document.querySelector('[data-servora-form-drawer="true"]') !== null,
        focusedTrigger: document.activeElement?.getAttribute('data-change-request-action') === 'true',
      }));
      assert.equal(escapeCheck.drawerOpen, false, `${mode.name} Staff Escape close`);
      assert.equal(escapeCheck.focusedTrigger, true, `${mode.name} Staff Escape return focus`);

      results.push({
        surface: 'staff-change-request',
        mode: mode.name,
        viewport: { width: mode.width, height: mode.height },
        textScale: mode.textScale,
        reducedMotion: mode.reducedMotion,
        drawerCopy,
        ...metrics,
        invalidCheck,
        escapeCheck,
        status: 'PASS',
      });
      await session.close();
    }
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

const manifest = {
  packet: 'UI-009 P-02.3',
  capturedAt: new Date().toISOString(),
  sourceSha,
  engine: 'chromium',
  locale: 'tr-TR',
  timezone: 'Europe/Istanbul',
  totalRuns: results.length,
  passedRuns: results.filter((r) => r.status === 'PASS').length,
  screenshots,
  results,
};

await writeFile(resolve(outDir, 'measurements.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`UI-009 P-02.3 routed AppShell acceptance PASS: ${manifest.passedRuns}/${manifest.totalRuns} runs, ${screenshots.length} screenshots -> ${outDir}`);
