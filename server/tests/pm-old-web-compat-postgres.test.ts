import { randomUUID } from 'node:crypto';

import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { toErrorResponse } from '../src/errors/index.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import { PostgresReportReadSnapshot } from '../src/modules/reports/read-snapshot.js';
import { PostgresReportsRepository } from '../src/modules/reports/repository.js';
import { reportsRoutes } from '../src/modules/reports/routes.js';
import { ReportsService } from '../src/modules/reports/service.js';
import {
  MINUTE_MS,
  buildPmService,
  callJobRoute,
  databaseUrl,
  readDbBaseline,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM PR-1 — Old web strict-parser compatibility tests (PostgreSQL 17).
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md
 * ("Old web compatibility rule" and §8).
 *
 * Every expected key list below is copied directly from the current web client's
 * strict (`exactObject` / allowlist) parsers and cites its exact web file:line.
 */

// web/src/reports/reports-api.ts:72-78 (LIST_ITEM_KEYS) & :752 (parseApprovalItem)
const WEB_APPROVAL_ITEM_KEYS = [
  'id',
  'type',
  'status',
  'version',
  'title',
  'priority',
  'dueDate',
  'scheduledAt',
  'scheduledEndsAt',
  'engagementKind',
  'createdAt',
  'updatedAt',
  'staffCompletedAt',
  'customer',
  'contact',
  'assignee',
  'deliveryItemCount',
  'waitingMinutes',
] as const;

// web/src/reports/reports-api.ts:760 (parseApprovalReport)
const WEB_APPROVAL_REPORT_KEYS = ['summary', 'items', 'total', 'limit', 'offset'] as const;

// web/src/reports/reports-api.ts:761-764 (parseApprovalReport summary)
const WEB_APPROVAL_SUMMARY_KEYS = [
  'pendingCount',
  'oldestWaitingMinutes',
  'averageWaitingMinutes',
  'under2Hours',
  'between2And8Hours',
  'between8And24Hours',
  'over24Hours',
] as const;

// web/src/jobs/jobs-api.ts:2285-2291 (resolveChangeRequest)
const WEB_RESOLVE_RECEIPT_KEYS = [
  'jobCardId',
  'changeRequestId',
  'resolution',
  'resolvedAt',
] as const;

// web/src/jobs/jobs-api.ts:991-994 (parseWorkflowContext)
const WEB_WORKFLOW_CONTEXT_KEYS = [
  'allowedCommands',
  'allowedActions',
  'startLocationCaptureEnabled',
  'submitLocationCaptureEnabled',
  'lifecycle',
  'submissionReadiness',
] as const;

// web/src/jobs/jobs-api.ts:933-939 (parseLifecycleFacts)
const WEB_LIFECYCLE_KEYS = [
  'createdAt',
  'acceptedAt',
  'acceptedBy',
  'startedAt',
  'submittedAt',
  'submittedBy',
  'submissionNote',
  'approvedAt',
  'approvedBy',
  'approvalNote',
  'revisionRequestedAt',
  'revisionRequestedBy',
  'revisionReason',
  'cancelledAt',
  'cancelledBy',
  'cancelReason',
  'cancelledFromStatus',
  'followUpCycleEndReason',
  'invalidatedAt',
  'invalidatedBy',
  'invalidationReasonCode',
  'invalidatedFromStatus',
] as const;

// web/src/jobs/jobs-api.ts:980 (parseReadiness)
const WEB_SUBMISSION_READINESS_KEYS = ['evaluatedAt', 'ready', 'items'] as const;

// web/src/jobs/jobs-api.ts:970-971 (parseRequirement)
const WEB_SUBMISSION_REQUIREMENT_ALLOWED_KEYS = ['code', 'state', 'field'] as const;

// web/src/jobs/jobs-api.ts:1026 (parseEarlyStartAuthorization)
const WEB_EARLY_START_AUTHORIZATION_KEYS = ['grantedAt', 'grantedBy'] as const;

// web/src/jobs/jobs-api.ts:1027 (earlyStartAuthorization.grantedBy) & :898 (exactRelated)
const WEB_RELATED_IDENTITY_KEYS = ['id', 'name'] as const;

// web/src/jobs/jobs-api.ts:1061-1063 (parseChangeRequest)
const WEB_CHANGE_REQUEST_KEYS = [
  'id',
  'reasonCode',
  'reasonText',
  'requestedAt',
  'requestedBy',
] as const;

// web/src/jobs/jobs-api.ts:1079-1083 (parseAssignmentOffer)
const WEB_ASSIGNMENT_OFFER_KEYS = [
  'id',
  'state',
  'openedAt',
  'acceptanceDueAt',
  'urgentReason',
  'assignee',
  'closedAt',
  'closeReason',
  'closeText',
  'suggestedSolution',
  'proposedScheduledAt',
  'proposedScheduledEndsAt',
  'proposalAcceptedAt',
] as const;

// web/src/jobs/jobs-api.ts:1549-1552 (parseFollowUpContext)
const WEB_FOLLOW_UP_CONTEXT_KEYS = [
  'sourceJobCardId',
  'followUpInstructions',
  'sourceAccess',
  'sourceJobPath',
  'sourceSummary',
] as const;

// web/src/jobs/jobs-api.ts:1533-1536 (parseFollowUpSourceSummary)
const WEB_FOLLOW_UP_SOURCE_SUMMARY_KEYS = [
  'sourceType',
  'sourcePlannedAt',
  'sourceOccurredAt',
  'sourceCompletedAt',
  'customer',
  'contact',
  'outcome',
] as const;

// web/src/jobs/jobs-api.ts:2024-2027 (parseMeetingDetails)
const WEB_MEETING_DETAILS_KEYS = [
  'jobCardId',
  'meetingAt',
  'outcome',
  'unsuccessfulReason',
  'meetingSummary',
  'nextFollowUpAt',
  'metContactId',
  'metContact',
  'jobCardVersion',
] as const;

// web/src/jobs/jobs-api.ts:2016 (parseMeetingContact)
const WEB_MEETING_CONTACT_KEYS = ['id', 'name', 'title'] as const;

// web/src/jobs/jobs-api.ts:1790 (parseFollowUpListItem followUp)
const WEB_FOLLOW_UP_LINK_KEYS = ['sourceJobCardId'] as const;

// web/src/jobs/jobs-api.ts:2320-2323 (parseOpenChangeRequestItem)
const WEB_OPEN_CHANGE_REQUEST_ITEM_KEYS = [
  'changeRequestId',
  'jobCardId',
  'jobTitle',
  'jobType',
  'jobStatus',
  'reasonCode',
  'reasonText',
  'requestedAt',
  'requestedBy',
  'customer',
  'jobPath',
] as const;

// web/src/jobs/jobs-api.ts:1882-1885 (parseDetails STATUS_TRANSITION)
const WEB_ACTIVITY_STATUS_TRANSITION_ALLOWED_KEYS = [
  'kind',
  'fromStatus',
  'toStatus',
  'reason',
  'startLocation',
  'submitLocation',
  'submitComparison',
] as const;

// web/src/jobs/jobs-api.ts:1972 (parseDetails MEETING_DETAILS)
const WEB_ACTIVITY_MEETING_DETAILS_KEYS = ['kind', 'changedFields'] as const;

// web/src/jobs/jobs-api.ts:1980-1982 (parseDetails CHANGE_REQUEST_RESOLVED)
const WEB_ACTIVITY_CHANGE_REQUEST_RESOLVED_KEYS = ['kind', 'resolution'] as const;

// web/src/jobs/jobs-api.ts:1985 (RAW_ACTIVITY_KEYS forbidden on activity item)
const WEB_FORBIDDEN_RAW_ACTIVITY_KEYS = [
  'oldValue',
  'newValue',
  'metadata',
  'clientActionId',
  'actorId',
] as const;

// web/src/jobs/intervention-history-api.ts:8-13 (HISTORY_OUTCOMES)
const WEB_INTERVENTION_HISTORY_OUTCOMES = [
  'OFFER_DECLINED',
  'OFFER_RELEASED',
  'OFFER_EXPIRED',
  'OFFER_PLANNED_WINDOW_PASSED',
  'OFFER_WITHDRAWN_AFTER_DEADLINE',
  'OFFER_URGENT_WITHDRAWN',
  'REQUEST_CLOSED_BY_CANCELLATION',
  'REQUEST_CORRECTION_RECORDED',
  'REQUEST_RESCHEDULE_RECORDED',
  'REQUEST_LINK_RECORDED',
  'REQUEST_REJECTED',
  'REQUEST_SUPERSEDED',
  'REQUEST_ACKNOWLEDGED',
] as const;

// web/src/reports/intervention-report-api.ts:20 (DECISION_ACTIONS)
const WEB_INTERVENTION_DECISION_ACTIONS = [
  'REASSIGN',
  'RESCHEDULE',
  'REOFFER',
  'PROPOSAL_ACCEPTED',
  'CORRECTED',
  'RESCHEDULED',
  'LINKED_JOB_CREATED',
  'REJECTED',
  'ACKNOWLEDGED_ONLY',
] as const;

function expectExactKeys(value: unknown, expectedKeys: readonly string[]) {
  expect(value).toBeTypeOf('object');
  expect(value).not.toBeNull();
  expect(Array.isArray(value)).toBe(false);
  expect(Object.keys(value as Record<string, unknown>).sort()).toEqual([...expectedKeys].sort());
}

function expectSubsetKeys(value: unknown, allowedKeys: readonly string[]) {
  expect(value).toBeTypeOf('object');
  expect(value).not.toBeNull();
  expect(Array.isArray(value)).toBe(false);
  const actualKeys = Object.keys(value as Record<string, unknown>);
  expect(actualKeys.filter((key) => !allowedKeys.includes(key))).toEqual([]);
}

function assertStrictJobDetailNestedObjects(detail: Record<string, unknown>) {
  expect(detail).toMatchObject({
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
  });

  const workflowContext = detail.workflowContext as Record<string, unknown>;
  expectExactKeys(workflowContext, WEB_WORKFLOW_CONTEXT_KEYS);
  expect(workflowContext.allowedCommands as string[]).not.toContain('RECORD_PAST_MEETING');
  expectExactKeys(workflowContext.lifecycle, WEB_LIFECYCLE_KEYS);

  if (workflowContext.submissionReadiness !== null) {
    const readiness = workflowContext.submissionReadiness as Record<string, unknown>;
    expectExactKeys(readiness, WEB_SUBMISSION_READINESS_KEYS);
    for (const item of readiness.items as Array<Record<string, unknown>>) {
      expectSubsetKeys(item, WEB_SUBMISSION_REQUIREMENT_ALLOWED_KEYS);
    }
  }

  if (detail.earlyStartAuthorization !== null) {
    const auth = detail.earlyStartAuthorization as Record<string, unknown>;
    expectExactKeys(auth, WEB_EARLY_START_AUTHORIZATION_KEYS);
    expectExactKeys(auth.grantedBy, WEB_RELATED_IDENTITY_KEYS);
  }

  if (detail.changeRequest !== null) {
    const cr = detail.changeRequest as Record<string, unknown>;
    expectExactKeys(cr, WEB_CHANGE_REQUEST_KEYS);
    expectExactKeys(cr.requestedBy, WEB_RELATED_IDENTITY_KEYS);
  }

  if (detail.assignmentOffer !== null) {
    const offer = detail.assignmentOffer as Record<string, unknown>;
    expectExactKeys(offer, WEB_ASSIGNMENT_OFFER_KEYS);
    expectExactKeys(offer.assignee, WEB_RELATED_IDENTITY_KEYS);
  }

  if (detail.followUpContext !== null) {
    const followUp = detail.followUpContext as Record<string, unknown>;
    expectExactKeys(followUp, WEB_FOLLOW_UP_CONTEXT_KEYS);
    expectExactKeys(followUp.sourceSummary, WEB_FOLLOW_UP_SOURCE_SUMMARY_KEYS);
  }
}

async function callReportsRoute(
  pool: Pool,
  actor: JobCardActor,
  clock: { now: Date },
  url: string,
) {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    return reply.code(response.statusCode).send(response.body);
  });
  const reportsRepo = new PostgresReportsRepository(pool);
  const jobCardRepo = new PostgresJobCardRepository(pool);
  const service = new ReportsService(
    reportsRepo,
    new PostgresReportReadSnapshot(pool, jobCardRepo),
    () => clock.now,
  );
  await app.register(reportsRoutes, {
    prefix: '/api/reports',
    service,
    authenticate: async (req) => {
      req.currentUser = {
        ...actor,
        name: `${actor.role} User`,
        email: `${actor.id}@pm-test.local`,
        mustChangePassword: false,
        isActive: true,
        version: 1,
      } as never;
    },
  });
  try {
    return await app.inject({ method: 'GET', url });
  } finally {
    await app.close();
  }
}

describe.skipIf(!databaseUrl)('PM PR-1 — Old web strict-parser compatibility (PostgreSQL 17)', () => {
  it('flag OFF: keeps exact pre-PM key sets across approvals, resolve receipts, detail nested objects, lifecycle receipts, and activity details', async () => {
    await withPmSchema('pm_old_web_off', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: new Date(baseline.getTime() - 180 * MINUTE_MS) };
      const org = await seedPmOrg(pool);
      const { service } = buildPmService(pool, clock, {
        pastMeetingRecoveryEnabled: false,
        assignmentWindowEnabled: true,
      });

      // 1. Complete a source job so we can test a follow-up SALES_MEETING with followUpContext.
      const sourceCreated = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: '/api/job-cards',
          payload: {
            clientActionId: randomUUID(),
            type: 'GENERAL_TASK',
            title: 'Kaynak görev',
            description: null,
            customerId: org.customerId,
            contactId: org.plannedContactId,
            assignedTo: org.staff.id,
            priority: 'normal',
            dueDate: null,
            scheduledAt: null,
          },
        },
        service,
      );
      expect(sourceCreated.statusCode).toBe(201);
      let sourceVersion = sourceCreated.json().version as number;
      const sourceId = sourceCreated.json().id as string;

      // Staff accepts then starts the source job.
      clock.now = new Date(baseline.getTime() - 175 * MINUTE_MS);
      const sourceAccept = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceId}/accept`,
          payload: { clientActionId: randomUUID(), expectedVersion: sourceVersion },
        },
        service,
      );
      expect(sourceAccept.statusCode).toBe(200);
      sourceVersion = sourceAccept.json().version as number;

      clock.now = new Date(baseline.getTime() - 170 * MINUTE_MS);
      const sourceStart = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceId}/start?includeSubmitLocationCapability=true`,
          payload: { clientActionId: randomUUID(), expectedVersion: sourceVersion },
        },
        service,
      );
      expect(sourceStart.statusCode).toBe(200);
      sourceVersion = sourceStart.json().version as number;

      clock.now = new Date(baseline.getTime() - 160 * MINUTE_MS);
      const sourceSubmit = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceId}/submit-for-approval?includeSubmitLocationCapability=true`,
          payload: { clientActionId: randomUUID(), expectedVersion: sourceVersion, note: 'Tamam.' },
        },
        service,
      );
      expect(sourceSubmit.statusCode).toBe(200);
      sourceVersion = sourceSubmit.json().version as number;

      clock.now = new Date(baseline.getTime() - 150 * MINUTE_MS);
      const sourceApprove = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceId}/approve`,
          payload: { clientActionId: randomUUID(), expectedVersion: sourceVersion, note: 'Onay.' },
        },
        service,
      );
      expect(sourceApprove.statusCode).toBe(200);

      // 2. Create a follow-up SALES_MEETING in the future so it gets an assignmentOffer and earlyStartAuthorization.
      clock.now = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() + 120 * MINUTE_MS);
      const followUpRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceId}/follow-ups`,
          payload: {
            clientActionId: randomUUID(),
            type: 'SALES_MEETING',
            title: 'Normal ziyaret',
            followUpInstructions: 'Planlı görüşmeyi yap.',
            assignedTo: org.staff.id,
            priority: 'normal',
            dueDate: null,
            scheduledAt: scheduledAt.toISOString(),
            contactId: org.plannedContactId,
            engagementKind: 'CUSTOMER_VISIT',
          },
        },
        service,
      );
      expect(followUpRes.statusCode).toBe(201);
      const visitId = followUpRes.json().id as string;
      let visitVersion = followUpRes.json().version as number;

      // Accept the assignment offer.
      clock.now = new Date(baseline.getTime() - 115 * MINUTE_MS);
      const acceptRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/accept`,
          payload: { clientActionId: randomUUID(), expectedVersion: visitVersion },
        },
        service,
      );
      expect(acceptRes.statusCode).toBe(200);
      visitVersion = acceptRes.json().version as number;

      // Grant early-start authorization so earlyStartAuthorization is populated in detail.
      clock.now = new Date(baseline.getTime() - 110 * MINUTE_MS);
      const earlyRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/early-start-authorization`,
          payload: { clientActionId: randomUUID(), expectedVersion: visitVersion },
        },
        service,
      );
      expect(earlyRes.statusCode).toBe(200);

      // Staff raises change request #1 -> test detail with open changeRequest + open list + REJECTED resolve receipt.
      clock.now = new Date(baseline.getTime() - 105 * MINUTE_MS);
      const cr1Res = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/change-requests`,
          payload: {
            clientActionId: randomUUID(),
            reasonCode: 'CUSTOMER_POSTPONED',
            reasonText: 'Müşteri saati teyit etmedi.',
          },
        },
        service,
      );
      expect(cr1Res.statusCode).toBe(201);
      const cr1Id = cr1Res.json().changeRequestId as string;

      const detailWithOpenCr = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${visitId}?includeSubmitLocationCapability=true` },
        service,
      );
      expect(detailWithOpenCr.statusCode).toBe(200);
      const detailJson = detailWithOpenCr.json() as Record<string, unknown>;
      expect(detailJson.earlyStartAuthorization).not.toBeNull();
      expect(detailJson.changeRequest).not.toBeNull();
      expect(detailJson.assignmentOffer).not.toBeNull();
      expect(detailJson.followUpContext).not.toBeNull();
      assertStrictJobDetailNestedObjects(detailJson);
      visitVersion = detailJson.version as number;

      const openListRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/change-requests/open' },
        service,
      );
      expect(openListRes.statusCode).toBe(200);
      for (const item of openListRes.json().items as Array<Record<string, unknown>>) {
        expectExactKeys(item, WEB_OPEN_CHANGE_REQUEST_ITEM_KEYS);
        expectExactKeys(item.requestedBy, WEB_RELATED_IDENTITY_KEYS);
      }

      // Resolve #1 with REJECTED -> exact 4-key receipt (no reportedMeetingAt).
      clock.now = new Date(baseline.getTime() - 100 * MINUTE_MS);
      const rejectRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/change-requests/${cr1Id}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'REJECTED',
            note: 'Planlanan saatte ziyaret geçerli.',
          },
        },
        service,
      );
      expect(rejectRes.statusCode).toBe(200);
      expectExactKeys(rejectRes.json(), WEB_RESOLVE_RECEIPT_KEYS);
      expect(rejectRes.json()).not.toHaveProperty('reportedMeetingAt');

      // Staff raises change request #2 -> resolve with ACKNOWLEDGED_ONLY -> exact 4-key receipt.
      clock.now = new Date(baseline.getTime() - 95 * MINUTE_MS);
      const cr2ValidRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/change-requests`,
          payload: {
            clientActionId: randomUUID(),
            reasonCode: 'OTHER',
            reasonText: 'Müşteri kısa gecikme bildirdi.',
          },
        },
        service,
      );
      expect(cr2ValidRes.statusCode).toBe(201);
      const cr2Id = cr2ValidRes.json().changeRequestId as string;

      clock.now = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const ackRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/change-requests/${cr2Id}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'ACKNOWLEDGED_ONLY',
            note: 'Bilgi alındı, görüşme yapılacak.',
          },
        },
        service,
      );
      expect(ackRes.statusCode).toBe(200);
      expectExactKeys(ackRes.json(), WEB_RESOLVE_RECEIPT_KEYS);
      expect(ackRes.json()).not.toHaveProperty('reportedMeetingAt');

      // Start the normal visit -> check lifecycle receipt nested strict objects.
      clock.now = new Date(baseline.getTime() - 80 * MINUTE_MS);
      const startRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/start?includeSubmitLocationCapability=true`,
          payload: { clientActionId: randomUUID(), expectedVersion: visitVersion },
        },
        service,
      );
      expect(startRes.statusCode).toBe(200);
      const startReceipt = startRes.json() as Record<string, unknown>;
      assertStrictJobDetailNestedObjects(startReceipt);
      visitVersion = startReceipt.version as number;

      // Check GET & PATCH meeting-details strict key sets.
      const getMdRes = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${visitId}/meeting-details?includeMetContactCapability=true` },
        service,
      );
      expect(getMdRes.statusCode).toBe(200);
      expectExactKeys(getMdRes.json(), WEB_MEETING_DETAILS_KEYS);

      clock.now = new Date(baseline.getTime() - 75 * MINUTE_MS);
      const patchMdRes = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${visitId}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            meetingAt: new Date(baseline.getTime() - 78 * MINUTE_MS).toISOString(),
            outcome: 'POSITIVE',
            meetingSummary: 'Görüşme olumlu tamamlandı.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(patchMdRes.statusCode).toBe(200);
      expectExactKeys(patchMdRes.json(), WEB_MEETING_DETAILS_KEYS);
      expectExactKeys(patchMdRes.json().metContact, WEB_MEETING_CONTACT_KEYS);
      visitVersion = patchMdRes.json().jobCardVersion as number;

      // Submit for approval -> card enters WAITING_APPROVAL.
      clock.now = new Date(baseline.getTime() - 70 * MINUTE_MS);
      const submitRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visitId}/submit-for-approval?includeSubmitLocationCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            note: 'Onaya sunuldu.',
          },
        },
        service,
      );
      expect(submitRes.statusCode).toBe(200);
      assertStrictJobDetailNestedObjects(submitRes.json() as Record<string, unknown>);

      // Check GET /api/reports/approvals?includeSaleCapability=true -> exact LIST_ITEM_KEYS (no pastMeetingResultPending!).
      clock.now = baseline;
      const approvalsRes = await callReportsRoute(
        pool,
        org.manager,
        clock,
        '/api/reports/approvals?includeSaleCapability=true',
      );
      expect(approvalsRes.statusCode).toBe(200);
      const approvalsBody = approvalsRes.json() as Record<string, unknown>;
      expectExactKeys(approvalsBody, WEB_APPROVAL_REPORT_KEYS);
      expectExactKeys(approvalsBody.summary, WEB_APPROVAL_SUMMARY_KEYS);
      const approvalItems = approvalsBody.items as Array<Record<string, unknown>>;
      expect(approvalItems.length).toBeGreaterThanOrEqual(1);
      for (const item of approvalItems) {
        expectExactKeys(item, WEB_APPROVAL_ITEM_KEYS);
        expect(item).not.toHaveProperty('pastMeetingResultPending');
      }

      // Check GET /api/job-cards/:id/follow-ups nested `followUp` strict key set.
      const followUpsRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${sourceId}/follow-ups` },
        service,
      );
      expect(followUpsRes.statusCode).toBe(200);
      for (const item of followUpsRes.json().items as Array<Record<string, unknown>>) {
        expectExactKeys(item.followUp, WEB_FOLLOW_UP_LINK_KEYS);
      }

      // Check GET /api/job-cards/:id/activity details for the normal card.
      const activityRes = await callJobRoute(
        org.manager,
        {
          method: 'GET',
          url: `/api/job-cards/${visitId}/activity?includeSubmitLocationCapability=true&includeMetContactCapability=true`,
        },
        service,
      );
      expect(activityRes.statusCode).toBe(200);
      const activities = activityRes.json().items as Array<Record<string, unknown>>;
      expect(activities.length).toBeGreaterThan(0);
      for (const entry of activities) {
        for (const forbidden of WEB_FORBIDDEN_RAW_ACTIVITY_KEYS) {
          expect(entry).not.toHaveProperty(forbidden);
        }
        const entryDetails = entry.details as Record<string, unknown>;
        if (entryDetails.kind === 'STATUS_TRANSITION') {
          expectSubsetKeys(entryDetails, WEB_ACTIVITY_STATUS_TRANSITION_ALLOWED_KEYS);
        } else if (entryDetails.kind === 'MEETING_DETAILS') {
          expectExactKeys(entryDetails, WEB_ACTIVITY_MEETING_DETAILS_KEYS);
        } else if (entryDetails.kind === 'CHANGE_REQUEST_RESOLVED') {
          expectExactKeys(entryDetails, WEB_ACTIVITY_CHANGE_REQUEST_RESOLVED_KEYS);
          expect(entryDetails.resolution).not.toBe('MEETING_HELD');
        } else {
          expect(['NONE', 'FIELDS_UPDATED']).toContain(entryDetails.kind);
        }
      }

      // Check intervention history & operations report stay within old web outcome/decision allowlists.
      const historyRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/interventions/history?filter=ALL' },
        service,
        { pool, clock },
      );
      expect(historyRes.statusCode).toBe(200);
      for (const item of historyRes.json().items as Array<Record<string, unknown>>) {
        expect(WEB_INTERVENTION_HISTORY_OUTCOMES as readonly string[]).toContain(item.outcomeCode);
      }

      const opsReportRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/interventions/operations-report?metric=DECISIONS' },
        service,
        { pool, clock },
      );
      expect(opsReportRes.statusCode).toBe(200);
      const opsActions = opsReportRes.json().summary.decisions.actions as Array<{ action: string }>;
      for (const row of opsActions) {
        expect(WEB_INTERVENTION_DECISION_ACTIONS as readonly string[]).toContain(row.action);
      }
      const opsDetailItems = opsReportRes.json().detail.items as Array<{ decisionAction: string | null }>;
      for (const row of opsDetailItems) {
        if (row.decisionAction !== null) {
          expect(WEB_INTERVENTION_DECISION_ACTIONS as readonly string[]).toContain(row.decisionAction);
        }
      }
    });
  });

  it('flag ON: MEETING_HELD resolve receipt includes reportedMeetingAt, list/board/follow-up items include pastMeetingResultPending, and approvals items still do not', async () => {
    await withPmSchema('pm_old_web_on', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: new Date(baseline.getTime() - 240 * MINUTE_MS) };
      const org = await seedPmOrg(pool);
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // Completed source job for follow-up projection coverage.
      let sourceJob = await service.create(org.staff, {
        clientActionId: randomUUID(),
        type: 'GENERAL_TASK',
        title: 'Kaynak görev',
        description: null,
        customerId: org.customerId,
        contactId: org.plannedContactId,
        assignedTo: org.staff.id,
        priority: 'normal',
        dueDate: null,
        scheduledAt: null,
      });
      sourceJob = await service.start(org.staff, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
      });
      sourceJob = await service.submitForApproval(org.staff, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
        note: 'Kaynak tamam.',
      });
      sourceJob = await service.approve(org.manager, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
        note: 'Onay.',
      });

      // Seed an overdue ACCEPTED SALES_MEETING follow-up with an open current-cycle request.
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 25 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 20 * MINUTE_MS).toISOString();
      const staffMeetingAt = new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString();

      const visit = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        contactId: org.plannedContactId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await pool.query(
        `UPDATE job_cards
            SET source_job_card_id = $1,
                follow_up_instructions = 'Görüşme sonucunu tamamla.'
          WHERE id = $2`,
        [sourceJob.id, visit.id],
      );

      const crId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: visit.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      // 1. MEETING_HELD resolve receipt includes reportedMeetingAt.
      clock.now = baseline;
      const resolveRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/change-requests/${crId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
            note: 'Görüşme gerçekleşti.',
          },
        },
        service,
      );
      expect(resolveRes.statusCode).toBe(200);
      expect(resolveRes.json()).toEqual({
        jobCardId: visit.id,
        changeRequestId: crId,
        resolution: 'MEETING_HELD',
        resolvedAt: baseline.toISOString(),
        reportedMeetingAt,
      });

      // 2. Staff records past meeting -> IN_PROGRESS with pastMeetingResultPending: true on list, board, follow-up.
      clock.now = new Date(baseline.getTime() + 5 * MINUTE_MS);
      const recordRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visit.version,
            meetingAt: staffMeetingAt,
          },
        },
        service,
      );
      expect(recordRes.statusCode).toBe(200);
      let version = recordRes.json().version as number;

      const listRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards?status=all' },
        service,
      );
      expect(listRes.statusCode).toBe(200);
      const listItem = (listRes.json().items as Array<Record<string, unknown>>)
        .find((item) => item.id === visit.id);
      expect(listItem).toMatchObject({ pastMeetingResultPending: true });

      const boardRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/board' },
        service,
      );
      expect(boardRes.statusCode).toBe(200);
      const boardItem = (boardRes.json().columns.IN_PROGRESS.items as Array<Record<string, unknown>>)
        .find((item) => item.id === visit.id);
      expect(boardItem).toMatchObject({ pastMeetingResultPending: true });

      const followUpsRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${sourceJob.id}/follow-ups` },
        service,
      );
      expect(followUpsRes.statusCode).toBe(200);
      const followUpItem = (followUpsRes.json().items as Array<Record<string, unknown>>)
        .find((item) => item.id === visit.id);
      expect(followUpItem).toMatchObject({ pastMeetingResultPending: true });
      expectExactKeys(followUpItem!.followUp, WEB_FOLLOW_UP_LINK_KEYS);

      // 3. Edit result and submit -> WAITING_APPROVAL -> approvals report item STILL excludes pastMeetingResultPending.
      clock.now = new Date(baseline.getTime() + 6 * MINUTE_MS);
      const mdRes = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${visit.id}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: version,
            meetingAt: staffMeetingAt,
            outcome: 'POSITIVE',
            meetingSummary: 'Görüşme sonucu kaydedildi.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(mdRes.statusCode).toBe(200);
      version = mdRes.json().jobCardVersion as number;

      clock.now = new Date(baseline.getTime() + 7 * MINUTE_MS);
      const submitRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval?includeSubmitLocationCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: version,
            note: 'Onaya sunuldu.',
          },
        },
        service,
      );
      expect(submitRes.statusCode).toBe(200);

      clock.now = new Date(baseline.getTime() + 8 * MINUTE_MS);
      const approvalsRes = await callReportsRoute(
        pool,
        org.manager,
        clock,
        '/api/reports/approvals?includeSaleCapability=true',
      );
      expect(approvalsRes.statusCode).toBe(200);
      const approvalItems = approvalsRes.json().items as Array<Record<string, unknown>>;
      const approvalItem = approvalItems.find((item) => item.id === visit.id);
      expect(approvalItem).toBeDefined();
      expectExactKeys(approvalItem, WEB_APPROVAL_ITEM_KEYS);
      expect(approvalItem).not.toHaveProperty('pastMeetingResultPending');
    });
  });
});
