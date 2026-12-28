import assert from 'node:assert/strict';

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

async function setupRoutedPage(browser, baseUrl, mode, role, expectedErrors = []) {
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
    if (msg.type() === 'error' && !expectedErrors.some(pattern => pattern.test(msg.text()))) consoleErrors.push(msg.text());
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
        role: role === 'ADMIN' ? 'ADMIN' : 'MANAGER',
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

export { MODES, setupRoutedPage, jobId, contactId, customerId, contactRecord, staff };
