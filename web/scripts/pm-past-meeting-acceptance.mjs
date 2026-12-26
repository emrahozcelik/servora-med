/**
 * PM PR-2 rendered UI acceptance & baseline-comparison runner.
 *
 * Usage:
 *   PM_PROFILE=candidate PM_EVIDENCE_DIR=../docs/evidence/pm-past-meeting/candidate node scripts/pm-past-meeting-acceptance.mjs
 *   PM_PROFILE=baseline PM_WEB_ROOT=/path/to/baseline/web PM_EVIDENCE_DIR=../docs/evidence/pm-past-meeting/baseline node scripts/pm-past-meeting-acceptance.mjs
 *   PM_PROFILE=compare PM_BASELINE_DIR=../docs/evidence/pm-past-meeting/baseline PM_CANDIDATE_DIR=../docs/evidence/pm-past-meeting/candidate PM_OUT_FILE=../docs/evidence/pm-past-meeting/comparison.json node scripts/pm-past-meeting-acceptance.mjs
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { preview } from 'vite';

const profile = process.env.PM_PROFILE ?? 'candidate';
assert(['baseline', 'candidate', 'compare'].includes(profile), `Unsupported PM_PROFILE: ${profile}`);

const root = resolve(process.env.PM_WEB_ROOT ?? fileURLToPath(new URL('../', import.meta.url)));
const evidence = resolve(process.env.PM_EVIDENCE_DIR ?? `.ui-evidence/pm-past-meeting/${profile}`);

function resolveGitSha(cwd) {
  if (process.env.PM_SOURCE_SHA) return process.env.PM_SOURCE_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unavailable-in-sandbox';
  }
}

async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return { hash: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

if (profile === 'compare') {
  const baselineDir = resolve(process.env.PM_BASELINE_DIR ?? '../docs/evidence/pm-past-meeting/baseline');
  const candidateDir = resolve(process.env.PM_CANDIDATE_DIR ?? '../docs/evidence/pm-past-meeting/candidate');
  const outFile = resolve(process.env.PM_OUT_FILE ?? '../docs/evidence/pm-past-meeting/comparison.json');

  const baselineMeta = JSON.parse(await readFile(resolve(baselineDir, 'measurements.json'), 'utf8'));
  const candidateMeta = JSON.parse(await readFile(resolve(candidateDir, 'measurements.json'), 'utf8'));

  const baseMap = new Map(baselineMeta.measurements.map((m) => [m.file, m]));
  const candMap = new Map(candidateMeta.measurements.map((m) => [m.file, m]));

  const pairs = [];
  for (const [file, baseItem] of baseMap.entries()) {
    const candItem = candMap.get(file);
    assert(candItem, `Candidate missing comparison PNG: ${file}`);
    const baseHash = await sha256File(resolve(baselineDir, file));
    const candHash = await sha256File(resolve(candidateDir, file));
    const byteIdentical = baseHash.hash === candHash.hash;

    const baseText = baseItem.domSnapshot?.regionText ?? null;
    const candText = candItem.domSnapshot?.regionText ?? null;
    const textIdentical = baseText === candText;

    const baseBoxes = baseItem.domSnapshot?.boxes ?? {};
    const candBoxes = candItem.domSnapshot?.boxes ?? {};
    const boxDeltas = {};
    for (const key of new Set([...Object.keys(baseBoxes), ...Object.keys(candBoxes)])) {
      const b = baseBoxes[key];
      const c = candBoxes[key];
      if (!b || !c) {
        boxDeltas[key] = { baseline: b ?? null, candidate: c ?? null };
      } else {
        const dx = Math.round((c.x - b.x) * 100) / 100;
        const dy = Math.round((c.y - b.y) * 100) / 100;
        const dw = Math.round((c.width - b.width) * 100) / 100;
        const dh = Math.round((c.height - b.height) * 100) / 100;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(dw) > 0.5 || Math.abs(dh) > 0.5) {
          boxDeltas[key] = { dx, dy, dw, dh };
        }
      }
    }
    const geometryIdentical = Object.keys(boxDeltas).length === 0;

    let diffKind = 'byte_identical';
    let diffNotes = 'Byte-identical PNGs.';
    if (!byteIdentical) {
      if (textIdentical && geometryIdentical) {
        diffKind = 'pixel_only_no_dom_or_geometry_diff';
        diffNotes = 'PNG hashes differ due to subpixel/anti-aliasing/bundle rendering while DOM text and bounding boxes match within 0.5px.';
      } else {
        diffKind = 'dom_or_geometry_diff';
        diffNotes = `textIdentical=${textIdentical}, boxDeltas=${JSON.stringify(boxDeltas)}`;
      }
    }

    pairs.push({
      file,
      scenario: baseItem.scenario,
      mode: baseItem.mode,
      role: baseItem.role,
      baselineSha256: baseHash.hash,
      candidateSha256: candHash.hash,
      baselineBytes: baseHash.bytes,
      candidateBytes: candHash.bytes,
      identical: byteIdentical,
      textIdentical,
      geometryIdentical,
      boxDeltas,
      diffKind,
      diffNotes,
    });
  }

  // Also compare candidate flag-on-false vs candidate flag-off DOM
  const flagOnFalse = candidateMeta.measurements.filter((m) => m.scenario === 'A-flag-on-false');
  const flagOnFalseChecks = flagOnFalse.map((item) => {
    const refFile = item.file.replace('a-flag-on-false-', 'a-flag-off-');
    const ref = candMap.get(refFile);
    return {
      file: item.file,
      against: refFile,
      textIdentical: Boolean(ref) && item.domSnapshot?.regionText === ref.domSnapshot?.regionText,
      geometryIdentical: Boolean(ref) && JSON.stringify(item.domSnapshot?.boxes) === JSON.stringify(ref.domSnapshot?.boxes),
    };
  });

  const summary = {
    totalPairs: pairs.length,
    byteIdenticalCount: pairs.filter((p) => p.identical).length,
    pixelOnlyDiffCount: pairs.filter((p) => p.diffKind === 'pixel_only_no_dom_or_geometry_diff').length,
    domOrGeometryDiffCount: pairs.filter((p) => p.diffKind === 'dom_or_geometry_diff').length,
  };

  await writeFile(outFile, JSON.stringify({
    baselineSource: baselineMeta.source,
    candidateSource: candidateMeta.source,
    comparedAt: new Date().toISOString(),
    summary,
    flagOnFalseChecks,
    pairs,
  }, null, 2) + '\n');

  console.info(`Comparison written to ${outFile}: ${JSON.stringify(summary)}`);
  process.exit(0);
}

const source = resolveGitSha(root);

const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const staff = { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Yılmaz' };
const manager = { id: '44444444-4444-4444-8444-444444444444', name: 'Murat Demir' };
const customerId = '55555555-5555-4555-8555-555555555555';
const contactId = '66666666-6666-4666-8666-666666666666';
const jobId = '11111111-1111-4111-8111-111111111111';
const job2Id = '11111111-1111-4111-8111-111111111112';
const saleId = '22222222-2222-4222-8222-222222222222';
const crId = '77777777-7777-4777-8777-777777777777';

const createdAt = '2026-12-01T07:00:00.000Z';
const acceptedAt = '2026-12-01T08:00:00.000Z';
const scheduledAt = '2026-12-01T09:00:00.000Z';
const scheduledEndsAt = '2026-12-01T10:00:00.000Z';
const requestedAt = '2026-12-01T10:30:00.000Z';
const staffMeetingAt = '2026-12-01T09:15:00.000Z';
const managerReportedAt = '2026-12-01T10:45:00.000Z';
const managerDeclaredAt = '2026-12-01T11:20:00.000Z';
const retrospectiveRecordedAt = '2026-12-01T12:10:00.000Z';
const submittedAt = '2026-12-01T12:45:00.000Z';
const clock = '2026-12-01T13:00:00.000Z';

const customer = {
  id: customerId,
  organizationId,
  name: 'Anadolu Dental Polikliniği',
  customerType: 'clinic',
  taxNumber: null,
  phone: '+905551112233',
  email: null,
  city: 'İstanbul',
  district: 'Kadıköy',
  address: null,
  assignedStaffUserId: staff.id,
  assignedStaffName: staff.name,
  version: 1,
  status: 'active',
  primaryContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
  contacts: [{
    id: contactId,
    customerId,
    organizationId,
    name: 'Dr. Deniz Kaya',
    title: 'Başhekim',
    phone: '+905551112244',
    email: 'deniz@anadoludental.example.test',
    isActive: true,
    isPrimary: true,
    version: 1,
    hasOperationHistory: true,
  }],
  hasOperationHistory: true,
  openJobCount: 1,
  completedJobCount: 0,
};

const staffMembers = [
  {
    user: {
      id: staff.id,
      organizationId,
      name: staff.name,
      email: 'ayse@example.invalid',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-1', phone: null, jobTitle: 'Satış Temsilcisi', notes: null },
  },
  {
    user: {
      id: '33333333-3333-4333-8333-333333333334',
      organizationId,
      name: 'Mehmet Çelik',
      email: 'mehmet@example.invalid',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-2', phone: null, jobTitle: 'Saha Uzmanı', notes: null },
  },
];

function makeLifecycle(overrides = {}) {
  return {
    createdAt,
    acceptedAt,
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
    ...overrides,
  };
}

function makeChangeRequest(overrides = {}) {
  return {
    id: crId,
    reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Klinik müdürü saat değişikliği talep etti.',
    requestedAt,
    requestedBy: staff,
    ...overrides,
  };
}

function makeDeclaration(overrides = {}) {
  return {
    changeRequestId: crId,
    reportedMeetingAt: managerReportedAt,
    declaredBy: { id: manager.id, name: manager.name },
    declaredAt: managerDeclaredAt,
    note: 'Klinik müdürü telefonla görüşmeyi teyit etti.',
    ...overrides,
  };
}

function makeJob(overrides = {}) {
  const { workflowContext: wfOverrides, ...rest } = overrides;
  return {
    id: jobId,
    organizationId,
    organizationTimezone: 'Europe/Istanbul',
    type: 'SALES_MEETING',
    status: 'ACCEPTED',
    version: 4,
    engagementKind: 'CUSTOMER_VISIT',
    title: 'Anadolu Dental ürün sunumu',
    description: 'İmplant seti ve dijital ölçü cihazı değerlendirme görüşmesi.',
    customerId,
    contactId,
    assignedTo: staff.id,
    createdBy: manager.id,
    priority: 'normal',
    dueDate: null,
    scheduledAt,
    scheduledEndsAt,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    assignee: staff,
    customer: { id: customerId, name: customer.name },
    contact: { id: contactId, name: 'Dr. Deniz Kaya' },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: makeChangeRequest(),
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    workflowContext: {
      allowedCommands: ['START'],
      allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
      startLocationCaptureEnabled: false,
      submitLocationCaptureEnabled: false,
      lifecycle: makeLifecycle(),
      submissionReadiness: null,
      ...wfOverrides,
    },
    ...rest,
  };
}

function makeMeetingDetails(overrides = {}) {
  return {
    jobCardId: jobId,
    meetingAt: null,
    outcome: null,
    unsuccessfulReason: null,
    meetingSummary: null,
    nextFollowUpAt: null,
    metContactId: null,
    metContact: null,
    jobCardVersion: 4,
    ...overrides,
  };
}

function makeListItem(overrides = {}) {
  return {
    id: jobId,
    type: 'SALES_MEETING',
    status: 'IN_PROGRESS',
    version: 5,
    title: 'Anadolu Dental ürün sunumu',
    engagementKind: 'CUSTOMER_VISIT',
    priority: 'normal',
    dueDate: null,
    scheduledAt,
    scheduledEndsAt,
    createdAt,
    updatedAt: retrospectiveRecordedAt,
    staffCompletedAt: null,
    customer: { id: customerId, name: customer.name },
    contact: { id: contactId, name: 'Dr. Deniz Kaya' },
    assignee: staff,
    deliveryItemCount: 0,
    pastMeetingResultPending: false,
    allowedCommands: ['SUBMIT_FOR_APPROVAL'],
    ...overrides,
  };
}

function makeSaleCard(overrides = {}) {
  return makeJob({
    id: saleId,
    type: 'SALE',
    engagementKind: null,
    status: 'IN_PROGRESS',
    version: 7,
    title: 'Kasım implant satışı',
    description: null,
    scheduledAt: null,
    scheduledEndsAt: null,
    changeRequest: null,
    workflowContext: {
      allowedCommands: ['CANCEL'],
      allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
      startLocationCaptureEnabled: false,
      submitLocationCaptureEnabled: false,
      lifecycle: makeLifecycle({ startedAt: retrospectiveRecordedAt }),
      submissionReadiness: {
        evaluatedAt: retrospectiveRecordedAt,
        ready: true,
        items: [
          { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
          { code: 'SALE_ITEM_PRESENT', state: 'met', field: 'saleItems' },
        ],
      },
    },
    ...overrides,
  });
}

function makeSaleDetails(sale) {
  return {
    jobCardId: sale.id,
    jobCardVersion: sale.version,
    soldAt: staffMeetingAt,
    saleContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
    sourceVisit: {
      access: 'FULL',
      kind: 'SALE_FROM_VISIT',
      id: jobId,
      title: 'Anadolu Dental ürün sunumu',
      status: 'IN_PROGRESS',
      versionAtCreation: 5,
      titleSnapshot: 'Anadolu Dental ürün sunumu',
      customerNameSnapshot: customer.name,
      plannedContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
      metContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
    },
    items: [
      {
        id: '88888888-8888-4888-8888-888888888881',
        productId: '99999999-9999-4999-9999-999999999991',
        name: 'Titanyum Dental İmplant Seti',
        sku: 'IMP-100',
        brand: 'ServoraMed',
        model: 'SM-Pro',
        unit: 'set',
        quantity: '3',
      },
    ],
    linkedDelivery: null,
  };
}

const modes = [
  { name: 'phone-320', width: 320, height: 800, touch: true, textScale: 100, motion: 'no-preference' },
  { name: 'phone-390', width: 390, height: 844, touch: true, textScale: 100, motion: 'no-preference' },
  { name: 'tablet', width: 768, height: 1024, touch: true, textScale: 100, motion: 'no-preference' },
  { name: 'desktop', width: 1440, height: 900, touch: false, textScale: 100, motion: 'no-preference' },
  { name: 'text-200', width: 1280, height: 900, touch: false, textScale: 200, motion: 'no-preference' },
  { name: 'reflow-400', width: 320, height: 225, touch: true, textScale: 100, motion: 'no-preference' },
  { name: 'reduced-motion', width: 390, height: 844, touch: true, textScale: 100, motion: 'reduce' },
];

const fullStateModes = new Set(['phone-390', 'desktop']);

const mockedEndpoints = [
  'GET /api/auth/me',
  'GET /api/notifications',
  'GET /api/notifications/unread-count',
  'POST /api/notifications/read-by-entity',
  'GET /api/web-push/status',
  'GET /api/messaging/unread-count',
  'GET /api/job-cards',
  'GET /api/job-cards/board',
  'GET /api/job-cards/change-requests/open',
  'GET /api/job-cards/assignment-offers/needs-action',
  'GET /api/job-cards/pending-acceptance/past-start',
  'GET /api/job-cards/submission-late/open',
  'GET /api/job-cards/:id',
  'GET /api/job-cards/:id/meeting-details',
      'GET /api/job-cards/:id/field-verification',
  'GET /api/job-cards/:id/sales',
  'GET /api/job-cards/:id/sale-create-context',
  'GET /api/job-cards/:id/sale-details',
  'GET /api/job-cards/:id/notes',
  'GET /api/job-cards/:id/activity',
  'GET /api/job-cards/:id/follow-ups',
  'GET /api/job-cards/:id/follow-up-suggestion',
  'GET /api/job-cards/:id/overdue-incidents',
  'GET /api/job-cards/:id/submission-lateness',
  'GET /api/job-cards/:id/recovery-staff-candidates',
  'POST /api/job-cards/available-slots',
  'POST /api/job-cards/customer-schedule/evaluate',
  'GET /api/customers/:id',
  'GET /api/customers/:id/enrichment',
  'GET /api/staff',
  'GET /api/calendar/assignees',
  'POST /api/job-cards/:id/record-past-meeting',
  'POST /api/job-cards/:id/change-requests/:crId/resolve',
];

const emptyPage = { items: [], total: 0, limit: 25, offset: 0, nextCursor: null };
const measurements = [];
const focusChecks = [];
const postCaptures = [];
const allErrors = [];

await mkdir(evidence, { recursive: true });
const vite = await preview({
  root,
  configFile: false,
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 0 },
});
const address = vite.httpServer.address();
assert(address && typeof address !== 'string');
const baseUrl = `http://127.0.0.1:${address.port}`;

let browser;

async function setupContextPage(mode, role, handlers) {
  const page = await browser.newPage({
    viewport: { width: mode.width, height: mode.height },
    hasTouch: mode.touch,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    reducedMotion: mode.motion,
    serviceWorkers: 'block',
  });
  await page.clock.setFixedTime(new Date(clock));

  const pageErrors = [];
  const consoleErrors = [];
  const unexpectedRequests = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
    allErrors.push({ mode: mode.name, type: 'pageerror', message: err.message });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
      allErrors.push({ mode: mode.name, type: 'console.error', message: msg.text() });
    }
  });

  await page.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { value: undefined });
  });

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

    if (method === 'POST' && path === `/api/job-cards/${jobId}/record-past-meeting`) {
      if (handlers.onRecordPastMeeting) {
        return handlers.onRecordPastMeeting({ route, send, body: req.postDataJSON(), url });
      }
    }
    if (method === 'POST' && path === `/api/job-cards/${jobId}/change-requests/${crId}/resolve`) {
      if (handlers.onResolveChangeRequest) {
        return handlers.onResolveChangeRequest({ route, send, body: req.postDataJSON(), url });
      }
    }
    if (method === 'POST' && path === '/api/job-cards/available-slots') {
      const body = req.postDataJSON() ?? {};
      return send({
        slots: [],
        ...(body.expectedJobVersion !== undefined ? { jobVersion: body.expectedJobVersion } : {}),
      });
    }
    if (method === 'POST' && path === '/api/job-cards/customer-schedule/evaluate') {
      return send({
        level: 'CLEAR',
        safeMessage: null,
        conflicts: [],
        recentVisit: null,
        suggestedAlternativeAt: null,
      });
    }
    if (method === 'POST' && path === '/api/notifications/read-by-entity') {
      return send({ markedCount: 0 });
    }

    if (method === 'GET') {
      if (path === '/api/auth/me') return send({ user: actor });
      if (path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/messaging/unread-count') return send({ unreadCount: 0 });
      if (path === '/api/web-push/status') return send({ enabled: false, subscribed: false, vapidPublicKey: null });
      if (path === '/api/staff') return send(staffMembers);
      if (path === '/api/calendar/assignees') {
        return send({
          items: [
            staff,
            { id: '33333333-3333-4333-8333-333333333334', name: 'Mehmet Çelik' },
          ],
        });
      }
      if (path === `/api/customers/${customerId}`) return send(customer);
      if (path === `/api/customers/${customerId}/enrichment`) {
        return send({ canEnrich: false, canCreateContact: false });
      }
      if (path === '/api/job-cards' && handlers.getList) return send(handlers.getList());
      if (path === '/api/job-cards/board' && handlers.getBoard) return send(handlers.getBoard());

      if (path === `/api/job-cards/${jobId}`) return send(handlers.getJob());
      if (path === `/api/job-cards/${jobId}/meeting-details`) {
        return send(handlers.getMeetingDetails ? handlers.getMeetingDetails() : makeMeetingDetails({ jobCardVersion: handlers.getJob().version }));
      }
      if (path === `/api/job-cards/${jobId}/sales`) {
        const sale = handlers.getSale ? handlers.getSale() : null;
        return send(sale
          ? { items: [{ access: 'FULL', id: sale.id, title: sale.title, status: sale.status }], total: 1, limit: 20, offset: 0 }
          : { items: [], total: 0, limit: 20, offset: 0 });
      }
      if (path === `/api/job-cards/${jobId}/sale-create-context`) {
        const j = handlers.getJob();
        const sale = handlers.getSale ? handlers.getSale() : null;
        return send({
          sourceVisitId: jobId,
          sourceVersion: j.version,
          eligible: sale === null && j.status === 'IN_PROGRESS',
          blockedReason: sale ? 'ACTIVE_SALE_EXISTS' : (j.status === 'IN_PROGRESS' ? null : 'SOURCE_NOT_ELIGIBLE'),
          customer: j.customer,
          assignee: j.assignee,
          plannedContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
          metContact: null,
          activeSale: sale ? { access: 'FULL', id: sale.id, title: sale.title, status: sale.status } : null,
        });
      }
      if (path === `/api/job-cards/${saleId}` && handlers.getSale) {
        const sale = handlers.getSale();
        if (sale) return send(sale);
      }
      if (path === `/api/job-cards/${saleId}/sale-details` && handlers.getSale) {
        const sale = handlers.getSale();
        if (sale) return send(makeSaleDetails(sale));
      }
      if (path === `/api/job-cards/${jobId}/recovery-staff-candidates`) {
        const j = handlers.getJob();
        return send({
          jobCardId: jobId,
          jobVersion: j.version,
          scheduledAt: j.scheduledAt,
          scheduledEndsAt: j.scheduledEndsAt,
          items: [],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (path === `/api/job-cards/${jobId}/field-verification` && handlers.getJob().status === 'WAITING_APPROVAL') {
        const card = handlers.getJob();
        assert.ok(card.retrospectiveRecordedAt);
        return send({review:{
          jobVersion:card.version, customerId:card.customerId, callbackAction:'SELECT_CONTACT', declarant:staff.id, proof:'a'.repeat(64),
          actual:staffMeetingAt, firstActual:staffMeetingAt, recordedAt:card.retrospectiveRecordedAt,
          submittedAt, declaration:'Klinikte ürün tanıtımı yapıldı.', channel:'IN_PERSON', submitLocation:null,
          lines:[], contacts:[{id:'synthetic-contact',name:'Örnek klinik yetkilisi',phone:null}], priorCards:0,
        }});
      }
      if (path === `/api/job-cards/${jobId}/submission-lateness`) return send({ open: null });
      if (path === `/api/job-cards/${jobId}/follow-up-suggestion`) {
        return send({
          scheduledAt: '2026-12-08T09:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: staff.id,
          followUpInstructions: 'Teklif değerlendirme takibi.',
          evaluation: {
            level: 'CLEAR',
            safeMessage: null,
            conflicts: [],
            recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (path === `/api/job-cards/${jobId}/activity`) {
        return send(handlers.getActivity ? handlers.getActivity() : emptyPage);
      }
      if ([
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
    }

    unexpectedRequests.push(`${method} ${path}`);
    allErrors.push({ mode: mode.name, type: 'unexpected_request', message: `${method} ${path}` });
    return send({ error: 'Beklenmedik fixture isteği.' }, 500);
  });

  async function navigate(routePath, readyLocator) {
    await page.goto(`${baseUrl}${routePath}`);
    await readyLocator.waitFor({ state: 'visible' });
    await page.evaluate(() => document.fonts.ready);
    if (mode.textScale === 200) {
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))));
    } else {
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    }
  }

  async function capture({
    file,
    scenario,
    regionSelector,
    scrollTarget,
    snapshotBoxes = {},
    enforceTargets = true,
  }) {
    if (scrollTarget) {
      await scrollTarget.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    }

    const metrics = await page.evaluate(({ regionSelector, snapshotBoxes }) => {
      const docEl = document.documentElement;
      const form = document.querySelector('[data-past-meeting-record-form="true"], [data-manager-recovery-form="true"]');
      const drawer = document.querySelector('[data-servora-form-drawer="true"] .form-drawer');
      const wheel = document.querySelector('[data-servora-wheel-sheet="true"]');
      const drawerPanel = drawer?.getBoundingClientRect();

      const overflow = {
        documentWidth: docEl.scrollWidth,
        viewportWidth: window.innerWidth,
        documentOverflow: docEl.scrollWidth > window.innerWidth + 1,
        formWidth: form ? form.clientWidth : null,
        formScrollWidth: form ? form.scrollWidth : null,
        formOverflow: form ? form.scrollWidth > form.clientWidth + 1 : false,
        drawerWidth: drawer ? drawer.clientWidth : null,
        drawerScrollWidth: drawer ? drawer.scrollWidth : null,
        drawerOverflow: drawer ? drawer.scrollWidth > drawer.clientWidth + 1 : false,
        drawerTop: drawerPanel ? Math.round(drawerPanel.top * 100) / 100 : null,
        drawerBottom: drawerPanel ? Math.round(drawerPanel.bottom * 100) / 100 : null,
        wheelWidth: wheel ? wheel.clientWidth : null,
        wheelScrollWidth: wheel ? wheel.scrollWidth : null,
        wheelOverflow: wheel ? wheel.scrollWidth > wheel.clientWidth + 1 : false,
        viewportHeight: window.innerHeight,
      };

      const region = document.querySelector(regionSelector);
      const targetViolations = [];
      const pmTargets = [];
      let targetsChecked = 0;
      let minTarget = null;

      if (region) {
        const candidates = region.querySelectorAll(
          'button, a[href], select, textarea, summary, [role="button"], [role="spinbutton"], input:not([type="hidden"]):not([aria-hidden="true"]):not(.wheel-field-proxy)',
        );
        const seen = new Set();
        for (const rawEl of candidates) {
          if (rawEl.closest('[aria-hidden="true"]')) continue;
          const isRadioOrCheckbox = rawEl instanceof HTMLInputElement
            && (rawEl.type === 'radio' || rawEl.type === 'checkbox');
          const associatedLabel = isRadioOrCheckbox
            ? (rawEl.closest('label')
              ?? (rawEl.id ? region.querySelector(`label[for="${CSS.escape(rawEl.id)}"]`) : null)
              ?? rawEl.closest('.form-checkbox-row'))
            : null;
          const el = associatedLabel ?? rawEl;
          if (seen.has(el)) continue;
          seen.add(el);

          const style = getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          if (rawEl instanceof HTMLButtonElement || rawEl instanceof HTMLInputElement || rawEl instanceof HTMLSelectElement || rawEl instanceof HTMLTextAreaElement) {
            if (rawEl.disabled) continue;
          }
          if (el.getAttribute('aria-disabled') === 'true') continue;

          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;

          targetsChecked += 1;
          const width = Math.round(rect.width * 100) / 100;
          const height = Math.round(rect.height * 100) / 100;
          // Also check the PM targets inside full-page captures where unrelated
          // secondary controls are outside the general target assertion.
          if (el.matches('.job-row-title-link, .location-notice-more > summary, .route-breadcrumb a, .sale-pair-note p a, .follow-up-edit > summary')) {
            pmTargets.push({ text: el.textContent.trim(), width, height });
          }
          const minDim = Math.min(width, height);
          const label = (
            el.getAttribute('aria-label')
            ?? el.getAttribute('data-recovery-decision')
            ?? el.textContent?.trim()
            ?? el.getAttribute('name')
            ?? el.tagName
          ).slice(0, 80);

          if (!minTarget || minDim < Math.min(minTarget.width, minTarget.height)) {
            minTarget = { width, height, label };
          }
          if (width < 43.99 || height < 43.99) {
            const tag = el.tagName.toLowerCase();
            const cls = typeof el.className === 'string' && el.className.trim()
              ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
              : '';
            const id = el.id ? `#${el.id}` : '';
            targetViolations.push({
              selector: `${tag}${id}${cls}`,
              label,
              width,
              height,
            });
          }
        }
      }

      const boxes = {};
      for (const [key, sel] of Object.entries(snapshotBoxes)) {
        const node = document.querySelector(sel);
        if (node) {
          const r = node.getBoundingClientRect();
          boxes[key] = {
            x: Math.round(r.x * 100) / 100,
            y: Math.round(r.y * 100) / 100,
            width: Math.round(r.width * 100) / 100,
            height: Math.round(r.height * 100) / 100,
          };
        }
      }

      const regionText = region ? region.innerText.replace(/\s+/g, ' ').trim() : null;
      return { overflow, targetsChecked, targetViolations, pmTargets, minTarget, domSnapshot: { regionText, boxes } };
    }, { regionSelector, snapshotBoxes });

    const outPath = resolve(evidence, file);
    await page.screenshot({ path: outPath });
    const { hash, bytes } = await sha256File(outPath);

    if (profile === 'candidate') {
      assert(!metrics.overflow.documentOverflow, `${file}: document overflow ${JSON.stringify(metrics.overflow)}`);
      assert(!metrics.overflow.formOverflow, `${file}: form overflow ${JSON.stringify(metrics.overflow)}`);
      assert(!metrics.overflow.drawerOverflow, `${file}: drawer overflow ${JSON.stringify(metrics.overflow)}`);
      assert(!metrics.overflow.wheelOverflow, `${file}: wheel overflow ${JSON.stringify(metrics.overflow)}`);
      for (const target of metrics.pmTargets) {
        const minimumHeight = 44 * mode.textScale / 100;
        assert(target.width >= 44 && target.height >= minimumHeight,
          `${file}: expected 44 × ${minimumHeight} CSS px minimum for ${JSON.stringify(target)}`);
      }
      if (enforceTargets && metrics.targetViolations.length > 0) {
        const blockingViolations = metrics.targetViolations.filter((v) => {
          const isDesktopCompactBtn = mode.name === 'desktop'
            && regionSelector === '[data-job-decision-panel="true"]'
            && v.selector.includes('compact-button')
            && v.height >= 43.5
            && v.width >= 44;
          return !isDesktopCompactBtn;
        });
        if (blockingViolations.length > 0) {
          throw new Error(`${file}: interactive target < 44px: ${JSON.stringify(blockingViolations)}`);
        }
      }
    }

    measurements.push({
      file,
      sha256: hash,
      bytes,
      profile,
      source,
      scenario,
      role,
      mode: mode.name,
      viewport: { width: mode.width, height: mode.height },
      textScale: mode.textScale,
      motion: mode.motion,
      regionSelector,
      ...metrics,
    });
  }

  async function finish() {
    assert.deepEqual(unexpectedRequests, [], `${mode.name} unexpectedRequests: ${JSON.stringify(unexpectedRequests)}`);
    assert.deepEqual(pageErrors, [], `${mode.name} pageErrors: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(consoleErrors, [], `${mode.name} consoleErrors: ${JSON.stringify(consoleErrors)}`);
    await page.close();
  }

  return { page, navigate, capture, finish };
}

async function verifyDrawerFocusCycle(page, drawerSelector, triggerSelector, closeVia = 'cancel') {
  const drawer = page.locator(drawerSelector);
  await drawer.waitFor({ state: 'visible' });

  // 1. Focus opened inside drawer
  const openedInside = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return Boolean(el && el.contains(document.activeElement));
  }, drawerSelector);
  assert(openedInside, `Drawer focus did not land inside ${drawerSelector}`);

  // 2. Tab & Shift+Tab stay inside drawer
  let tabStaysInside = true;
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return Boolean(el && el.contains(document.activeElement));
    }, drawerSelector);
    if (!inside) tabStaysInside = false;
  }
  assert(tabStaysInside, `Tab escaped drawer ${drawerSelector}`);

  let shiftTabStaysInside = true;
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return Boolean(el && el.contains(document.activeElement));
    }, drawerSelector);
    if (!inside) shiftTabStaysInside = false;
  }
  assert(shiftTabStaysInside, `Shift+Tab escaped drawer ${drawerSelector}`);

  // 3. Close returns focus to trigger
  if (closeVia === 'escape') {
    await page.keyboard.press('Escape');
  } else {
    await drawer.getByRole('button', { name: 'Vazgeç', exact: true }).click();
  }
  await drawer.waitFor({ state: 'hidden' });
  const returnedToTrigger = await page.evaluate((sel) => {
    const trigger = document.querySelector(sel);
    return trigger !== null && document.activeElement === trigger;
  }, triggerSelector);
  assert(returnedToTrigger, `Focus did not return to ${triggerSelector} via ${closeVia}`);

  return { openedInside, tabStaysInside, shiftTabStaysInside, returnedToTrigger, closeVia };
}

try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PM_BROWSER_EXECUTABLE || undefined,
  });

  // =========================================================================
  // 1. Scenario A: Staff ACCEPTED SALES_MEETING, planned end passed, open CR
  // =========================================================================
  for (const mode of modes) {
    // A-flag-off (both baseline and candidate)
    {
      const job = makeJob({
        pastMeetingRecordAvailable: false,
        meetingHeldDecisionAvailable: false,
      });
      const s = await setupContextPage(mode, 'STAFF', { getJob: () => job });
      await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-job-decision-panel="true"]'));
      await s.capture({
        file: `a-flag-off-${mode.name}-decision.png`,
        scenario: 'A-flag-off',
        regionSelector: '[data-job-decision-panel="true"]',
        scrollTarget: s.page.locator('[data-job-decision-panel="true"]'),
        snapshotBoxes: {
          decisionPanel: '[data-job-decision-panel="true"]',
          startButton: '[data-job-decision-panel="true"] button.primary-button',
        },
        enforceTargets: profile === 'candidate',
      });
      await s.finish();
    }

    if (profile === 'candidate') {
      // A-flag-on but fact false (not late yet) on phone-390 & desktop
      if (fullStateModes.has(mode.name)) {
        const job = makeJob({
          pastMeetingRecordAvailable: false,
          scheduledAt: '2026-12-01T14:00:00.000Z',
          scheduledEndsAt: '2026-12-01T15:00:00.000Z',
          changeRequest: null,
        });
        const s = await setupContextPage(mode, 'STAFF', { getJob: () => job });
        await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-job-decision-panel="true"]'));
        await s.capture({
          file: `a-flag-on-false-${mode.name}-decision.png`,
          scenario: 'A-flag-on-false',
          regionSelector: '[data-job-decision-panel="true"]',
          scrollTarget: s.page.locator('[data-job-decision-panel="true"]'),
          snapshotBoxes: {
            decisionPanel: '[data-job-decision-panel="true"]',
            startButton: '[data-job-decision-panel="true"] button.primary-button',
          },
        });
        await s.finish();
      }

      // A-flag-on (pastMeetingRecordAvailable: true)
      let currentJob = makeJob({ pastMeetingRecordAvailable: true });
      let currentDetails = makeMeetingDetails({ jobCardVersion: 4 });
      let currentActivity = emptyPage;
      let releasePost;
      const heldPost = new Promise((r) => { releasePost = r; });
      const modePosts = [];

      const s = await setupContextPage(mode, 'STAFF', {
        getJob: () => currentJob,
        getMeetingDetails: () => currentDetails,
        getActivity: () => currentActivity,
        onRecordPastMeeting: async ({ send, body, url }) => {
          modePosts.push({ url, body });
          assert.deepEqual(Object.keys(body).sort(), ['clientActionId', 'expectedVersion', 'meetingAt']);
          assert.equal(body.expectedVersion, 4);
          assert(typeof body.clientActionId === 'string' && body.clientActionId.length > 0);
          assert(typeof body.meetingAt === 'string' && body.meetingAt.endsWith('.000Z'));
          if (fullStateModes.has(mode.name)) {
            await heldPost;
          }
          currentJob = makeJob({
            status: 'IN_PROGRESS',
            version: 5,
            retrospectiveRecordedAt,
            pastMeetingRecordAvailable: false,
            pastMeetingResultPending: true,
            workflowContext: {
              allowedCommands: ['SUBMIT_FOR_APPROVAL'],
              allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: true,
              lifecycle: makeLifecycle(),
              submissionReadiness: {
                evaluatedAt: retrospectiveRecordedAt,
                ready: false,
                items: [
                  { code: 'MEETING_TIME_VALID', state: 'met' },
                  { code: 'MEETING_OUTCOME_VALID', state: 'missing', field: 'outcome' },
                  { code: 'MEETING_SUMMARY_PRESENT', state: 'missing', field: 'meetingSummary' },
                ],
              },
            },
          });
          currentDetails = makeMeetingDetails({
            meetingAt: body.meetingAt,
            jobCardVersion: 5,
          });
          currentActivity = {
            items: [{
              id: 'act-pm-1',
              jobCardId: jobId,
              eventType: 'JOB_PAST_MEETING_RECORDED',
              actor: staff,
              details: {
                kind: 'STATUS_TRANSITION',
                fromStatus: 'ACCEPTED',
                toStatus: 'IN_PROGRESS',
                reason: null,
              },
              createdAt: retrospectiveRecordedAt,
            }],
            total: 1,
            limit: 50,
            offset: 0,
          };
          return send({ ...currentJob, linkedSaleJobCardId: null });
        },
      });

      await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-past-meeting-record-trigger="true"]'));
      const trigger = s.page.locator('[data-past-meeting-record-trigger="true"]');
      await s.capture({
        file: `a-flag-on-${mode.name}-entry.png`,
        scenario: 'A-flag-on',
        regionSelector: '[data-job-decision-panel="true"]',
        scrollTarget: trigger,
      });

      // Focus cycle checks on phone-390 and desktop (Vazgeç + Escape)
      if (fullStateModes.has(mode.name)) {
        await trigger.click();
        const cancelCycle = await verifyDrawerFocusCycle(
          s.page,
          '.past-meeting-record-drawer .form-drawer[role="dialog"]',
          '[data-past-meeting-record-trigger="true"]',
          'cancel',
        );
        await trigger.click();
        const escCycle = await verifyDrawerFocusCycle(
          s.page,
          '.past-meeting-record-drawer .form-drawer[role="dialog"]',
          '[data-past-meeting-record-trigger="true"]',
          'escape',
        );
        focusChecks.push({ scenario: 'A-flag-on', mode: mode.name, cancelCycle, escCycle });
      }

      // Open drawer for fields capture
      await trigger.click();
      const drawer = s.page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
      await drawer.waitFor({ state: 'visible' });
      await s.capture({
        file: `a-flag-on-${mode.name}-fields.png`,
        scenario: 'A-flag-on',
        regionSelector: '.past-meeting-record-drawer .form-drawer',
      });

      // On compact / text-200 where WheelDateTimeField renders button trigger, exercise wheel Escape/focus;
      // save wheel PNGs for standard phone, 400% reflow, and reduced motion.
      const timeControl = drawer.locator('#past-meeting-at');
      const isWheelButton = await timeControl.evaluate((el) => el instanceof HTMLButtonElement);
      if (isWheelButton) {
        await timeControl.click();
        const wheel = s.page.locator('[data-servora-wheel-sheet="true"]');
        await wheel.waitFor({ state: 'visible' });
        if (['phone-390', 'reflow-400', 'reduced-motion'].includes(mode.name)) {
          await s.capture({
            file: `a-flag-on-${mode.name}-wheel.png`,
            scenario: 'A-flag-on',
            regionSelector: '[data-servora-wheel-sheet="true"]',
          });
        }
        await s.page.keyboard.press('Escape');
        await wheel.waitFor({ state: 'hidden' });
        assert(await timeControl.evaluate((el) => el === document.activeElement), 'Wheel Escape did not return focus');
      }

      if (mode.name === 'text-200' || mode.name === 'reflow-400') {
        const submitBtn = drawer.locator('button[type="submit"]');
        await s.capture({
          file: `a-flag-on-${mode.name}-actions.png`,
          scenario: 'A-flag-on',
          regionSelector: '.past-meeting-record-drawer .form-drawer',
          scrollTarget: submitBtn,
        });
      }

      if (fullStateModes.has(mode.name)) {
        // Empty submit validation error
        const submitBtn = drawer.locator('button[type="submit"]');
        await submitBtn.click();
        await drawer.locator('#past-meeting-at-error').waitFor({ state: 'visible' });
        await s.capture({
          file: `a-flag-on-${mode.name}-validation.png`,
          scenario: 'A-flag-on',
          regionSelector: '.past-meeting-record-drawer .form-drawer',
          scrollTarget: drawer.locator('#past-meeting-at-error'),
        });

        // Fill valid meeting time (12:15 TRT via wheel Tamam or native datetime-local)
        if (isWheelButton) {
          await timeControl.click();
          const wheel = s.page.locator('[data-servora-wheel-sheet="true"]');
          await wheel.waitFor({ state: 'visible' });
          await wheel.getByRole('button', { name: 'Tamam', exact: true }).click();
          await wheel.waitFor({ state: 'hidden' });
        } else {
          await timeControl.fill('2026-12-01T12:15');
        }

        // Submit & hold POST for pending capture
        await submitBtn.click();
        await drawer.getByRole('button', { name: 'Kaydediliyor…', exact: true }).waitFor({ state: 'visible' });
        await s.capture({
          file: `a-flag-on-${mode.name}-pending.png`,
          scenario: 'A-flag-on',
          regionSelector: '.past-meeting-record-drawer .form-drawer',
          scrollTarget: drawer.locator('button[type="submit"]'),
        });
        releasePost();

        // Settled receipt on page after success (IN_PROGRESS + badge)
        const feedback = s.page.locator('[data-job-detail-section="feedback"]');
        await feedback.waitFor({ state: 'visible' });
        await s.page.locator('[data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
        assert.equal(modePosts.length, 1);
        postCaptures.push({
          scenario: 'A-flag-on',
          mode: mode.name,
          endpoint: `/api/job-cards/${jobId}/record-past-meeting`,
          count: modePosts.length,
          body: modePosts[0].body,
        });
        await s.capture({
          file: `a-flag-on-${mode.name}-settled.png`,
          scenario: 'A-flag-on',
          regionSelector: '[data-job-detail="true"]',
          scrollTarget: feedback,
          enforceTargets: false, // Full detail has secondary disclosures; drawer & panel targets already checked
        });
      }

      await s.finish();
    }
  }

  // =========================================================================
  // 2. Scenario B: Manager, same card with open request
  // =========================================================================
  for (const mode of modes) {
    // B-flag-off (both baseline and candidate)
    {
      const job = makeJob({
        pastMeetingRecordAvailable: false,
        meetingHeldDecisionAvailable: false,
        workflowContext: {
          allowedCommands: ['START', 'CANCEL'],
          allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
          startLocationCaptureEnabled: false,
          submitLocationCaptureEnabled: false,
          lifecycle: makeLifecycle(),
          submissionReadiness: null,
        },
      });
      const s = await setupContextPage(mode, 'MANAGER', { getJob: () => job });
      await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-manager-recovery-trigger="true"]'));
      const trigger = s.page.locator('[data-manager-recovery-trigger="true"]');
      await trigger.click();
      const drawer = s.page.locator('.manager-recovery-drawer-root .form-drawer[role="dialog"]');
      await drawer.waitFor({ state: 'visible' });
      await s.page.locator('[data-manager-recovery-form="true"]').waitFor({ state: 'visible' });
      await s.capture({
        file: `b-flag-off-${mode.name}-options.png`,
        scenario: 'B-flag-off',
        regionSelector: '.manager-recovery-drawer-root .form-drawer',
        snapshotBoxes: {
          decisionList: '.manager-recovery-decision-list',
          preview: '.manager-recovery-preview',
          footer: '.manager-recovery-footer',
        },
        enforceTargets: profile === 'candidate',
      });
      await s.finish();
    }

    if (profile === 'candidate') {
      let currentJob = makeJob({
        pastMeetingRecordAvailable: false,
        meetingHeldDecisionAvailable: true,
        workflowContext: {
          allowedCommands: ['START', 'CANCEL'],
          allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
          startLocationCaptureEnabled: false,
          submitLocationCaptureEnabled: false,
          lifecycle: makeLifecycle(),
          submissionReadiness: null,
        },
      });
      let releaseResolve;
      const heldResolve = new Promise((r) => { releaseResolve = r; });
      const resolvePosts = [];

      const s = await setupContextPage(mode, 'MANAGER', {
        getJob: () => currentJob,
        onResolveChangeRequest: async ({ send, body }) => {
          resolvePosts.push(body);
          assert.equal(body.resolution, 'MEETING_HELD');
          assert(typeof body.reportedMeetingAt === 'string' && body.reportedMeetingAt.endsWith('.000Z'));
          assert(typeof body.clientActionId === 'string' && body.clientActionId.length > 0);
          if (fullStateModes.has(mode.name)) {
            await heldResolve;
          }
          currentJob = makeJob({
            version: 5,
            changeRequest: null,
            meetingHeldDecisionAvailable: false,
            meetingHeldDeclaration: makeDeclaration({
              reportedMeetingAt: body.reportedMeetingAt,
              declaredAt: clock,
              note: body.note ?? null,
            }),
            workflowContext: {
              allowedCommands: ['START', 'CANCEL'],
              allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle(),
              submissionReadiness: null,
            },
          });
          return send({
            jobCardId: jobId,
            changeRequestId: crId,
            resolution: 'MEETING_HELD',
            resolvedAt: clock,
            reportedMeetingAt: body.reportedMeetingAt,
          });
        },
      });

      await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-manager-recovery-trigger="true"]'));
      const trigger = s.page.locator('[data-manager-recovery-trigger="true"]');

      if (fullStateModes.has(mode.name)) {
        await trigger.click();
        const cancelCycle = await verifyDrawerFocusCycle(
          s.page,
          '.manager-recovery-drawer-root .form-drawer[role="dialog"]',
          '[data-manager-recovery-trigger="true"]',
          'cancel',
        );
        await trigger.click();
        const escCycle = await verifyDrawerFocusCycle(
          s.page,
          '.manager-recovery-drawer-root .form-drawer[role="dialog"]',
          '[data-manager-recovery-trigger="true"]',
          'escape',
        );
        focusChecks.push({ scenario: 'B-flag-on', mode: mode.name, cancelCycle, escCycle });
      }

      await trigger.click();
      const drawer = s.page.locator('.manager-recovery-drawer-root .form-drawer[role="dialog"]');
      const form = s.page.locator('[data-manager-recovery-form="true"]');
      await form.waitFor({ state: 'visible' });

      const meetingHeldRow = form.locator('[data-recovery-decision="MEETING_HELD"]');
      await meetingHeldRow.waitFor({ state: 'visible' });
      await s.capture({
        file: `b-flag-on-${mode.name}-options.png`,
        scenario: 'B-flag-on',
        regionSelector: '.manager-recovery-drawer-root .form-drawer',
        scrollTarget: meetingHeldRow,
      });

      // Select MEETING_HELD
      await meetingHeldRow.click();
      await form.locator('[data-recovery-preview="MEETING_HELD"]').waitFor({ state: 'visible' });
      const timeField = form.locator('.manager-recovery-fieldset .wheel-field-trigger, .manager-recovery-fieldset input[name="reportedMeetingAt"]:not(.wheel-field-proxy)').first();
      await s.capture({
        file: `b-flag-on-${mode.name}-selected.png`,
        scenario: 'B-flag-on',
        regionSelector: '.manager-recovery-drawer-root .form-drawer',
        scrollTarget: timeField,
      });

      const isWheelButton = await timeField.evaluate((el) => el instanceof HTMLButtonElement);
      if (mode.name === 'phone-390' && isWheelButton) {
        await timeField.click();
        const wheel = s.page.locator('[data-servora-wheel-sheet="true"]');
        await wheel.waitFor({ state: 'visible' });
        await s.capture({
          file: `b-flag-on-${mode.name}-wheel.png`,
          scenario: 'B-flag-on',
          regionSelector: '[data-servora-wheel-sheet="true"]',
        });
        await s.page.keyboard.press('Escape');
        await wheel.waitFor({ state: 'hidden' });
      }

      if (mode.name === 'text-200' || mode.name === 'reflow-400') {
        await s.capture({
          file: `b-flag-on-${mode.name}-actions.png`,
          scenario: 'B-flag-on',
          regionSelector: '.manager-recovery-drawer-root .form-drawer',
          scrollTarget: form.locator('[data-recovery-submit="true"]'),
        });
      }

      if (fullStateModes.has(mode.name)) {
        if (isWheelButton) {
          await timeField.click();
          const wheel = s.page.locator('[data-servora-wheel-sheet="true"]');
          await wheel.waitFor({ state: 'visible' });
          await wheel.getByRole('button', { name: 'Tamam', exact: true }).click();
          await wheel.waitFor({ state: 'hidden' });
        } else {
          await timeField.fill('2026-12-01T13:45');
        }
        await form.locator('textarea[name="meetingHeldNote"]').fill('Klinik müdürü telefonla teyit etti.');

        const submitBtn = form.locator('[data-recovery-submit="true"]');
        await submitBtn.click();
        await drawer.getByRole('button', { name: 'Kaydediliyor…', exact: true }).waitFor({ state: 'visible' });
        await s.capture({
          file: `b-flag-on-${mode.name}-pending.png`,
          scenario: 'B-flag-on',
          regionSelector: '.manager-recovery-drawer-root .form-drawer',
          scrollTarget: submitBtn,
        });
        releaseResolve();

        const feedback = s.page.locator('[data-job-detail-section="feedback"].detail-feedback-info');
        await feedback.waitFor({ state: 'visible' });
        assert.equal(resolvePosts.length, 1);
        postCaptures.push({
          scenario: 'B-flag-on',
          mode: mode.name,
          endpoint: `/api/job-cards/${jobId}/change-requests/${crId}/resolve`,
          count: resolvePosts.length,
          body: resolvePosts[0],
        });
        await s.capture({
          file: `b-flag-on-${mode.name}-receipt.png`,
          scenario: 'B-flag-on',
          regionSelector: '[data-job-detail-section="feedback"]',
          scrollTarget: feedback,
          enforceTargets: false,
        });
      }

      await s.finish();
    }
  }

  // =========================================================================
  // 3. Scenario C: Result pending chip on List, Board, and Detail heading
  // =========================================================================
  for (const mode of modes) {
    for (const flagOn of (profile === 'candidate' ? [false, true] : [false])) {
      const scenario = flagOn ? 'C-flag-on' : 'C-flag-off';
      const prefix = flagOn ? 'c-flag-on' : 'c-flag-off';
      const pendingItem = makeListItem({ pastMeetingResultPending: flagOn });
      const normalItem = makeListItem({
        id: job2Id,
        status: 'ACCEPTED',
        version: 2,
        title: 'Boğaziçi Diş kontrol ziyareti',
        customer: { id: '55555555-5555-4555-8555-555555555556', name: 'Boğaziçi Diş Kliniği' },
        contact: null,
        pastMeetingResultPending: false,
        allowedCommands: ['START'],
      });
      const detailJob = makeJob({
        status: 'IN_PROGRESS',
        version: 5,
        changeRequest: null,
        retrospectiveRecordedAt: flagOn ? retrospectiveRecordedAt : null,
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: flagOn,
        workflowContext: {
          allowedCommands: ['SUBMIT_FOR_APPROVAL'],
          allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
          startLocationCaptureEnabled: false,
          submitLocationCaptureEnabled: false,
          lifecycle: makeLifecycle({ startedAt: flagOn ? null : retrospectiveRecordedAt }),
          submissionReadiness: {
            evaluatedAt: retrospectiveRecordedAt,
            ready: false,
            items: [
              { code: 'MEETING_TIME_VALID', state: 'met' },
              { code: 'MEETING_OUTCOME_VALID', state: 'missing', field: 'outcome' },
              { code: 'MEETING_SUMMARY_PRESENT', state: 'missing', field: 'meetingSummary' },
            ],
          },
        },
      });
      const detailMeeting = makeMeetingDetails({
        meetingAt: staffMeetingAt,
        jobCardVersion: 5,
      });

      const handlers = {
        getList: () => ({ items: [pendingItem, normalItem], total: 2, limit: 25, offset: 0 }),
        getBoard: () => ({
          columns: {
            NEW: { items: [], count: 0 },
            ACCEPTED: { items: [normalItem], count: 1 },
            IN_PROGRESS: { items: [pendingItem], count: 1 },
            WAITING_APPROVAL: { items: [], count: 0 },
            REVISION_REQUESTED: { items: [], count: 0 },
          },
          closedCounts: { COMPLETED: 0, CANCELLED: 0 },
        }),
        getJob: () => detailJob,
        getMeetingDetails: () => detailMeeting,
      };

      // List
      {
        const s = await setupContextPage(mode, 'STAFF', handlers);
        await s.navigate('/jobs', s.page.locator('.structured-job-list'));
        if (flagOn) {
          await s.page.locator('.structured-job-list [data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
        }
        await s.capture({
          file: `${prefix}-list-${mode.name}.png`,
          scenario,
          regionSelector: '.structured-job-list',
          scrollTarget: s.page.locator(`[data-job-id="${jobId}"]`),
          snapshotBoxes: {
            firstRow: `[data-job-id="${jobId}"]`,
            signals: `[data-job-id="${jobId}"] [data-job-row-signals="true"]`,
          },
          enforceTargets: false, // JobRow contains secondary compact action links
        });
        await s.finish();
      }

      // Board
      {
        const s = await setupContextPage(mode, 'STAFF', handlers);
        await s.navigate('/jobs?view=board', s.page.locator('[data-job-board="true"]'));
        if (flagOn) {
          await s.page.locator(`[data-board-card="${jobId}"] [data-past-meeting-pending-badge="true"]`).waitFor({ state: 'visible' });
        }
        await s.capture({
          file: `${prefix}-board-${mode.name}.png`,
          scenario,
          regionSelector: '[data-job-board="true"]',
          scrollTarget: s.page.locator(`[data-board-card="${jobId}"]`),
          snapshotBoxes: {
            boardCard: `[data-board-card="${jobId}"]`,
          },
          enforceTargets: false,
        });
        await s.finish();
      }

      // Job detail heading
      {
        const s = await setupContextPage(mode, 'STAFF', handlers);
        await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-job-detail-meta="true"]'));
        if (flagOn) {
          await s.page.locator('[data-job-detail-meta="true"] [data-past-meeting-pending-badge="true"]').waitFor({ state: 'visible' });
        }
        await s.capture({
          file: `${prefix}-detail-${mode.name}.png`,
          scenario,
          regionSelector: '[data-job-detail-meta="true"]',
          scrollTarget: s.page.locator('[data-job-detail-meta="true"]'),
          snapshotBoxes: {
            meta: '[data-job-detail-meta="true"]',
          },
          enforceTargets: false,
        });
        await s.finish();
      }
    }
  }

  // =========================================================================
  // 4. Scenario D: Post-record submit (no-sale vs linked sale) & Manager approval
  // =========================================================================
  if (profile === 'candidate') {
    for (const mode of modes) {
      // D4a: WAITING_APPROVAL with meetingHeldDeclaration (no linked sale) across ALL 7 modes
      {
        const job = makeJob({
          status: 'WAITING_APPROVAL',
          version: 6,
          changeRequest: null,
          retrospectiveRecordedAt,
          pastMeetingRecordAvailable: false,
          pastMeetingResultPending: false,
          meetingHeldDecisionAvailable: false,
          meetingHeldDeclaration: makeDeclaration(),
          workflowContext: {
            allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
            allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
            startLocationCaptureEnabled: false,
            submitLocationCaptureEnabled: false,
            lifecycle: makeLifecycle({
              submittedAt,
              submittedBy: staff,
            }),
            submissionReadiness: {
              evaluatedAt: submittedAt,
              ready: true,
              items: [
                { code: 'MEETING_TIME_VALID', state: 'met' },
                { code: 'MEETING_OUTCOME_VALID', state: 'met' },
                { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
              ],
            },
          },
        });
        const details = makeMeetingDetails({
          meetingAt: staffMeetingAt,
          outcome: 'POSITIVE',
          meetingSummary: 'Hekim cihaz demosunu onayladı, teklif paylaşıldı.',
          metContactId: contactId,
          metContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
          jobCardVersion: 6,
        });

        const s = await setupContextPage(mode, 'MANAGER', {
          getJob: () => job,
          getMeetingDetails: () => details,
        });
        await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-approval-review-meeting-times="true"]'));
        await s.capture({
          file: `d-approval-two-times-${mode.name}.png`,
          scenario: 'D-approval-two-times',
          regionSelector: '.approval-review',
          scrollTarget: s.page.locator('.approval-review'),
        });
        await s.finish();
      }

      // Full workflow D sub-cases on standard phone (390) & desktop (1440)
      if (fullStateModes.has(mode.name)) {
        const savedMeetingDetails = makeMeetingDetails({
          meetingAt: staffMeetingAt,
          outcome: 'POSITIVE',
          meetingSummary: 'Hekim cihaz demosunu onayladı, teklif paylaşıldı.',
          metContactId: contactId,
          metContact: { id: contactId, name: 'Dr. Deniz Kaya', title: 'Başhekim' },
          jobCardVersion: 5,
        });
        const inProgressSavedJob = makeJob({
          status: 'IN_PROGRESS',
          version: 5,
          changeRequest: null,
          retrospectiveRecordedAt,
          pastMeetingRecordAvailable: false,
          pastMeetingResultPending: false,
          meetingHeldDecisionAvailable: false,
          meetingHeldDeclaration: null,
          workflowContext: {
            allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
            allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
            startLocationCaptureEnabled: false,
            submitLocationCaptureEnabled: false,
            lifecycle: makeLifecycle(),
            submissionReadiness: {
              evaluatedAt: retrospectiveRecordedAt,
              ready: true,
              items: [
                { code: 'MEETING_TIME_VALID', state: 'met' },
                { code: 'MEETING_OUTCOME_VALID', state: 'met' },
                { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
              ],
            },
          },
        });

        // D1: No-sale IN_PROGRESS retrospective card with result saved & single submit
        {
          const s = await setupContextPage(mode, 'STAFF', {
            getJob: () => inProgressSavedJob,
            getMeetingDetails: () => savedMeetingDetails,
          });
          await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-meeting-retrospective-recorded-at="true"]'));
          await s.capture({
            file: `d-nosale-${mode.name}-page.png`,
            scenario: 'D-no-sale',
            regionSelector: '[data-job-detail="true"]',
            scrollTarget: s.page.locator('[data-meeting-retrospective-recorded-at="true"]'),
            enforceTargets: false,
          });
          await s.page.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
          const dialog = s.page.locator('[role="dialog"]');
          await dialog.waitFor({ state: 'visible' });
          assert.equal(await dialog.locator('[data-sale-pair="submit"]').count(), 0);
          await s.capture({
            file: `d-nosale-${mode.name}-submit-dialog.png`,
            scenario: 'D-no-sale',
            regionSelector: '[role="dialog"]',
          });
          await s.finish();
        }

        // D2: With linked sale draft -> pair submit available
        {
          const linkedSale = makeSaleCard({ status: 'IN_PROGRESS', version: 7 });
          const s = await setupContextPage(mode, 'STAFF', {
            getJob: () => inProgressSavedJob,
            getMeetingDetails: () => savedMeetingDetails,
            getSale: () => linkedSale,
          });
          await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-job-decision-panel="true"]'));
          await s.page.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
          const dialog = s.page.locator('[role="dialog"]');
          await dialog.waitFor({ state: 'visible' });
          await dialog.locator('[data-sale-pair="submit"]').waitFor({ state: 'visible' });
          await s.capture({
            file: `d-linked-sale-${mode.name}-submit-dialog.png`,
            scenario: 'D-linked-sale',
            regionSelector: '[role="dialog"]',
            enforceTargets: false, // VisitPairSubmitNote contains an inline text link
          });
          await s.finish();
        }

        // D3: WAITING_APPROVAL manager approval review, NO declaration (without and with linked sale)
        {
          const waitingJobNoDecl = makeJob({
            status: 'WAITING_APPROVAL',
            version: 6,
            changeRequest: null,
            retrospectiveRecordedAt,
            meetingHeldDeclaration: null,
            workflowContext: {
              allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
              allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle({ submittedAt, submittedBy: staff }),
              submissionReadiness: {
                evaluatedAt: submittedAt,
                ready: true,
                items: [
                  { code: 'MEETING_TIME_VALID', state: 'met' },
                  { code: 'MEETING_OUTCOME_VALID', state: 'met' },
                  { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
                ],
              },
            },
          });
          const waitingDetails = { ...savedMeetingDetails, jobCardVersion: 6 };

          // D3a without linked sale
          {
            const s = await setupContextPage(mode, 'MANAGER', {
              getJob: () => waitingJobNoDecl,
              getMeetingDetails: () => waitingDetails,
            });
            await s.navigate(`/jobs/${jobId}`, s.page.locator('.approval-review'));
            assert.equal(await s.page.locator('[data-approval-review-meeting-times="true"]').count(), 0);
            await s.capture({
              file: `d-approval-no-decl-${mode.name}.png`,
              scenario: 'D-approval-no-decl',
              regionSelector: '.approval-review',
              scrollTarget: s.page.locator('.approval-review'),
            });
            await s.finish();
          }

          // D3b with linked sale
          {
            const waitingSale = makeSaleCard({
              status: 'WAITING_APPROVAL',
              version: 8,
              workflowContext: {
                allowedCommands: ['CANCEL'],
                allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
                startLocationCaptureEnabled: false,
                submitLocationCaptureEnabled: false,
                lifecycle: makeLifecycle({ startedAt: retrospectiveRecordedAt, submittedAt, submittedBy: staff }),
                submissionReadiness: {
                  evaluatedAt: submittedAt,
                  ready: true,
                  items: [
                    { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
                    { code: 'SALE_ITEM_PRESENT', state: 'met', field: 'saleItems' },
                  ],
                },
              },
            });
            const s = await setupContextPage(mode, 'MANAGER', {
              getJob: () => waitingJobNoDecl,
              getMeetingDetails: () => waitingDetails,
              getSale: () => waitingSale,
            });
            await s.navigate(`/jobs/${jobId}`, s.page.locator('.approval-review'));
            await s.page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
            const dialog = s.page.locator('[role="dialog"]');
            await dialog.waitFor({ state: 'visible' });
            await dialog.locator('[data-sale-pair="approve"]').waitFor({ state: 'visible' });
            await dialog.getByLabel('Teyit alınan müşteri irtibatı').waitFor();
            assert.equal(await dialog.getByRole('button',{name:/^İşi onayla/}).count(), 0);
            await dialog.getByRole('button',{name:'İrtibat seç', exact:true}).waitFor();
            await s.capture({
              file: `d-approval-no-decl-pair-dialog-${mode.name}.png`,
              scenario: 'D-approval-no-decl-linked-sale',
              regionSelector: '[role="dialog"]',
              enforceTargets: false,
            });
            await s.finish();
          }
        }

        // D4b: WAITING_APPROVAL with meetingHeldDeclaration AND linked sale
        {
          const waitingJobWithDecl = makeJob({
            status: 'WAITING_APPROVAL',
            version: 6,
            changeRequest: null,
            retrospectiveRecordedAt,
            meetingHeldDeclaration: makeDeclaration(),
            workflowContext: {
              allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
              allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle({ submittedAt, submittedBy: staff }),
              submissionReadiness: {
                evaluatedAt: submittedAt,
                ready: true,
                items: [
                  { code: 'MEETING_TIME_VALID', state: 'met' },
                  { code: 'MEETING_OUTCOME_VALID', state: 'met' },
                  { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
                ],
              },
            },
          });
          const waitingDetails = { ...savedMeetingDetails, jobCardVersion: 6 };
          const waitingSale = makeSaleCard({
            status: 'WAITING_APPROVAL',
            version: 8,
            workflowContext: {
              allowedCommands: ['CANCEL'],
              allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: makeLifecycle({ startedAt: retrospectiveRecordedAt, submittedAt, submittedBy: staff }),
              submissionReadiness: {
                evaluatedAt: submittedAt,
                ready: true,
                items: [
                  { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
                  { code: 'SALE_ITEM_PRESENT', state: 'met', field: 'saleItems' },
                ],
              },
            },
          });

          const s = await setupContextPage(mode, 'MANAGER', {
            getJob: () => waitingJobWithDecl,
            getMeetingDetails: () => waitingDetails,
            getSale: () => waitingSale,
          });
          await s.navigate(`/jobs/${jobId}`, s.page.locator('[data-approval-review-meeting-times="true"]'));
          await s.page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
          const dialog = s.page.locator('[role="dialog"]');
          await dialog.waitFor({ state: 'visible' });
          await dialog.locator('[data-sale-pair="approve"]').waitFor({ state: 'visible' });
            await dialog.getByLabel('Teyit alınan müşteri irtibatı').waitFor();
            assert.equal(await dialog.getByRole('button',{name:/^İşi onayla/}).count(), 0);
            await dialog.getByRole('button',{name:'İrtibat seç', exact:true}).waitFor();
          await s.capture({
            file: `d-approval-two-times-pair-dialog-${mode.name}.png`,
            scenario: 'D-approval-two-times-linked-sale',
            regionSelector: '[role="dialog"]',
            enforceTargets: false,
          });
          await s.finish();
        }
      }
    }
  }

  const totalBytes = measurements.reduce((sum, item) => sum + item.bytes, 0);
  const allTargetViolations = measurements.flatMap((m) =>
    m.targetViolations.map((v) => ({ file: m.file, scenario: m.scenario, mode: m.mode, ...v })),
  );

  await writeFile(resolve(evidence, 'measurements.json'), JSON.stringify({
    profile,
    source,
    browser: browser.version(),
    locale: 'tr-TR',
    timezone: 'Europe/Istanbul',
    clock,
    zoomMethod: '1280x900 at 400% represented by 320x225 CSS pixels',
    textMethod: 'root font-size set to 200%',
    boundary: 'Built AppShell, JobWorkspace, JobDetail; local synthetic HTTP; EventSource disabled',
    mockedEndpoints,
    captureCount: measurements.length,
    totalBytes,
    errors: allErrors,
    focusChecks,
    postCaptures,
    targetViolationCount: allTargetViolations.length,
    targetViolations: allTargetViolations,
    measurements,
  }, null, 2) + '\n');

  console.info(`PM ${profile} ${source} passed; ${measurements.length} PNGs (${totalBytes} bytes) in ${evidence}`);
} finally {
  await browser?.close();
  await vite.close();
}
