/**
 * F10 acceptance against built JobDetail, AppShell and production CSS.
 * See docs/evidence/f10-meeting-refresh/README.md for the baseline commands.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { preview } from 'vite';

const root = resolve(process.env.F10_WEB_ROOT ?? fileURLToPath(new URL('../', import.meta.url)));
const evidence = resolve(process.env.F10_EVIDENCE_DIR ?? '.ui-evidence/f10-meeting-refresh');
const profile = process.env.F10_PROFILE ?? 'final';
assert(['main', 'pre-recon', 'final', 'drawer-base', 'drawer'].includes(profile));
const source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

const jobId = '11111111-1111-4111-8111-111111111111';
const customerId = '55555555-5555-4555-8555-555555555555';
const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Örnek' };
const day = '2026-11-26';
const clock = `${day}T11:00:00.000Z`;
const originalTime = `${day}T10:30:00.000Z`;
const updatedTime = `${day}T10:45:00.000Z`;
const title = 'Klinik görüşmesi';
const baselineSummary = 'Muayene sonrası ürün bilgisi paylaşıldı.';
const serverSummary = 'Klinik teklif dosyasını aldı.';
const localSummary = 'Saha notu: Hekim ürün karşılaştırması istedi.';
const validationMessage = 'Görüşme nedeni seçilmelidir.';
const jobPath = '/api/job-cards/' + jobId;

const lifecycle = {
  createdAt: clock, acceptedAt: clock, acceptedBy: staff, startedAt: clock,
  submittedAt: null, submittedBy: null, submissionNote: null, approvedAt: null,
  approvedBy: null, approvalNote: null, revisionRequestedAt: null, revisionRequestedBy: null,
  revisionReason: null, cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
};
const customer = {
  id: customerId, organizationId, name: 'Anadolu Dental Polikliniği', customerType: 'clinic',
  taxNumber: null, phone: '+905551112233', email: null, city: 'İstanbul', district: 'Kadıköy',
  address: null, assignedStaffUserId: staff.id, assignedStaffName: staff.name, version: 1,
  status: 'active', primaryContact: null, contacts: [], hasOperationHistory: true,
  openJobCount: 1, completedJobCount: 0,
};
const job = {
  id: jobId, organizationId, organizationTimezone: 'Europe/Istanbul', type: 'SALES_MEETING',
  status: 'IN_PROGRESS', engagementKind: 'CUSTOMER_VISIT', title, description: null,
  customerId, contactId: null, customer: { id: customerId, name: customer.name }, contact: null,
  assignedTo: staff.id, assignee: staff, createdBy: staff.id, priority: 'normal', dueDate: null,
  scheduledAt: `${day}T10:00:00.000Z`, scheduledEndsAt: `${day}T10:30:00.000Z`,
  followUpContext: null, hasOpenOverdueIncident: false, correctionDueAt: null,
  retrospectiveRecordedAt: null, pastMeetingRecordAvailable: false, pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false, meetingHeldDeclaration: null,
  assignmentOffer: null, changeRequest: null,
  workflowContext: {
    allowedCommands: [], allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT'],
    lifecycle, submissionReadiness: null,
  },
};
const original = {
  jobCardId: jobId, meetingAt: originalTime, outcome: 'POSITIVE', unsuccessfulReason: null,
  meetingSummary: baselineSummary, nextFollowUpAt: null, metContactId: null, metContact: null,
  jobCardVersion: 3,
};
const empty = { items: [], total: 0, limit: 25, offset: 0, nextCursor: null };
const matrix = [
  { name: 'phone-320', width: 320, height: 800, touch: true },
  { name: 'phone-390', width: 390, height: 844, touch: true },
  { name: 'tablet', width: 768, height: 1024, touch: true },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'text-200', width: 1280, height: 900, text: 200 },
  { name: 'reflow-400', width: 320, height: 225, touch: true },
];
const drawerMatrix = [...matrix, { name: 'reduced-motion', width: 390, height: 844, touch: true, motion: 'reduce' }];
const drawerProfile = profile === 'drawer-base' || profile === 'drawer';
const standard = matrix.filter(({ name }) => ['phone-390', 'desktop'].includes(name));
const measurements = [];

await mkdir(evidence, { recursive: true });
const vite = await preview({
  root, configFile: false, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 },
});
const address = vite.httpServer.address();
assert(address && typeof address !== 'string');
const url = `http://127.0.0.1:${address.port}/jobs/${jobId}`;

let browser;
async function openCase(label, size, role = 'STAFF') {
  const page = await browser.newPage({
    viewport: { width: size.width, height: size.height }, hasTouch: !!size.touch,
    locale: 'tr-TR', timezoneId: 'Europe/Istanbul',
    reducedMotion: size.motion ?? (drawerProfile ? 'no-preference' : 'reduce'), serviceWorkers: 'block',
  });
  await page.clock.setFixedTime(new Date(clock));
  const actor = {
    ...(role === 'STAFF' ? staff : {
      id: '44444444-4444-4444-8444-444444444444', name: 'Deniz Örnek',
    }),
    role, organizationId, email: 'actor@example.invalid', mustChangePassword: false,
    isActive: true, version: 1, capabilities: { overviewDashboard: false, calendar: false, messaging: false },
  };
  const failures = [];
  const writes = [];
  let current = { ...original };
  let patch = () => { throw new Error('Unexpected meeting PATCH'); };
  let createContact = () => { throw new Error('Unexpected contact POST'); };
  const customerState = { ...customer };
  let readFailures = 0;
  let detailReads = 0;
  page.on('pageerror', error => failures.push(error.message));
  await page.addInitScript(() => Object.defineProperty(window, 'EventSource', { value: undefined }));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const { pathname: path } = new URL(request.url());
    const method = request.method();
    const send = (json, status = 200) => route.fulfill({ json, status });
    if (method === 'PATCH' && path === jobPath + '/meeting-details') {
      const body = request.postDataJSON();
      writes.push(body);
      return patch({ route, send, body, count: writes.length });
    }
    if (method === 'POST' && path === '/api/customers/' + customerId + '/enrichment/contacts') {
      return createContact({ send, body: request.postDataJSON(), customerState });
    }
    if (method === 'POST' && path === '/api/notifications/read-by-entity') return send({ markedCount: 0 });
    if (method === 'GET') {
      if (path === '/api/auth/me') return send({ user: actor });
      if (path === jobPath) {
        detailReads++;
        const submitReady = label === 'drawer-safety';
        return send({ ...job, version: current.jobCardVersion,
          title: current.jobCardVersion === 3 ? title : title + ' · güncel',
          ...(submitReady ? {
            engagementKind: 'SALES_MEETING',
            workflowContext: {
              ...job.workflowContext,
              allowedCommands: ['SUBMIT_FOR_APPROVAL'],
              submissionReadiness: {
                evaluatedAt: clock, ready: true,
                items: [
                  { code: 'MEETING_TIME_VALID', state: 'met' },
                  { code: 'MEETING_OUTCOME_VALID', state: 'met' },
                  { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
                ],
              },
            },
          } : {}),
        });
      }
      if (path === jobPath + '/meeting-details') {
        if (readFailures > 0) {
          readFailures--;
          return send({ error: 'Sentetik okuma hatası.' }, 503);
        }
        return send(current);
      }
      if (path === jobPath + '/sales') return send({ items: [], total: 0, limit: 20, offset: 0 });
      if (path === jobPath + '/sale-create-context') return send({
        sourceVisitId: jobId, sourceVersion: current.jobCardVersion, eligible: false,
        blockedReason: 'SOURCE_NOT_ELIGIBLE', customer: job.customer, assignee: staff,
        plannedContact: null, metContact: null, activeSale: null,
      });
      if (path === jobPath + '/submission-lateness') return send({ open: null });
      if (path === '/api/customers/' + customerId) return send(customerState);
      if (path === '/api/customers/' + customerId + '/enrichment') {
        return send({ canEnrich: drawerProfile && role === 'STAFF', canCreateContact: drawerProfile && role === 'STAFF' });
      }
      if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/web-push/status') return send({ enabled: false, subscribed: false, vapidPublicKey: null });
      if ([
        jobPath + '/notes', jobPath + '/activity', jobPath + '/follow-ups', jobPath + '/overdue-incidents',
        '/api/notifications', '/api/job-cards/change-requests/open', '/api/job-cards/pending-acceptance/past-start',
        '/api/job-cards/assignment-offers/needs-action', '/api/job-cards/unaccepted-past-start',
      ].includes(path)) return send(empty);
    }
    failures.push(`${method} ${path}`);
    return send({ error: 'Beklenmedik fixture isteği.' }, 500);
  });
  await page.goto(url);
  const form = page.locator('.meeting-result-form');
  const summary = form.locator('#meeting-summary');
  const outcome = form.locator('#meeting-outcome');
  const save = form.locator('button[type="submit"]');
  const entry = page.locator('.meeting-summary-header button');
  if (profile === 'drawer') await entry.waitFor();
  else await summary.waitFor();
  await page.getByText('Erişilebilir satış kaydı bulunmuyor.', { exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  if (size.text) await page.addStyleTag({ content: `html { font-size: ${size.text}% !important; }` });

  return {
    page, form, summary, outcome, save, writes, entry,
    handleContact: handler => { createContact = handler; },
    reads: () => detailReads,
    nextReadFails: count => { readFailures = count; },
    handlePatch: handler => { patch = handler; },
    update: values => { current = { ...current, ...values }; },
    current: () => current,
    async refresh() {
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await page.getByRole('heading', { name: title + ' · güncel', exact: true }).first().waitFor();
    },
    async capture(state, target, { touchTarget = false } = {}) {
      await target.waitFor();
      await target.evaluate(el => el.scrollIntoView({ block: 'center' }));
      const geometry = await page.evaluate(() => {
        const form = document.querySelector('.meeting-result-form');
        const drawer = document.querySelector('.meeting-result-drawer .form-drawer');
        const panel = drawer?.getBoundingClientRect();
        return {
          documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth,
          formWidth: form?.clientWidth, formScrollWidth: form?.scrollWidth,
          drawerWidth: drawer?.clientWidth, drawerScrollWidth: drawer?.scrollWidth,
          drawerTop: panel?.top, drawerBottom: panel?.bottom, viewportHeight: innerHeight,
        };
      });
      assert(geometry.documentWidth <= geometry.viewportWidth + 1, JSON.stringify(geometry));
      if (geometry.formWidth !== undefined) {
        assert(geometry.formScrollWidth <= geometry.formWidth + 1, JSON.stringify(geometry));
      }
      if (geometry.drawerWidth !== undefined) {
        assert(geometry.drawerScrollWidth <= geometry.drawerWidth + 1, JSON.stringify(geometry));
        assert(geometry.drawerTop >= -1 && geometry.drawerBottom <= geometry.viewportHeight + 1, JSON.stringify(geometry));
      }
      const box = await target.boundingBox();
      assert(box);
      if (touchTarget && profile !== 'drawer-base') {
        assert(box.height >= 44 && box.width >= 44, JSON.stringify(box));
      }
      if (touchTarget) {
        const unobscured = await target.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        });
        assert(unobscured, `${label} ${state}: shell covers the control`);
      }
      const file = `${label}-${size.name}-${state}.png`;
      await page.screenshot({ path: resolve(evidence, file) });
      measurements.push({ file, state, role, fixture: label, ...size, ...geometry,
        control: touchTarget ? { width: box.width, height: box.height } : undefined,
        patchCount: writes.length, detailReads });
    },
    async close() {
      assert.deepEqual(failures, [], `${label} ${size.name}`);
      await page.close();
    },
  };
}

async function refreshCase(size) {
  const f = await openCase('refresh', size);
  if (standard.includes(size)) {
    await f.capture('app-shell', f.page.getByRole('heading', { name: title, exact: true }).first());
  }
  f.update({ jobCardVersion: 4, meetingSummary: serverSummary });
  await f.refresh();
  await f.page.waitForFunction(text => document.querySelector('#meeting-summary')?.value === text, serverSummary);
  assert.equal(await f.page.getByText('Güncel görüşme bilgileri', { exact: true }).count(), 0);
  await f.summary.fill(localSummary);
  f.update({ jobCardVersion: 5, meetingSummary: 'Sunucunun son özeti.', outcome: 'NO_DECISION' });
  const read = f.page.waitForResponse(response =>
    new URL(response.url()).pathname === jobPath + '/meeting-details');
  await f.refresh();
  await read;
  await f.page.waitForFunction(() => document.querySelector('#meeting-outcome')?.value === 'NO_DECISION');
  if (profile === 'main') {
    assert.equal(await f.summary.inputValue(), 'Sunucunun son özeti.');
  } else {
    assert.equal(await f.summary.inputValue(), localSummary);
    assert(await f.summary.evaluate(el => el === document.activeElement));
    const disclosure = f.page.getByText('Güncel görüşme bilgileri', { exact: true });
    await disclosure.focus();
    await f.page.keyboard.press('Enter');
    await f.page.getByText('Sunucunun son özeti.', { exact: true }).waitFor();
    await f.capture('inspect-current', disclosure, { touchTarget: true });
  }
  await f.capture('after-update', f.summary);
  assert.equal(f.writes.length, 0);
  await f.close();
}

async function reconCase(size, role = 'STAFF') {
  const f = await openCase('recon-' + role.toLowerCase(), size, role);
  const { page } = f;
  const retry = page.getByRole('button', { name: 'Özgün isteği tekrar dene', exact: true });
  let releaseFirstResponse;
  const held = new Promise(resolve => { releaseFirstResponse = resolve; });
  f.handlePatch(async ({ route, send, body, count }) => {
    if (count === 1) {
      await held;
      return route.abort('failed');
    }
    if (count === 2) return send({ code: 'VALIDATION_ERROR', error: validationMessage }, 400);
    assert.equal(count, 3);
    const { clientActionId, expectedVersion, ...fields } = body;
    f.update({ ...fields, jobCardVersion: 5 });
    return send(f.current());
  });

  if (size.name === 'phone-390' && role === 'STAFF' && profile === 'final') {
    const trigger = page.locator('#meeting-actual-at');
    await trigger.tap();
    const wheel = page.getByRole('dialog').filter({ has: page.getByRole('spinbutton') });
    await f.capture('wheel-open', wheel.getByRole('button', { name: 'Tamam', exact: true }), { touchTarget: true });
    await page.keyboard.press('Escape');
    await wheel.waitFor({ state: 'hidden' });
    assert(await trigger.evaluate(el => el === document.activeElement));
  }

  await f.summary.fill(localSummary);
  await f.outcome.selectOption('FOLLOW_UP_REQUIRED');
  const reason = page.locator('#meeting-unsuccessful-reason');
  await reason.waitFor();
  if (profile === 'final') await f.capture('conditional', reason, { touchTarget: true });
  try {
    await f.save.click();
    await page.getByRole('button', { name: 'Kaydediliyor…', exact: true }).waitFor();
    assert(await f.save.isDisabled());
    if (profile === 'final' && role === 'STAFF') await f.capture('pending', f.save);
  } finally {
    releaseFirstResponse();
  }

  await retry.waitFor();
  assert.equal(await f.summary.inputValue(), localSummary);
  await f.save.waitFor();
  if (profile === 'final' && role === 'STAFF') await f.capture('ambiguous', retry, { touchTarget: true });
  f.update({ jobCardVersion: 4, meetingSummary: serverSummary, meetingAt: updatedTime, outcome: 'NO_DECISION' });
  await f.refresh();
  assert.equal(await f.summary.inputValue(), localSummary);
  await retry.click();
  const alert = page.locator('.meeting-details [role="alert"]', { hasText: validationMessage });
  await alert.waitFor();
  await retry.waitFor({ state: 'hidden' });
  assert.deepEqual(f.writes[1], f.writes[0]);
  assert.equal(f.writes.length, 2);
  assert(await alert.evaluate(el => el === document.activeElement));

  if (profile === 'pre-recon') {
    assert.equal(await f.summary.inputValue(), serverSummary);
    assert.equal(await f.outcome.inputValue(), 'NO_DECISION');
    await f.capture('validation', alert);
    await f.capture('draft', f.summary);
  } else {
    assert.equal(await f.summary.inputValue(), localSummary);
    assert.equal(await f.outcome.inputValue(), 'FOLLOW_UP_REQUIRED');
    assert.equal(await reason.inputValue(), '');
    assert.equal(await f.save.isDisabled(), false);
    await f.capture('validation', alert);
    await f.capture('draft', f.summary);
    await reason.selectOption('REQUESTED_LATER');
    await f.save.click();
    const receipt = page.locator('.meeting-details [role="status"]', { hasText: 'Görüşme sonucu kaydedildi.' });
    await receipt.waitFor();
    assert.equal(f.writes.length, 3);
    const save = f.writes[2];
    assert.equal(save.expectedVersion, 4);
    assert.equal(save.meetingAt, updatedTime);
    assert.equal(save.meetingSummary, localSummary);
    assert.equal(save.unsuccessfulReason, 'REQUESTED_LATER');
    assert.notEqual(save.clientActionId, f.writes[0].clientActionId);
    await f.capture('receipt', receipt);
  }
  await f.close();
}

async function conflictCase(size) {
  const f = await openCase('conflict', size);
  f.handlePatch(({ send, body, count }) => {
    if (count === 1) {
      f.update({ jobCardVersion: 4, meetingSummary: serverSummary, meetingAt: null,
        outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'CUSTOMER_UNREACHABLE' });
      f.nextReadFails(2);
      return send({ code: 'VERSION_CONFLICT', error: 'Kart güncellendi.' }, 409);
    }
    assert.equal(count, 2);
    f.update({ meetingSummary: body.meetingSummary, jobCardVersion: 5 });
    return send(f.current());
  });
  await f.summary.fill(localSummary);
  await f.save.click();
  const notice = f.page.locator('[data-job-detail-committed-refresh]');
  const reload = notice.getByRole('button', { name: 'Güncel durumu yenile', exact: true });
  await reload.waitFor();
  assert(await notice.evaluate(el => el === document.activeElement));
  await f.capture('read-failed', reload, { touchTarget: true });
  const reads = f.reads();
  const failedRead = f.page.waitForResponse(response =>
    new URL(response.url()).pathname === jobPath + '/meeting-details' && response.status() === 503);
  await reload.focus();
  await f.page.keyboard.press('Enter');
  await failedRead;
  await reload.waitFor();
  assert.equal(f.reads(), reads + 1);
  assert.equal(f.writes.length, 1);
  await reload.click();
  await notice.waitFor({ state: 'hidden' });
  assert.equal(f.reads(), reads + 2);
  assert.equal(f.writes.length, 1);
  assert.equal(await f.summary.inputValue(), localSummary);
  const time = f.form.locator('#meeting-actual-at');
  assert(await time.evaluate(el => el instanceof HTMLInputElement
    ? el.value === '' : el.querySelector('.wheel-field-placeholder') !== null));
  await f.capture('empty-time', time, { touchTarget: true });
  await f.save.click();
  await f.page.getByText('Görüşme sonucu kaydedildi.', { exact: true }).waitFor();
  assert.equal(f.writes.length, 2);
  assert.equal(f.writes[1].meetingAt, null);
  assert.equal(f.writes[1].expectedVersion, 4);
  await f.close();
}

async function drawerMatrixCase(size, role = 'STAFF') {
  const f = await openCase('drawer-' + role.toLowerCase(), size, role);
  const { page } = f;
  const resultHeading = page.getByRole('heading', { name: 'Görüşme sonucu', exact: true }).first();
  await f.capture('page', resultHeading);
  if (profile === 'drawer') {
    assert.equal(await f.form.count(), 0);
    await f.capture('entry', f.entry, { touchTarget: true });
    await f.entry.click();
  }
  const time = f.form.locator('#meeting-actual-at');
  await f.form.waitFor();
  await f.capture('fields', time, { touchTarget: true });

  await f.outcome.selectOption('FOLLOW_UP_REQUIRED');
  await page.locator('#meeting-unsuccessful-reason').selectOption('CUSTOMER_UNREACHABLE');
  if (await time.evaluate(el => el instanceof HTMLButtonElement)) {
    await time.click();
    const wheel = page.locator('[data-servora-wheel-sheet="true"]');
    await f.capture('wheel', wheel.getByRole('button', { name: 'Tamam', exact: true }), { touchTarget: true });
    await page.keyboard.press('Escape');
    await wheel.waitFor({ state: 'hidden' });
    assert(await time.evaluate(el => el === document.activeElement));
    assert(await f.form.isVisible());
  }
  await f.capture('actions', f.save, { touchTarget: true });
  if (profile === 'drawer') {
    const preview = page.getByRole('heading', { name: 'İşlem sonucu', exact: true });
    assert(await preview.isVisible());
    await f.form.getByRole('button', { name: 'Vazgeç', exact: true }).click();
    assert(await f.entry.evaluate(el => el === document.activeElement));
  }
  await f.close();
}

async function drawerSafetyCase(size) {
  const f = await openCase('drawer-safety', size);
  const { page } = f;
  const drawer = page.locator('.meeting-result-drawer .form-drawer');
  const close = drawer.getByRole('button', { name: 'Formu kapat', exact: true });
  const discard = drawer.getByRole('button', { name: 'Vazgeç', exact: true });
  const retry = drawer.getByRole('button', { name: 'Özgün isteği tekrar dene', exact: true });
  const backdrop = page.locator('.meeting-result-drawer .form-drawer-backdrop');
  const name = drawer.locator('#meeting-new-contact-name');
  async function assertPendingLock() {
    for (const button of [close, backdrop, discard]) assert(await button.isDisabled());
    for (const key of ['Escape', 'Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      assert(await drawer.evaluate(el => el === document.activeElement));
    }
  }
  await f.entry.click();
  assert(await close.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert(await f.save.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert(await close.evaluate(el => el === document.activeElement));
  const submit = page.getByRole('button', { name: 'Kontrole gönder', exact: true });
  await f.summary.fill(localSummary);
  await close.click();
  await f.capture('draft-closed', page.locator('.meeting-draft-status'));
  assert.equal(await f.entry.textContent(), 'Düzenlemeye devam et');
  assert(await submit.isEnabled());
  await submit.click();
  const submitDialog = page.getByRole('dialog');
  const submitWarning = submitDialog.getByText('Kaydedilmemiş görüşme değişiklikleri var.', { exact: false });
  await f.capture('draft-before-submit', submitWarning);
  assert((await submitWarning.textContent()).includes('yalnızca kayıtlı görüşme bilgileri kullanılır'));
  await submitDialog.getByRole('button', { name: 'Vazgeç', exact: true }).click();
  await f.entry.click();
  assert.equal(await f.summary.inputValue(), localSummary);
  await f.summary.fill(baselineSummary);
  const add = drawer.getByRole('button', { name: 'Yeni ilgili kişi ekle', exact: true });
  await add.click();
  assert(await name.evaluate(el => el === document.activeElement));
  const cancelContact = drawer.getByRole('button', { name: 'Kişi eklemeyi iptal et', exact: true });
  await cancelContact.focus();
  await page.keyboard.press('Enter');
  assert(await add.evaluate(el => el === document.activeElement));
  await add.click();
  const fields = [
    [name, 'Yeni Doktor'],
    [drawer.locator('#meeting-new-contact-title'), 'Ortodontist'],
    [drawer.locator('#meeting-new-contact-phone'), '5551234567'],
    [drawer.locator('#meeting-new-contact-email'), 'new@example.test'],
  ];
  for (const [field, value] of fields) await field.fill(value);
  const entered = await Promise.all(fields.map(([field]) => field.inputValue()));
  await close.click();
  await f.entry.click();
  assert.deepEqual(await Promise.all(fields.map(([field]) => field.inputValue())), entered);
  let finishContact;
  const contactPending = new Promise(resolve => { finishContact = resolve; });
  const contact = {
    id: '99999999-9999-4999-8999-999999999999', customerId, organizationId,
    name: 'Yeni Doktor', title: 'Ortodontist', phone: '+905551234567', email: 'new@example.test',
    isActive: true, isPrimary: false, version: 1, hasOperationHistory: false,
  };
  f.handleContact(async ({ send, body, customerState }) => {
    assert.equal(body.name, contact.name);
    await contactPending;
    Object.assign(customerState, { version: 2, contacts: [contact] });
    return send({ customer: customerState, contact }, 201);
  });
  await name.press('Enter');
  const adding = drawer.getByRole('button', { name: 'Ekleniyor…', exact: true });
  await adding.waitFor();
  await assertPendingLock();
  await f.capture('contact-pending', adding);
  finishContact();
  await name.waitFor({ state: 'hidden' });
  const picker = drawer.locator('#meeting-met-contact');
  await page.waitForFunction(() => document.activeElement?.id === 'meeting-met-contact');
  assert.equal(await picker.inputValue(), contact.id);
  await f.capture('contact-added', picker, { touchTarget: true });

  await f.summary.fill('x'.repeat(4001));
  await f.save.click();
  const alert = drawer.locator('.detail-feedback-error');
  await f.capture('validation', alert);
  assert(await alert.evaluate(el => el === document.activeElement));
  assert.equal(f.writes.length, 0);
  await f.summary.fill(localSummary);
  let finishWrite;
  const meetingPending = new Promise(resolve => { finishWrite = resolve; });
  f.handlePatch(async ({ route, send, body, count }) => {
    if (count === 1) {
      await meetingPending;
      return route.abort('failed');
    }
    if (count === 2) return send({ code: 'VALIDATION_ERROR', error: validationMessage }, 400);
    if (count === 3) {
      f.update({ jobCardVersion: 5, meetingAt: null, outcome: 'FOLLOW_UP_REQUIRED',
        unsuccessfulReason: 'CUSTOMER_UNREACHABLE', meetingSummary: serverSummary });
      f.nextReadFails(1);
      return send({ code: 'VERSION_CONFLICT', error: 'Kart güncellendi.' }, 409);
    }
    assert.equal(count, 4);
    const { expectedVersion, clientActionId, ...updates } = body;
    assert.equal(expectedVersion, 5);
    assert.equal(updates.meetingAt, null);
    f.update({ ...updates, metContact: { id: contact.id, name: contact.name, title: contact.title },
      jobCardVersion: 6 });
    return send(f.current());
  });
  await f.save.click();
  const saving = drawer.getByRole('button', { name: 'Kaydediliyor…', exact: true });
  await saving.waitFor();
  await assertPendingLock();
  await f.capture('save-pending', saving);
  finishWrite();
  await retry.waitFor();
  assert(await discard.isDisabled());
  const unknownStatus = drawer.locator('.meeting-result-unknown[role="status"]');
  await f.capture('unknown-message', unknownStatus);
  assert(await unknownStatus.evaluate(el => el === document.activeElement));
  await f.capture('unknown', retry, { touchTarget: true });
  await close.click();
  assert(await f.entry.evaluate(el => el === document.activeElement));
  const pageWarning = page.locator('.meeting-details .meeting-result-unknown[role="status"]');
  await f.capture('unknown-closed', pageWarning);
  assert(await submit.isDisabled());
  await f.capture('unknown-submit-locked', submit);
  await f.entry.click();
  assert.equal(await f.summary.inputValue(), localSummary);
  f.update({ jobCardVersion: 4, meetingAt: updatedTime, outcome: 'NO_DECISION', meetingSummary: serverSummary });
  await f.refresh();
  await retry.click();
  await retry.waitFor({ state: 'hidden' });
  await alert.waitFor();
  assert.deepEqual(f.writes[0], f.writes[1]);
  assert.equal(await f.summary.inputValue(), localSummary);
  assert.equal(await f.outcome.inputValue(), 'NO_DECISION');
  await f.capture('recon-b', alert);
  await f.save.click();
  const reload = drawer.getByRole('button', { name: 'Güncel durumu yenile', exact: true });
  await reload.waitFor();
  assert(await reload.locator('..').evaluate(el => el === document.activeElement));
  await f.capture('conflict-read', reload, { touchTarget: true });
  await reload.press('Enter');
  await reload.waitFor({ state: 'hidden' });
  assert.equal(f.writes.length, 3);
  assert.equal(await f.summary.inputValue(), localSummary);
  await f.save.click();
  await drawer.waitFor({ state: 'hidden' });
  const receipt = page.getByRole('status').filter({ hasText: 'Görüşme sonucu kaydedildi.' });
  await receipt.waitFor();
  assert.equal(await receipt.count(), 1);
  assert.equal(await receipt.locator('xpath=ancestor::*[@role="dialog"]').count(), 0);
  assert(await submit.isEnabled());
  await f.capture('page-receipt', receipt);
  await f.close();
}

try {
  browser = await chromium.launch({
    headless: true, executablePath: process.env.F10_BROWSER_EXECUTABLE || undefined,
  });
  if (drawerProfile) {
    for (const size of drawerMatrix) await drawerMatrixCase(size);
    if (profile === 'drawer') {
      await drawerSafetyCase(standard[0]);
      await drawerMatrixCase(standard[0], 'MANAGER');
      await drawerMatrixCase(standard[1], 'ADMIN');
    }
  } else {
    if (profile !== 'pre-recon') {
      for (const size of matrix) await refreshCase(size);
    }
    if (profile !== 'main') {
      for (const size of standard) await reconCase(size);
    }
    if (profile === 'final') {
      for (const size of standard) await conflictCase(size);
      await reconCase(standard[0], 'MANAGER');
      await reconCase(standard[1], 'ADMIN');
    }
  }
  await writeFile(resolve(evidence, 'measurements.json'), JSON.stringify({
    source, profile, browser: browser.version(), role: 'see measurements',
    locale: 'tr-TR', timezone: 'Europe/Istanbul', clock, reducedMotion: drawerProfile ? 'separate matrix case' : true,
    zoomMethod: '1280x900 at 400% represented by 320x225 CSS pixels',
    textMethod: 'root font-size set to 200%',
    boundary: 'Built AppShell and JobDetail; local synthetic HTTP; online event drives real refresh with SSE disabled',
    measurements,
  }, null, 2) + '\n');
  console.info(`F10 ${profile} ${source} passed; ${measurements.length} captures in ${evidence}`);
} finally {
  await browser?.close();
  await vite.close();
}
