/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CHANGE_REQUEST_RESOLUTIONS,
  LIFECYCLE_COMMANDS,
  getJobCard,
  getJobCardBoard,
  listFollowUps,
  listJobCards,
  parsePersistedJobCardListItem,
  recordPastMeeting,
  resolveChangeRequest,
  type JobCardActivity,
  type Paginated,
} from '../src/jobs/jobs-api';
import {
  HISTORY_OUTCOMES,
  getInterventionHistory,
} from '../src/jobs/intervention-history-api';
import {
  changeRequestResolutionLabel,
  changeRequestResolutionLabels,
  jobActivityLabel,
} from '../src/jobs/job-labels';
import { JobTimeline } from '../src/jobs/JobTimeline';
import { parseInterventionReport } from '../src/reports/intervention-report-api';
import {
  DECISION_LABELS,
  HISTORY_OUTCOME_LABELS,
} from '../src/reports/intervention-report-presentation';
import { parseApprovalReport } from '../src/reports/reports-api';
import { interventionReportFixture } from '../scripts/fixtures/intervention-operations-report.mjs';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => vi.unstubAllGlobals());

const related = (id: string, name: string) => ({ id, name });

const baseJob = {
  id: 'job-1',
  organizationId: 'org-1',
  organizationTimezone: 'Europe/Istanbul',
  type: 'SALES_MEETING',
  status: 'ACCEPTED',
  version: 4,
  engagementKind: 'CUSTOMER_VISIT',
  title: 'Klinik ziyareti',
  description: null,
  customerId: 'c1',
  contactId: 'ct1',
  assignedTo: 's1',
  createdBy: 'm1',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-12-01T09:00:00.000Z',
  scheduledEndsAt: '2026-12-01T10:00:00.000Z',
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  assignee: related('s1', 'Ayşe Personel'),
  customer: related('c1', 'ABC Klinik'),
  contact: related('ct1', 'Dr. Deniz'),
  workflowContext,
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
};

const baseListItem = {
  id: 'job-1',
  type: 'SALES_MEETING',
  status: 'IN_PROGRESS',
  version: 5,
  title: 'Klinik ziyareti',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-12-01T09:00:00.000Z',
  scheduledEndsAt: '2026-12-01T10:00:00.000Z',
  engagementKind: 'CUSTOMER_VISIT',
  createdAt: '2026-12-01T07:00:00.000Z',
  updatedAt: '2026-12-01T11:00:00.000Z',
  staffCompletedAt: null,
  customer: related('c1', 'ABC Klinik'),
  contact: related('ct1', 'Dr. Deniz'),
  assignee: related('s1', 'Ayşe Personel'),
  deliveryItemCount: 0,
};

const declaration = {
  changeRequestId: 'cr-1',
  reportedMeetingAt: '2026-12-01T09:15:00.000Z',
  declaredBy: { id: 'm1', name: 'Murat Yönetici' },
  declaredAt: '2026-12-01T10:30:00.000Z',
  note: 'Müşteri görüşmenin yapıldığını doğruladı.',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('PM client contract: detail DTO fields', () => {
  it('parses a flag-off detail payload with false/null PM facts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(baseJob)));

    const parsed = await getJobCard('job-1');
    expect(parsed.retrospectiveRecordedAt).toBeNull();
    expect(parsed.pastMeetingRecordAvailable).toBe(false);
    expect(parsed.pastMeetingResultPending).toBe(false);
    expect(parsed.meetingHeldDecisionAvailable).toBe(false);
    expect(parsed.meetingHeldDeclaration).toBeNull();
  });

  it('parses a flag-on detail payload with declaration, nullable declarer/name and null note', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(
          json({
            ...baseJob,
            status: 'IN_PROGRESS',
            retrospectiveRecordedAt: '2026-12-01T11:00:00.000Z',
            pastMeetingRecordAvailable: false,
            pastMeetingResultPending: true,
            meetingHeldDecisionAvailable: false,
            meetingHeldDeclaration: declaration,
          }),
        )
        .mockResolvedValueOnce(
          json({
            ...baseJob,
            pastMeetingRecordAvailable: true,
            meetingHeldDecisionAvailable: true,
            meetingHeldDeclaration: {
              ...declaration,
              declaredBy: { id: 'm1', name: null },
              note: null,
            },
          }),
        )
        .mockResolvedValueOnce(
          json({
            ...baseJob,
            meetingHeldDeclaration: {
              ...declaration,
              declaredBy: null,
              note: null,
            },
          }),
        ),
    );

    const first = await getJobCard('job-1');
    expect(first.retrospectiveRecordedAt).toBe('2026-12-01T11:00:00.000Z');
    expect(first.pastMeetingResultPending).toBe(true);
    expect(first.meetingHeldDeclaration).toEqual(declaration);

    const second = await getJobCard('job-1');
    expect(second.pastMeetingRecordAvailable).toBe(true);
    expect(second.meetingHeldDecisionAvailable).toBe(true);
    expect(second.meetingHeldDeclaration).toEqual({
      ...declaration,
      declaredBy: { id: 'm1', name: null },
      note: null,
    });

    const third = await getJobCard('job-1');
    expect(third.meetingHeldDeclaration).toEqual({
      ...declaration,
      declaredBy: null,
      note: null,
    });
  });

  it.each([
    ['missing retrospectiveRecordedAt', (() => { const { retrospectiveRecordedAt: _, ...rest } = baseJob; return rest; })()],
    ['missing pastMeetingRecordAvailable', (() => { const { pastMeetingRecordAvailable: _, ...rest } = baseJob; return rest; })()],
    ['missing pastMeetingResultPending', (() => { const { pastMeetingResultPending: _, ...rest } = baseJob; return rest; })()],
    ['missing meetingHeldDecisionAvailable', (() => { const { meetingHeldDecisionAvailable: _, ...rest } = baseJob; return rest; })()],
    ['missing meetingHeldDeclaration', (() => { const { meetingHeldDeclaration: _, ...rest } = baseJob; return rest; })()],
    ['non-canonical retrospectiveRecordedAt', { ...baseJob, retrospectiveRecordedAt: '2026-12-01T11:00:00Z' }],
    ['non-boolean pastMeetingRecordAvailable', { ...baseJob, pastMeetingRecordAvailable: 'true' }],
    ['non-boolean pastMeetingResultPending', { ...baseJob, pastMeetingResultPending: 1 }],
    ['non-boolean meetingHeldDecisionAvailable', { ...baseJob, meetingHeldDecisionAvailable: null }],
    ['wrong-typed meetingHeldDeclaration', { ...baseJob, meetingHeldDeclaration: 'yes' }],
    ['extra key on meetingHeldDeclaration', { ...baseJob, meetingHeldDeclaration: { ...declaration, extra: true } }],
    ['missing declaredAt on meetingHeldDeclaration', {
      ...baseJob,
      meetingHeldDeclaration: (() => { const { declaredAt: _, ...rest } = declaration; return rest; })(),
    }],
    ['non-canonical reportedMeetingAt on declaration', {
      ...baseJob,
      meetingHeldDeclaration: { ...declaration, reportedMeetingAt: '2026-12-01' },
    }],
    ['extra key on declaration declaredBy', {
      ...baseJob,
      meetingHeldDeclaration: { ...declaration, declaredBy: { id: 'm1', name: 'Murat', role: 'MANAGER' } },
    }],
    ['non-string declaration note', {
      ...baseJob,
      meetingHeldDeclaration: { ...declaration, note: 123 },
    }],
  ])('rejects detail payload with %s as INVALID_RESPONSE', async (_label, payload) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(payload)));
    await expect(getJobCard('job-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 0,
    });
  });
});

describe('PM client contract: list, board, follow-up and approvals items', () => {
  it('parses pastMeetingResultPending on list, board and follow-up items', async () => {
    const listItem = {
      ...baseListItem,
      pastMeetingResultPending: true,
      allowedCommands: ['SUBMIT_FOR_APPROVAL'],
    };
    const boardPayload = {
      columns: {
        NEW: { items: [], count: 0 },
        ACCEPTED: { items: [], count: 0 },
        IN_PROGRESS: { items: [listItem], count: 1 },
        WAITING_APPROVAL: { items: [], count: 0 },
        REVISION_REQUESTED: { items: [{ ...listItem, id: 'job-2', status: 'REVISION_REQUESTED', pastMeetingResultPending: false }], count: 1 },
      },
      closedCounts: { COMPLETED: 0, CANCELLED: 0 },
    };
    const followUpPayload = {
      items: [{ ...listItem, followUp: { sourceJobCardId: 'source-1' } }],
      total: 1,
      limit: 20,
      offset: 0,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(json({ items: [listItem], total: 1, limit: 25, offset: 0 }))
        .mockResolvedValueOnce(json(boardPayload))
        .mockResolvedValueOnce(json(followUpPayload)),
    );

    const listPage = await listJobCards();
    expect(listPage.items[0]!.pastMeetingResultPending).toBe(true);

    const board = await getJobCardBoard();
    expect(board.columns.IN_PROGRESS.items[0]!.pastMeetingResultPending).toBe(true);
    expect(board.columns.REVISION_REQUESTED.items[0]!.pastMeetingResultPending).toBe(false);

    const followUps = await listFollowUps('source-1');
    expect(followUps.items[0]!.pastMeetingResultPending).toBe(true);
  });

  it('rejects wrong-typed pastMeetingResultPending on list items', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          items: [{ ...baseListItem, pastMeetingResultPending: 'yes', allowedCommands: [] }],
          total: 1,
          limit: 25,
          offset: 0,
        }),
      ),
    );
    await expect(listJobCards()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('keeps approvals report item strict without pastMeetingResultPending and leaves parsePersistedJobCardListItem free of it', () => {
    const approvalPayload = {
      summary: {
        pendingCount: 1,
        oldestWaitingMinutes: 60,
        averageWaitingMinutes: 60,
        under2Hours: 1,
        between2And8Hours: 0,
        between8And24Hours: 0,
        over24Hours: 0,
      },
      items: [{ ...baseListItem, status: 'WAITING_APPROVAL', waitingMinutes: 60 }],
      total: 1,
      limit: 50,
      offset: 0,
    };

    const parsedApproval = parseApprovalReport(approvalPayload);
    expect(parsedApproval.items[0]).not.toHaveProperty('pastMeetingResultPending');

    const persisted = parsePersistedJobCardListItem({ ...baseListItem, pastMeetingResultPending: true });
    expect(persisted).not.toHaveProperty('pastMeetingResultPending');

    expect(() =>
      parseApprovalReport({
        ...approvalPayload,
        items: [
          {
            ...baseListItem,
            status: 'WAITING_APPROVAL',
            waitingMinutes: 60,
            pastMeetingResultPending: false,
          },
        ],
      }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_RESPONSE' }));
  });
});

describe('PM client contract: resolveChangeRequest MEETING_HELD & recordPastMeeting', () => {
  it('includes MEETING_HELD in CHANGE_REQUEST_RESOLUTIONS and keeps RECORD_PAST_MEETING out of LIFECYCLE_COMMANDS', () => {
    expect(CHANGE_REQUEST_RESOLUTIONS).toContain('MEETING_HELD');
    expect(LIFECYCLE_COMMANDS).not.toContain('RECORD_PAST_MEETING');
  });

  it('parses MEETING_HELD resolve receipt with reportedMeetingAt and sends it in POST body', async () => {
    const receipt = {
      jobCardId: 'job-1',
      changeRequestId: 'cr-1',
      resolution: 'MEETING_HELD',
      resolvedAt: '2026-12-01T10:30:00.000Z',
      reportedMeetingAt: '2026-12-01T09:15:00.000Z',
    };
    const fetchMock = vi.fn().mockResolvedValue(json(receipt));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      resolveChangeRequest('job-1', 'cr-1', {
        clientActionId: 'act-1',
        resolution: 'MEETING_HELD',
        reportedMeetingAt: '2026-12-01T09:15:00.000Z',
        note: 'Görüşme yapılmış.',
      }),
    ).resolves.toEqual(receipt);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/job-cards/job-1/change-requests/cr-1/resolve',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          clientActionId: 'act-1',
          resolution: 'MEETING_HELD',
          reportedMeetingAt: '2026-12-01T09:15:00.000Z',
          note: 'Görüşme yapılmış.',
        }),
      }),
    );
  });

  it('rejects non-MEETING_HELD receipt carrying reportedMeetingAt and MEETING_HELD receipt missing it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          jobCardId: 'job-1',
          changeRequestId: 'cr-1',
          resolution: 'REJECTED',
          resolvedAt: '2026-12-01T10:30:00.000Z',
          reportedMeetingAt: '2026-12-01T09:15:00.000Z',
        }),
      ),
    );
    await expect(
      resolveChangeRequest('job-1', 'cr-1', {
        clientActionId: 'act-2',
        resolution: 'REJECTED',
        note: 'Reddedildi.',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        json({
          jobCardId: 'job-1',
          changeRequestId: 'cr-1',
          resolution: 'MEETING_HELD',
          resolvedAt: '2026-12-01T10:30:00.000Z',
        }),
      ),
    );
    await expect(
      resolveChangeRequest('job-1', 'cr-1', {
        clientActionId: 'act-3',
        resolution: 'MEETING_HELD',
        reportedMeetingAt: '2026-12-01T09:15:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('recordPastMeeting posts exact payload to /record-past-meeting and parses JobCard + lifecycle receipt', async () => {
    const responsePayload = {
      ...baseJob,
      status: 'IN_PROGRESS',
      version: 5,
      retrospectiveRecordedAt: '2026-12-01T11:00:00.000Z',
      pastMeetingRecordAvailable: false,
      pastMeetingResultPending: true,
      linkedSaleJobCardId: 'sale-9',
    };
    const fetchMock = vi.fn().mockResolvedValue(json(responsePayload));
    vi.stubGlobal('fetch', fetchMock);

    const input = {
      clientActionId: 'pm-act-1',
      expectedVersion: 4,
      meetingAt: '2026-12-01T09:30:00.000Z',
    };
    const result = await recordPastMeeting('job-1', input);

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/job-cards/job-1/record-past-meeting?includeSubmitLocationCapability=true',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(input),
      }),
    );
    expect(result.status).toBe('IN_PROGRESS');
    expect(result.retrospectiveRecordedAt).toBe('2026-12-01T11:00:00.000Z');
    expect(result.pastMeetingResultPending).toBe(true);
    expect(result.linkedSaleJobCardId).toBe('sale-9');
  });
});

describe('PM client contract: history, report vocabularies, labels and timeline', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({
        matches: false,
        media: '',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('parses intervention history REQUEST_MEETING_HELD and report decision MEETING_HELD', async () => {
    expect(HISTORY_OUTCOMES).toContain('REQUEST_MEETING_HELD');
    expect(HISTORY_OUTCOME_LABELS.REQUEST_MEETING_HELD).toBe('Görüşme gerçekleşti beyanı');
    expect(DECISION_LABELS.MEETING_HELD).toBe('Görüşme gerçekleşti');
    expect(changeRequestResolutionLabels.MEETING_HELD).toBe('Görüşme gerçekleşti');
    expect(changeRequestResolutionLabel('MEETING_HELD')).toBe('Görüşme gerçekleşti');
    expect(jobActivityLabel('JOB_PAST_MEETING_RECORDED')).toBe('Geçmiş görüşme kaydedildi');

    const historyPayload = {
      evaluatedAt: '2026-12-02T09:00:00.000Z',
      range: {
        fromDate: '2026-11-26',
        toDate: '2026-12-02',
        timeZone: 'Europe/Istanbul',
      },
      totalEpisodes: 1,
      items: [
        {
          sourceKind: 'CHANGE_REQUEST',
          sourceId: 'cr-1',
          jobCardId: 'job-1',
          jobType: 'SALES_MEETING',
          eventAt: '2026-12-01T10:30:00.000000Z',
          sourceCaseAt: '2026-12-01T09:20:00.000000Z',
          physicalClosedAt: '2026-12-01T10:30:00.000000Z',
          outcomeCode: 'REQUEST_MEETING_HELD',
          closedByUserId: 'm1',
          managerResolution: {
            kind: 'MEETING_HELD',
            at: '2026-12-01T10:30:00.000000Z',
            actorUserId: 'm1',
            successorOfferId: null,
          },
          currentContext: null,
          request: {
            reasonCode: 'CUSTOMER_POSTPONED',
            linkedJobCardId: null,
          },
        },
      ],
      nextCursor: null,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(historyPayload)));
    const historyPage = await getInterventionHistory(
      { filter: 'ALL' },
      null,
      new AbortController().signal,
    );
    expect(historyPage.items[0]!.outcomeCode).toBe('REQUEST_MEETING_HELD');

    const baseReport = interventionReportFixture({ metric: 'DECISIONS' });
    baseReport.summary.reasons.groups.push({
      sourceKind: 'CHANGE_REQUEST',
      outcomeCode: 'REQUEST_MEETING_HELD',
      reasonCode: 'CUSTOMER_POSTPONED',
      count: 1,
      denominator: 4,
    });
    baseReport.summary.decisions.actions.push({
      action: 'MEETING_HELD',
      count: 1,
    });
    baseReport.detail = {
      metric: 'DECISIONS',
      total: 1,
      items: [
        {
          metric: 'DECISIONS',
          sourceKind: 'CHANGE_REQUEST',
          sourceId: 'cr-1',
          jobCardId: 'job-1',
          jobType: 'SALES_MEETING',
          at: '2026-12-01T09:20:00.000Z',
          decisionAt: '2026-12-01T10:30:00.000Z',
          decisionAction: 'MEETING_HELD',
          seconds: 4200,
          notMeasurable: null,
        },
      ],
      nextCursor: null,
    };

    const parsedReport = parseInterventionReport(baseReport, {
      fromDate: '2026-11-26',
      toDate: '2026-12-02',
      metric: 'DECISIONS',
    });
    expect(parsedReport.summary.decisions.actions.some((a) => a.action === 'MEETING_HELD')).toBe(true);
    expect(parsedReport.detail?.items[0]).toMatchObject({
      metric: 'DECISIONS',
      decisionAction: 'MEETING_HELD',
    });
  });

  it('renders JOB_PAST_MEETING_RECORDED on JobTimeline with label and info tone', async () => {
    const activities: JobCardActivity[] = [
      {
        id: 'act-pm-1',
        jobCardId: 'job-1',
        eventType: 'JOB_PAST_MEETING_RECORDED',
        actor: { id: 's1', name: 'Ayşe Personel' },
        details: {
          kind: 'STATUS_TRANSITION',
          fromStatus: 'ACCEPTED',
          toStatus: 'IN_PROGRESS',
          reason: null,
        },
        createdAt: '2026-12-01T11:00:00.000Z',
      },
    ];
    const page: Paginated<JobCardActivity> = {
      items: activities,
      total: 1,
      limit: 50,
      offset: 0,
    };

    await act(async () =>
      root.render(
        React.createElement(JobTimeline, {
          jobId: 'job-1',
          load: vi.fn().mockResolvedValue(page),
        }),
      ),
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(host.textContent).toContain('Geçmiş görüşme kaydedildi');
    expect(host.textContent).toContain('Kabul edildi → Uygulanıyor');
    expect(host.querySelector('.activity-timeline-item--info')).not.toBeNull();
    expect(host.querySelector('.activity-timeline-marker--info')).not.toBeNull();
  });
});
