// Built frontend, synthetic API only. Run from web/ after npm run build.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';
import {
  MODES,
  setupRoutedPage,
  jobId,
  contactId,
  customerId,
  contactRecord,
} from './ui-009-p02-pilots.mjs';

const out = resolve(process.env.P08_OUT || '.ui-evidence/p08');
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');

const LONG_CONTACT_NAME = 'Dr. Deniz Kaya-Uzunsoyadlı Çok Uzun İsimli Klinik Direktörü';
const LONG_CUSTOMER_NAME = 'Anadolu Dental Polikliniği ve İmplantoloji Araştırma Merkezi A.Ş.';
const LONG_JOB_TITLE = 'Anadolu Dental ürün sunumu ve sterilizasyon cihazı kurulum kontrolü';

const ENGINES = [
  { name: 'chromium', type: chromium, modes: MODES },
  {
    name: 'webkit',
    type: webkit,
    modes: MODES.filter((mode) => mode.name !== 'tablet-768'),
  },
];

const SHOT_MODES = new Set(['phone-320', 'phone-390', 'desktop-1440', 'text-200', 'reflow-400']);

const runs = [];
const failures = [];

async function measureTarget(locator, textScale, label) {
  const min = (textScale * 44) / 100;
  const metrics = await locator.evaluate((node, minSize) => {
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const rect = node.getBoundingClientRect();
    const radius = Math.max(1, Math.min(rect.width, rect.height) / 2 - 2);
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const offsets = [[0, 0]];
    for (let i = 0; i < 8; i += 1) {
      offsets.push([
        radius * Math.cos((Math.PI * i) / 4),
        radius * Math.sin((Math.PI * i) / 4),
      ]);
    }
    const hits = offsets.filter(([dx, dy]) => {
      const target = document.elementFromPoint(cx + dx, cy + dy);
      return Boolean(target && (node === target || node.contains(target)));
    }).length;
    return {
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
      min: minSize,
      hits,
      inViewport: rect.left >= -1 && rect.right <= window.innerWidth + 1
        && rect.top >= -1 && rect.bottom <= window.innerHeight + 1,
    };
  }, min);
  assert(
    metrics.height >= min - 0.5 && metrics.width >= min - 0.5 && metrics.hits === 9 && metrics.inViewport,
    `${label} target failed: ${JSON.stringify(metrics)}`,
  );
  return { label, ...metrics };
}

async function checkNoHorizontalOverflow(page, label, extraSelector = '') {
  const overflow = await page.evaluate((selector) => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const extra = selector
      ? Array.from(document.querySelectorAll(selector)).some((el) => el.scrollWidth > el.clientWidth + 1)
      : false;
    return {
      docOverflow,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      extra,
    };
  }, extraSelector);
  assert(!overflow.docOverflow && !overflow.extra, `${label} horizontal overflow: ${JSON.stringify(overflow)}`);
  return overflow;
}

async function runContactSavedAndDelete(browser, engineName, mode) {
  const id = `${engineName}-${mode.name}-contact`;
  const targets = [];
  const shots = [];
  const session = await setupRoutedPage(browser, base, mode, 'ADMIN');
  const { page } = session;
  const patches = [];
  const deletes = [];
  const longRecord = {
    ...contactRecord,
    name: LONG_CONTACT_NAME,
    isPrimary: false,
    hasOperationHistory: false,
    version: 1,
  };
  let current = longRecord;

  await page.route(`**/api/customers/${customerId}`, (route) => route.fulfill({
    json: {
      id: customerId,
      organizationId: longRecord.organizationId,
      name: LONG_CUSTOMER_NAME,
      customerType: 'clinic',
      city: 'İstanbul',
      district: 'Kadıköy',
      address: 'Bağdat Cad. No: 10',
      phone: '0212 000 00 00',
      email: 'info@anadoludental.example.test',
      taxNumber: null,
      assignedStaffUserId: '33333333-3333-4333-8333-333333333333',
      assignedStaffName: 'Ayşe Yılmaz',
      version: 1,
      status: 'active',
      primaryContact: null,
      contacts: [current],
      hasOperationHistory: true,
      openJobCount: 1,
      completedJobCount: 0,
    },
  }));
  await page.route(`**/api/customers/${customerId}/contacts/${contactId}`, (route) => {
    const method = route.request().method().toUpperCase();
    if (method === 'GET') return route.fulfill({ json: current });
    if (method === 'PATCH') {
      const body = route.request().postDataJSON();
      patches.push(body);
      current = { ...current, ...body, version: current.version + 1 };
      return route.fulfill({ json: current });
    }
    if (method === 'DELETE') {
      deletes.push(route.request().url());
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fallback();
  });

  try {
    await page.goto(`${base}/customers/${customerId}/contacts/${contactId}`);
    await page.locator('#contact-name').waitFor();
    await session.waitReady();

    // P-08.1: Verified save beside heading without full-row .success-message.
    await page.fill('#contact-title', 'Klinik operasyon direktörü');
    const saveBtn = page.getByRole('button', { name: 'Bilgileri kaydet', exact: true });
    targets.push(await measureTarget(saveBtn, mode.textScale, 'contact-save'));
    await saveBtn.click();
    const saveStatus = page.locator('.contact-save-status');
    await saveStatus.filter({ hasText: 'Kaydedildi' }).waitFor();
    assert.equal(await page.locator('.success-message').count(), 0, `${id} unexpected .success-message`);
    assert.equal(patches.length, 1, `${id} expected 1 PATCH`);
    await checkNoHorizontalOverflow(page, `${id}-saved`);
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-saved.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // Editing immediately clears the stale save confirmation.
    await page.fill('#contact-title', 'Klinik direktörü');
    assert.equal((await saveStatus.innerText()).trim(), '', `${id} edit should clear Kaydedildi`);

    // P-08.4a: Irreversible contact delete dialog.
    const deleteTrigger = page.getByRole('button', { name: 'Kalıcı olarak sil', exact: true });
    targets.push(await measureTarget(deleteTrigger, mode.textScale, 'contact-delete-trigger'));
    await deleteTrigger.click();
    const dialog = page.locator('[role="dialog"]');
    await dialog.waitFor();
    const dialogText = await dialog.innerText();
    assert(dialogText.includes('İlgili kişi silinsin mi?'), `${id} delete title missing`);
    assert(dialogText.includes(LONG_CONTACT_NAME), `${id} contact name missing`);
    assert(dialogText.includes(LONG_CUSTOMER_NAME), `${id} customer name missing`);
    assert(dialogText.includes('Bu işlem geri alınamaz.'), `${id} irreversibility missing`);
    assert(dialogText.includes('operasyon geçmişinde kullanılmamış'), `${id} history rule missing`);
    assert(dialogText.includes('Müşteri kaydı korunur.'), `${id} customer preservation missing`);

    const dialogButtons = dialog.locator('.product-dialog-actions > button');
    assert.deepEqual(
      (await dialogButtons.allInnerTexts()).map((t) => t.trim()),
      ['Vazgeç', 'Kalıcı olarak sil'],
      `${id} P-01 button order violated`,
    );
    const activeOnOpen = await page.evaluate(() => document.activeElement?.textContent?.trim());
    assert.equal(activeOnOpen, 'Vazgeç', `${id} P-02 safe initial focus violated`);
    targets.push(await measureTarget(dialogButtons.nth(0), mode.textScale, 'delete-cancel'));
    targets.push(await measureTarget(dialogButtons.nth(1), mode.textScale, 'delete-confirm'));
    await checkNoHorizontalOverflow(page, `${id}-delete`, '.workflow-dialog');
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-delete.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // Tab trap + Escape cancel returns focus to trigger without issuing DELETE.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert(
      await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      `${id} Tab escaped delete dialog`,
    );
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(deletes.length, 0, `${id} Escape must not DELETE`);
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      'Kalıcı olarak sil',
      `${id} focus did not return to delete trigger`,
    );

    runs.push({
      id,
      engine: engineName,
      mode: mode.name,
      scenarios: ['P-08.1 saved', 'P-08.4 delete'],
      requests: { patch: patches.length, delete: deletes.length },
      targets,
      shots,
      status: 'PASS',
    });
    console.log('PASS', id);
  } finally {
    await session.close();
  }
}

async function runProposalFlow(browser, engineName, mode) {
  const id = `${engineName}-${mode.name}-proposal`;
  const targets = [];
  const shots = [];
  const session = await setupRoutedPage(browser, base, mode, 'STAFF', [
    /net::ERR_FAILED/,
    /Failed to load resource/,
    /503 \(Service Unavailable\)/,
  ]);
  const { page } = session;
  const posts = [];
  let jobReads = 0;

  await page.route(`**/api/job-cards/${jobId}/change-requests`, (route) => {
    posts.push(route.request().postDataJSON());
    if (posts.length === 1) return route.abort('failed');
    return route.fulfill({
      status: 201,
      json: {
        jobCardId: jobId,
        changeRequestId: '77777777-7777-4777-8777-777777777777',
        requestedAt: '2026-12-13T10:01:00.000Z',
      },
    });
  });

  try {
    await page.goto(`${base}/jobs/${jobId}`);
    const actionBtn = page.locator('[data-change-request-action]');
    await actionBtn.waitFor();
    await session.waitReady();

    // P-14 signature strip visible on job detail.
    const hasLifecycle = await page.locator('.servora-workflow-steps, .job-lifecycle-strip').first().isVisible();
    assert(hasLifecycle, `${id} P-14 lifecycle strip missing`);

    await actionBtn.click();
    await page.selectOption('#change-request-reason', 'CUSTOMER_POSTPONED');
    await page.fill('#change-request-text', 'Müşteri görüşmeyi 15 Aralık Salı saat 10.00’a almak istiyor.');
    await page.getByRole('button', { name: 'Öneriyi gönder', exact: true }).click();

    // P-08.2a: Unknown write outcome.
    const checkBtn = page.getByRole('button', { name: 'Durumu kontrol et', exact: true });
    await checkBtn.waitFor();
    const unknownText = await page.locator('.form-drawer').innerText();
    assert(unknownText.includes('Önerinin durumu'), `${id} unknown drawer title missing`);
    assert(unknownText.includes('Öneriniz ulaşmış olabilir'), `${id} unknown heading missing`);
    assert.equal(posts.length, 1, `${id} expected 1 POST in unknown state`);
    targets.push(await measureTarget(checkBtn, mode.textScale, 'proposal-check'));
    await checkNoHorizontalOverflow(page, `${id}-unknown`, '.form-drawer');
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-unknown.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // First check fails (503) -> Tekrar kontrol et (still 1 POST).
    await page.route((url) => url.pathname === `/api/job-cards/${jobId}`, (route) => {
      jobReads += 1;
      return route.fulfill({ status: 503, json: { error: 'Geçici hata', code: 'UNAVAILABLE' } });
    }, { times: 1 });
    await checkBtn.click();
    const recheckBtn = page.getByRole('button', { name: 'Tekrar kontrol et', exact: true });
    await recheckBtn.waitFor();
    assert.equal(posts.length, 1, `${id} failed check must not POST`);

    // Second check succeeds with no open request -> Kontrol sonucu + Aynı öneriyi tekrar dene.
    await recheckBtn.click();
    const replayBtn = page.getByRole('button', { name: 'Aynı öneriyi tekrar dene', exact: true });
    await replayBtn.waitFor();
    const retryText = await page.locator('.form-drawer').innerText();
    assert(retryText.includes('Kontrol sonucu'), `${id} retry drawer title missing`);
    assert(retryText.includes('Açık öneri bulunamadı'), `${id} retry heading missing`);
    assert.equal(posts.length, 1, `${id} check must not auto-retry POST`);
    targets.push(await measureTarget(replayBtn, mode.textScale, 'proposal-replay'));
    await checkNoHorizontalOverflow(page, `${id}-retry`, '.form-drawer');
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-retry.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // P-08.2c: Explicit safe replay commits (201), post-commit GET fails (503) -> Öneriniz iletildi + İş bilgilerini yenile.
    await page.route((url) => url.pathname === `/api/job-cards/${jobId}`, (route) => {
      jobReads += 1;
      return route.fulfill({ status: 503, json: { error: 'Geçici hata', code: 'UNAVAILABLE' } });
    }, { times: 1 });
    await replayBtn.click();
    const refreshBtn = page.getByRole('button', { name: 'İş bilgilerini yenile', exact: true });
    await refreshBtn.waitFor();
    const pageText = await page.locator('main').innerText();
    assert(pageText.includes('Öneriniz iletildi'), `${id} receipt heading missing`);
    assert.equal(posts.length, 2, `${id} expected exactly 2 POSTs after explicit replay`);
    assert.deepEqual(posts[1], posts[0], `${id} replay must reuse exact clientActionId, payload and version`);
    targets.push(await measureTarget(refreshBtn, mode.textScale, 'proposal-refresh'));
    await checkNoHorizontalOverflow(page, `${id}-receipt`);
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-receipt.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // Refresh reads only, never creates a 3rd POST.
    await refreshBtn.click();
    await refreshBtn.waitFor({ state: 'hidden' });
    assert.equal(posts.length, 2, `${id} refresh must not POST`);

    runs.push({
      id,
      engine: engineName,
      mode: mode.name,
      scenarios: ['P-08.2 unknown', 'P-08.2 retry', 'P-08.2 receipt'],
      requests: { post: posts.length, intercepted503Reads: jobReads },
      targets,
      shots,
      status: 'PASS',
    });
    console.log('PASS', id);
  } finally {
    await session.close();
  }
}

async function runNotificationsAndCancel(browser, engineName, mode) {
  const id = `${engineName}-${mode.name}-notif-cancel`;
  const targets = [];
  const shots = [];
  const session = await setupRoutedPage(browser, base, mode, 'MANAGER', [
    /503 \(Service Unavailable\)/,
    /Failed to load resource/,
  ]);
  const { page } = session;

  let clearAllCalls = 0;
  let listCalls = 0;
  let countCalls = 0;
  let failNextNotificationReads = false;
  let cancelPosts = 0;

  const sampleNotifications = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'job.assigned',
      title: 'Yeni iş atandı · Anadolu Dental Polikliniği uzun bildirim başlığı',
      body: 'Anadolu Dental ürün sunumu görevi size atandı.',
      entity: { type: 'job-card', id: jobId },
      createdAt: '2026-12-13T09:00:00.000Z',
      readAt: null,
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      kind: 'job.approved',
      title: 'İş onaylandı',
      body: 'Önceki teslim görevi onaylandı.',
      entity: { type: 'job-card', id: jobId },
      createdAt: '2026-12-12T14:00:00.000Z',
      readAt: '2026-12-12T15:00:00.000Z',
    },
  ];
  const freshAfterClear = {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'job.assigned',
    title: 'Temizleme sonrası yeni bildirim',
    body: 'Yeni gelen bildirim korunmalıdır.',
    entity: { type: 'job-card', id: jobId },
    createdAt: '2026-12-13T10:05:00.000Z',
    readAt: null,
  };

  await page.route((url) => url.pathname === `/api/job-cards/${jobId}`, (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({
      json: {
        id: jobId,
        organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        organizationTimezone: 'Europe/Istanbul',
        type: 'SALES_MEETING',
        status: 'ACCEPTED',
        version: 2,
        title: LONG_JOB_TITLE,
        description: null,
        customerId,
        contactId,
        assignedTo: '33333333-3333-4333-8333-333333333333',
        createdBy: '44444444-4444-4444-8444-444444444444',
        priority: 'normal',
        dueDate: null,
        scheduledAt: '2026-12-13T20:30:00.000Z',
        scheduledEndsAt: '2026-12-13T22:30:00.000Z',
        engagementKind: 'CUSTOMER_VISIT',
        invalidatedAt: null,
        invalidatedBy: null,
        invalidationReasonCode: null,
        assignee: { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Yılmaz' },
        customer: { id: customerId, name: LONG_CUSTOMER_NAME },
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
          allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
          allowedCommands: ['CANCEL'],
          startLocationCaptureEnabled: false,
          submitLocationCaptureEnabled: false,
          submissionReadiness: null,
          lifecycle: {
            createdAt: '2026-12-10T07:00:00.000Z',
            acceptedAt: '2026-12-10T08:00:00.000Z',
            acceptedBy: { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Yılmaz' },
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
      },
    });
  });

  await page.route(`**/api/job-cards/${jobId}/cancel`, (route) => {
    cancelPosts += 1;
    return route.fulfill({ status: 200, json: {} });
  });

  await page.route((url) => url.pathname === '/api/notifications/unread-count', (route) => {
    countCalls += 1;
    if (failNextNotificationReads) {
      return route.fulfill({ status: 503, json: { error: 'Geçici hata', code: 'UNAVAILABLE' } });
    }
    return route.fulfill({ json: { unreadCount: clearAllCalls > 0 ? 1 : 2 } });
  });

  await page.route((url) => url.pathname === '/api/notifications', (route) => {
    listCalls += 1;
    if (failNextNotificationReads) {
      return route.fulfill({ status: 503, json: { error: 'Geçici hata', code: 'UNAVAILABLE' } });
    }
    return route.fulfill({
      json: {
        items: clearAllCalls > 0 ? [freshAfterClear] : sampleNotifications,
        nextCursor: null,
      },
    });
  });

  await page.route((url) => url.pathname === '/api/notifications/clear-all', (route) => {
    clearAllCalls += 1;
    failNextNotificationReads = true;
    return route.fulfill({ status: 200, json: { clearedCount: 2 } });
  });

  try {
    await page.goto(`${base}/jobs/${jobId}`);
    const cancelTrigger = page.getByRole('button', { name: 'İşi iptal et', exact: true });
    await cancelTrigger.waitFor();
    await session.waitReady();

    // P-08.4b: Job cancel dialog with midnight-crossing schedule, mandatory reason, P-01/P-02 focus.
    targets.push(await measureTarget(cancelTrigger, mode.textScale, 'job-cancel-trigger'));
    await cancelTrigger.click();
    const cancelDialog = page.locator('[role="dialog"]');
    await cancelDialog.waitFor();
    const cancelText = await cancelDialog.innerText();
    assert(cancelText.includes('İş iptal edilsin mi?'), `${id} cancel title missing`);
    assert(cancelText.includes(LONG_JOB_TITLE), `${id} cancel job title missing`);
    assert(cancelText.includes('13 Ara') && cancelText.includes('14 Ara'), `${id} midnight dates missing: ${cancelText}`);
    assert(cancelText.includes('23:30') && cancelText.includes('01:30'), `${id} midnight times missing: ${cancelText}`);
    assert(cancelText.includes('İptal edilen iş yeniden açılamaz.'), `${id} cancel warning missing`);
    assert(cancelText.includes('İptal nedeni') && cancelText.includes('Zorunlu'), `${id} required label missing`);
    assert(cancelText.includes('Yazdığınız neden iş geçmişine eklenir.'), `${id} history helper missing`);

    const cancelButtons = cancelDialog.locator('.product-dialog-actions > button');
    assert.deepEqual(
      (await cancelButtons.allInnerTexts()).map((t) => t.trim()),
      ['Vazgeç', 'İşi iptal et'],
      `${id} P-01 cancel button order violated`,
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      'Vazgeç',
      `${id} P-02 cancel initial focus violated`,
    );
    targets.push(await measureTarget(cancelButtons.nth(0), mode.textScale, 'cancel-dismiss'));
    targets.push(await measureTarget(cancelButtons.nth(1), mode.textScale, 'cancel-confirm'));
    await checkNoHorizontalOverflow(page, `${id}-reason`, '.reason-dialog');
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-reason.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // Empty submit validates and moves focus to textarea, 0 cancel writes.
    await cancelButtons.nth(1).click();
    await cancelDialog.locator('[role="alert"]').waitFor();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA', `${id} invalid submit must focus textarea`);
    assert.equal(cancelPosts, 0, `${id} empty cancel must not POST`);

    // Escape closes cancel dialog and restores focus to trigger.
    await page.keyboard.press('Escape');
    await cancelDialog.waitFor({ state: 'detached' });
    assert.equal(cancelPosts, 0, `${id} Escape cancel must not POST`);
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      'İşi iptal et',
      `${id} focus did not return to cancel trigger`,
    );

    // P-08.3: Notification center Popconfirm inside panel + clear receipt + read-only retry.
    const bell = page.getByRole('button', { name: 'Bildirimler', exact: true });
    await bell.click();
    const panel = page.locator('.notification-center-panel');
    await panel.waitFor();
    const clearAllTrigger = panel.locator('.notification-center-bulk-actions button', { hasText: 'Tümünü temizle' });
    await clearAllTrigger.waitFor();
    await clearAllTrigger.click();

    const popconfirm = panel.locator('.servora-ant-popconfirm');
    await popconfirm.waitFor();
    const popButtons = popconfirm.locator('.servora-ant-popconfirm-buttons button');
    await popButtons.nth(0).waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const pop = document.querySelector('.notification-center-panel .servora-ant-popconfirm');
      const btn = pop?.querySelector('.servora-ant-popconfirm-buttons button');
      if (!pop || !btn) return false;
      const cs = getComputedStyle(pop);
      const rect = btn.getBoundingClientRect();
      return cs.opacity === '1' && cs.animationName === 'none' && rect.width >= 40 && rect.height >= 40;
    });
    const popText = await popconfirm.innerText();
    assert(popText.includes('Tüm bildirimler temizlensin mi?'), `${id} popconfirm title missing`);
    assert(popText.includes('operasyon kayıtları korunur'), `${id} popconfirm preservation note missing`);
    assert.deepEqual(
      (await popButtons.allInnerTexts()).map((t) => t.trim()),
      ['Vazgeç', 'Tümünü temizle'],
      `${id} popconfirm button labels wrong`,
    );
    targets.push(await measureTarget(popButtons.nth(0), mode.textScale, 'clear-cancel'));
    targets.push(await measureTarget(popButtons.nth(1), mode.textScale, 'clear-confirm'));
    await checkNoHorizontalOverflow(page, `${id}-clear`);
    if (SHOT_MODES.has(mode.name)) {
      const shot = `${engineName}-${mode.name}-clear.png`;
      await page.screenshot({ path: resolve(out, shot), animations: 'disabled' });
      shots.push(shot);
    }

    // Escape closes ONLY Popconfirm, keeping NotificationCenter panel open and returning focus to trigger.
    await page.keyboard.press('Escape');
    await popconfirm.waitFor({ state: 'hidden' });
    assert(await panel.isVisible(), `${id} Escape on Popconfirm closed panel`);
    assert.equal(clearAllCalls, 0, `${id} Escape on Popconfirm must not clear`);
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      'Tümünü temizle',
      `${id} focus did not return to clear-all trigger`,
    );

    // Confirm clear-all -> post-clear reads fail -> receipt shown, stale data cleared, bulk locked.
    await clearAllTrigger.click();
    await popconfirm.waitFor();
    await popButtons.nth(1).click();
    const refreshNotif = panel.getByRole('button', { name: 'Bildirim bilgilerini yenile', exact: true });
    await refreshNotif.waitFor();
    await panel.getByText('Tekrar temizlemeniz gerekmiyor', { exact: false }).waitFor();
    const receiptText = await panel.innerText();
    assert(receiptText.includes('Bildirimler temizlendi.'), `${id} clear receipt missing`);
    assert(receiptText.includes('Tekrar temizlemeniz gerekmiyor'), `${id} do-not-repeat guidance missing`);
    assert.equal(await panel.locator('[data-notification-id]').count(), 0, `${id} stale items must be cleared`);
    assert.equal(await page.locator('.notification-center-badge').count(), 0, `${id} unknown badge must not show`);
    assert(await clearAllTrigger.isDisabled(), `${id} bulk clear must be locked until refreshed`);
    assert.equal(clearAllCalls, 1, `${id} expected 1 clear-all POST`);

    // Refresh retries missing reads ONLY (no 2nd clear-all), preserves fresh notification.
    failNextNotificationReads = false;
    await refreshNotif.click();
    await refreshNotif.waitFor({ state: 'detached' });
    assert.equal(clearAllCalls, 1, `${id} refresh must not repeat clear-all`);
    assert(
      await panel.locator(`[data-notification-id="${freshAfterClear.id}"]`).isVisible(),
      `${id} fresh notification after clear must be preserved`,
    );
    assert.equal(await page.locator('.notification-center-badge').innerText(), '1', `${id} badge should reconcile to 1`);

    runs.push({
      id,
      engine: engineName,
      mode: mode.name,
      scenarios: ['P-08.3 clear', 'P-08.4 reason'],
      requests: { clearAll: clearAllCalls, listReads: listCalls, countReads: countCalls, cancelPosts },
      targets,
      shots,
      status: 'PASS',
    });
    console.log('PASS', id);
  } finally {
    await session.close();
  }
}

try {
  for (const engine of ENGINES) {
    const browser = await engine.type.launch();
    try {
      for (const mode of engine.modes) {
        try {
          await runContactSavedAndDelete(browser, engine.name, mode);
        } catch (err) {
          failures.push({ id: `${engine.name}-${mode.name}-contact`, error: err.message });
          console.error('FAIL', `${engine.name}-${mode.name}-contact`, err.message);
        }
        try {
          await runProposalFlow(browser, engine.name, mode);
        } catch (err) {
          failures.push({ id: `${engine.name}-${mode.name}-proposal`, error: err.message });
          console.error('FAIL', `${engine.name}-${mode.name}-proposal`, err.message);
        }
        try {
          await runNotificationsAndCancel(browser, engine.name, mode);
        } catch (err) {
          failures.push({ id: `${engine.name}-${mode.name}-notif-cancel`, error: err.message });
          console.error('FAIL', `${engine.name}-${mode.name}-notif-cancel`, err.message);
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await server.httpServer.close();
}

const summary = {
  generatedAt: new Date().toISOString(),
  engines: ENGINES.map((e) => ({ name: e.name, modes: e.modes.map((m) => m.name) })),
  totalRuns: runs.length + failures.length,
  passed: runs.length,
  failed: failures.length,
  totalTargets: runs.reduce((acc, r) => acc + r.targets.length, 0),
  totalShots: runs.reduce((acc, r) => acc + r.shots.length, 0),
  runs,
  failures,
};

await writeFile(resolve(out, 'results.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify({
  totalRuns: summary.totalRuns,
  passed: summary.passed,
  failed: summary.failed,
  totalTargets: summary.totalTargets,
  totalShots: summary.totalShots,
}));
assert.equal(failures.length, 0, `P-08 acceptance failures: ${JSON.stringify(failures)}`);
