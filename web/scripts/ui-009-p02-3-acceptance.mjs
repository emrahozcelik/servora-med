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

const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Yılmaz' };
const manager = { id: '44444444-4444-4444-8444-444444444444', name: 'Murat Demir' };
const customerId = '55555555-5555-4555-8555-555555555555';
const contactId = '66666666-6666-4666-8666-666666666666';
const jobId = '11111111-1111-4111-8111-111111111111';

const contactRecord = {
  id: contactId,
  organizationId,
  customerId,
  name: 'Dr. Deniz Kaya',
  title: 'Başhekim',
  phone: '0212 000 00 10',
  email: 'deniz@example.test',
  isPrimary: true,
  isActive: true,
  hasOperationHistory: false,
  version: 1,
};

const customerRecord = {
  id: customerId,
  organizationId,
  name: 'Anadolu Dental Polikliniği',
  customerType: 'clinic',
  city: 'İstanbul',
  district: 'Kadıköy',
  address: 'Bağdat Cad. No: 10',
  phone: '0212 000 00 00',
  email: 'info@anadoludental.example.test',
  taxNumber: null,
  assignedStaffUserId: staff.id,
  assignedStaffName: staff.name,
  version: 1,
  status: 'active',
  primaryContact: { id: contactId, name: contactRecord.name, title: contactRecord.title },
  contacts: [contactRecord],
  hasOperationHistory: true,
  openJobCount: 1,
  completedJobCount: 0,
};

// In Europe/Istanbul (UTC+3), 2026-12-13T20:30:00Z -> 13 Ara 23:30 and
// 2026-12-13T22:30:00Z -> 14 Ara 01:30 (midnight-crossing schedule).
const overnightStart = '2026-12-13T20:30:00.000Z';
const overnightEnd = '2026-12-13T22:30:00.000Z';

const jobRecord = {
  id: jobId,
  organizationId,
  organizationTimezone: 'Europe/Istanbul',
  type: 'SALES_MEETING',
  status: 'ACCEPTED',
  version: 2,
  title: 'Anadolu Dental ürün sunumu',
  description: null,
  customerId,
  contactId,
  assignedTo: staff.id,
  createdBy: manager.id,
  priority: 'normal',
  dueDate: null,
  scheduledAt: overnightStart,
  scheduledEndsAt: overnightEnd,
  engagementKind: 'CUSTOMER_VISIT',
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  assignee: staff,
  customer: { id: customerId, name: customerRecord.name },
  contact: { id: contactId, name: contactRecord.name },
  followUpContext: null,
  followUpProposal: null,
  submitLocationComparison: null,
  earlyStartAuthorization: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
  workflowContext: {
    allowedActions: ['VIEW_NOTES', 'ADD_NOTE', 'REQUEST_CHANGE'],
    allowedCommands: ['START'],
    startLocationCaptureEnabled: false,
    submitLocationCaptureEnabled: false,
    submissionReadiness: null,
    lifecycle: {
      createdAt: '2026-12-10T07:00:00.000Z',
      acceptedAt: '2026-12-10T08:00:00.000Z',
      acceptedBy: staff,
      startedAt: null,
      submittedAt: null,
      submittedBy: null,
      submissionNote: null,
      approvedAt: null,
      approvedBy: null,
      approvalNote: null,
      revisionRequestedAt: null,
      revisionRequestedBy: null,
      revisionReason: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      cancelledFromStatus: null,
      followUpCycleEndReason: null,
      invalidatedAt: null,
      invalidatedBy: null,
      invalidationReasonCode: null,
      invalidatedFromStatus: null,
    },
  },
};

const MODES = [
  { name: 'phone-320', width: 320, height: 800, textScale: 100, reducedMotion: false, saveShots: false },
  { name: 'phone-390', width: 390, height: 844, textScale: 100, reducedMotion: false, saveShots: true },
  { name: 'tablet-768', width: 768, height: 1024, textScale: 100, reducedMotion: false, saveShots: false },
  { name: 'desktop-1440', width: 1440, height: 900, textScale: 100, reducedMotion: false, saveShots: true },
  { name: 'text-200', width: 390, height: 844, textScale: 200, reducedMotion: false, saveShots: true },
  { name: 'reflow-400', width: 320, height: 225, textScale: 100, reducedMotion: false, saveShots: true },
  { name: 'reduced-motion', width: 390, height: 844, textScale: 100, reducedMotion: true, saveShots: false },
];

async function setupRoutedPage(browser, baseUrl, mode, role) {
  const context = await browser.newContext({
    viewport: { width: mode.width, height: mode.height },
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    reducedMotion: mode.reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-13T10:00:00.000Z'));

  const pageErrors = [];
  const consoleErrors = [];
  const unexpectedRequests = [];
  let mutationCount = 0;

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.addInitScript(({ textScale }) => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
    if (textScale !== 100) {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${textScale}%`;
      });
    }
  }, { textScale: mode.textScale });

  const actor = role === 'STAFF'
    ? {
        ...staff,
        role: 'STAFF',
        organizationId,
        email: 'ayse@example.invalid',
        mustChangePassword: false,
        isActive: true,
        version: 1,
        capabilities: { overviewDashboard: false, calendar: false, messaging: false },
      }
    : {
        ...manager,
        role: 'MANAGER',
        organizationId,
        email: 'murat@example.invalid',
        mustChangePassword: false,
        isActive: true,
        version: 1,
        capabilities: { overviewDashboard: true, calendar: true, messaging: false },
      };

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method().toUpperCase();
    const send = (json, status = 200) => route.fulfill({ json, status });

    if (method === 'POST' && path === '/api/notifications/read-by-entity') {
      return send({ markedCount: 0 });
    }
    if (method === 'PATCH' && path === `/api/customers/${customerId}/contacts/${contactId}`) {
      mutationCount += 1;
      return send(contactRecord);
    }
    if (method === 'POST' && path === `/api/job-cards/${jobId}/change-requests`) {
      mutationCount += 1;
      return send({ jobCardId: jobId, changeRequestId: '77777777-7777-4777-8777-777777777777', requestedAt: '2026-12-13T10:01:00.000Z' }, 201);
    }
    if (method === 'GET') {
      if (path === '/api/auth/me') return send({ user: actor });
      if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/messaging/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/web-push/status') return send({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (path === `/api/customers/${customerId}`) return send(customerRecord);
      if (path === `/api/customers/${customerId}/contacts/${contactId}`) return send(contactRecord);
      if (path === `/api/job-cards/${jobId}`) return send(jobRecord);
      if (path === `/api/job-cards/${jobId}/meeting-details`) {
        return send({
          jobCardId: jobId,
          jobCardVersion: jobRecord.version,
          meetingAt: null,
          outcome: null,
          unsuccessfulReason: null,
          meetingSummary: null,
          nextFollowUpAt: null,
          metContactId: null,
          metContact: null,
        });
      }
      const emptyPage = { items: [], total: 0, limit: 25, offset: 0, hasMore: false };
      if ([
        `/api/job-cards/${jobId}/activity`,
        `/api/job-cards/${jobId}/notes`,
        `/api/job-cards/${jobId}/follow-ups`,
        `/api/job-cards/${jobId}/overdue-incidents`,
        '/api/notifications',
        '/api/job-cards/change-requests/open',
        '/api/job-cards/assignment-offers/needs-action',
        '/api/job-cards/pending-acceptance/past-start',
        '/api/job-cards/submission-late/open',
      ].includes(path)) {
        return send(emptyPage);
      }
      if (path === `/api/job-cards/${jobId}/submission-lateness`) return send({ open: null });
      if (path === `/api/job-cards/${jobId}/early-start`) return send({ active: null, history: [] });
      if (path === `/api/messaging/conversations/job/${jobId}`) return send({ conversation: null });
      if (path === `/api/job-cards/${jobId}/sales`) return send(emptyPage);
      if (path === `/api/job-cards/${jobId}/sale-create-context`) {
        return send({
          sourceVisitId: jobId,
          sourceVersion: jobRecord.version,
          eligible: false,
          blockedReason: 'SOURCE_NOT_ELIGIBLE',
          customer: jobRecord.customer,
          assignee: jobRecord.assignee,
          plannedContact: { id: contactId, name: contactRecord.name, title: contactRecord.title },
          metContact: null,
          activeSale: null,
        });
      }
    }

    unexpectedRequests.push(`${method} ${path}`);
    console.error(`[unexpected ${mode.name} ${role}] ${method} ${path}`);
    return send({ error: 'Unexpected synthetic test route', path }, 404);
  });

  async function waitReady() {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(160);
    const dismiss = page.locator('.apple-install-guidance-dismiss');
    if (await dismiss.isVisible().catch(() => false)) {
      await dismiss.click();
      await page.waitForTimeout(120);
    }
  }

  return {
    page,
    waitReady,
    getMutationCount: () => mutationCount,
    async close() {
      assert.deepEqual(pageErrors, [], `${mode.name} ${role} pageErrors: ${JSON.stringify(pageErrors)}`);
      assert.deepEqual(consoleErrors, [], `${mode.name} ${role} consoleErrors: ${JSON.stringify(consoleErrors)}`);
      assert.deepEqual(unexpectedRequests, [], `${mode.name} ${role} unexpectedRequests: ${JSON.stringify(unexpectedRequests)}`);
      await context.close();
    },
  };
}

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
