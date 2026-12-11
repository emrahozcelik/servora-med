/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailPanel } from '../src/JobDetail';
import { FollowUpChildrenPanel } from '../src/jobs/FollowUpContinuity';
import { JobBoard } from '../src/jobs/JobBoard';
import { JobList } from '../src/jobs/JobList';
import { PAST_MEETING_PENDING_BADGE_LABEL } from '../src/jobs/PastMeetingPendingBadge';
import type {
  FollowUpListItem,
  JobCard,
  JobCardBoard,
  JobCardListItem,
  Paginated,
} from '../src/jobs/jobs-api';
import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import type { CurrentUser } from '../src/services/api';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const api = vi.hoisted(() => ({
  getJobCard: vi.fn(),
  listFollowUps: vi.fn(),
}));

vi.mock('../src/jobs/jobs-api', async (original) => ({
  ...await original<typeof import('../src/jobs/jobs-api')>(),
  getJobCard: api.getJobCard,
  listFollowUps: api.listFollowUps,
}));

const staffUser: CurrentUser = {
  id: 's1',
  organizationId: 'org-1',
  name: 'Ayşe Personel',
  email: 'ayse@example.com',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 1,
};

const managerUser: CurrentUser = {
  ...staffUser,
  id: 'm1',
  name: 'Murat Yönetici',
  role: 'MANAGER',
};

const baseJob: JobCard = {
  id: 'job-pm-1',
  organizationId: 'org-1',
  organizationTimezone: 'Europe/Istanbul',
  type: 'SALES_MEETING',
  status: 'IN_PROGRESS',
  version: 5,
  engagementKind: 'CUSTOMER_VISIT',
  title: 'Klinik geçmiş görüşme ziyareti',
  description: null,
  customerId: 'c1',
  contactId: 'ct1',
  assignedTo: 's1',
  createdBy: 'm1',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-12-01T09:00:00.000Z',
  scheduledEndsAt: '2026-12-01T10:00:00.000Z',
  assignee: { id: 's1', name: 'Ayşe Personel' },
  customer: { id: 'c1', name: 'ABC Klinik' },
  contact: { id: 'ct1', name: 'Dr. Deniz' },
  workflowContext: {
    ...workflowContext,
    allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
    allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES'],
    lifecycle: {
      ...workflowContext.lifecycle,
      acceptedAt: '2026-12-01T07:30:00.000Z',
      acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      startedAt: null,
    },
  },
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: '2026-12-01T11:00:00.000Z',
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: true,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
};

const baseListItem: JobCardListItem = {
  id: 'job-pm-1',
  type: 'SALES_MEETING',
  status: 'IN_PROGRESS',
  version: 5,
  title: 'Klinik geçmiş görüşme ziyareti',
  engagementKind: 'CUSTOMER_VISIT',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-12-01T09:00:00.000Z',
  scheduledEndsAt: '2026-12-01T10:00:00.000Z',
  createdAt: '2026-12-01T07:00:00.000Z',
  updatedAt: '2026-12-01T11:00:00.000Z',
  staffCompletedAt: null,
  customer: { id: 'c1', name: 'ABC Klinik' },
  contact: { id: 'ct1', name: 'Dr. Deniz' },
  assignee: { id: 's1', name: 'Ayşe Personel' },
  deliveryItemCount: 0,
  allowedCommands: ['SUBMIT_FOR_APPROVAL'],
};

function makeBoard(item: JobCardListItem): JobCardBoard {
  return {
    columns: {
      NEW: { items: [], count: 0 },
      ACCEPTED: { items: [], count: 0 },
      IN_PROGRESS: { items: [item], count: 1 },
      WAITING_APPROVAL: { items: [], count: 0 },
      REVISION_REQUESTED: { items: [], count: 0 },
    },
    closedCounts: { COMPLETED: 0, CANCELLED: 0 },
  };
}

describe('PM result-pending info chip', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders on job detail heading with aria-hidden glyph when pastMeetingResultPending is true, and hides when false', () => {
    const withChip = document.createElement('div');
    withChip.innerHTML = renderToStaticMarkup(
      <MemoryRouter>
        <JobDetailPanel
          job={baseJob}
          items={[]}
          user={staffUser}
          pending={false}
          message=""
          onCommand={() => {}}
        />
      </MemoryRouter>,
    );
    const meta = withChip.querySelector('[data-job-detail-meta="true"]');
    const badge = meta?.querySelector('[data-past-meeting-pending-badge="true"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe(PAST_MEETING_PENDING_BADGE_LABEL);
    const glyph = badge?.querySelector('svg[aria-hidden="true"]');
    expect(glyph).not.toBeNull();

    const withoutChip = document.createElement('div');
    withoutChip.innerHTML = renderToStaticMarkup(
      <MemoryRouter>
        <JobDetailPanel
          job={{ ...baseJob, pastMeetingResultPending: false, retrospectiveRecordedAt: null }}
          items={[]}
          user={staffUser}
          pending={false}
          message=""
          onCommand={() => {}}
        />
      </MemoryRouter>,
    );
    expect(withoutChip.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();
    expect(withoutChip.textContent).not.toContain(PAST_MEETING_PENDING_BADGE_LABEL);
  });

  it('renders in JobRow signals only when pastMeetingResultPending is true', () => {
    const renderList = (item: JobCardListItem) => {
      const container = document.createElement('div');
      container.innerHTML = renderToStaticMarkup(
        <MemoryRouter>
          <JobList
            state={{ kind: 'ready', page: { items: [item], total: 1, limit: 25, offset: 0 } }}
            user={staffUser}
            hasFilters={false}
            onRetry={() => {}}
            onOffsetChange={() => {}}
            onCommand={() => {}}
          />
        </MemoryRouter>,
      );
      return container;
    };

    const withChip = renderList({ ...baseListItem, pastMeetingResultPending: true });
    const signals = withChip.querySelector('[data-job-row-signals="true"]');
    expect(signals?.querySelector('[data-past-meeting-pending-badge="true"]')?.textContent)
      .toBe(PAST_MEETING_PENDING_BADGE_LABEL);
    expect(signals?.querySelector('[data-past-meeting-pending-badge="true"] svg[aria-hidden="true"]'))
      .not.toBeNull();

    const falseChip = renderList({ ...baseListItem, pastMeetingResultPending: false });
    expect(falseChip.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();

    const undefinedChip = renderList({ ...baseListItem });
    expect(undefinedChip.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();
  });

  it('renders on JobBoard card only when pastMeetingResultPending is true', () => {
    const renderBoard = (item: JobCardListItem) => {
      const container = document.createElement('div');
      container.innerHTML = renderToStaticMarkup(
        <MemoryRouter>
          <JobBoard
            board={makeBoard(item)}
            user={managerUser}
            compact={false}
            params={new URLSearchParams()}
          />
        </MemoryRouter>,
      );
      return container;
    };

    const withChip = renderBoard({ ...baseListItem, pastMeetingResultPending: true });
    const card = withChip.querySelector('[data-board-card="job-pm-1"]');
    expect(card?.querySelector('[data-past-meeting-pending-badge="true"]')?.textContent)
      .toBe(PAST_MEETING_PENDING_BADGE_LABEL);

    const falseChip = renderBoard({ ...baseListItem, pastMeetingResultPending: false });
    expect(falseChip.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();

    const undefinedChip = renderBoard({ ...baseListItem });
    expect(undefinedChip.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();
  });

  it('renders on follow-up child row only when pastMeetingResultPending is true', async () => {
    const followUpPage: Paginated<FollowUpListItem> = {
      items: [
        { ...baseListItem, id: 'child-true', title: 'Bekleyen takip', pastMeetingResultPending: true },
        { ...baseListItem, id: 'child-false', title: 'Normal takip', pastMeetingResultPending: false },
        { ...baseListItem, id: 'child-undef', title: 'Tanımsız takip' },
      ],
      total: 3,
      limit: 100,
      offset: 0,
    };
    api.listFollowUps.mockResolvedValue(followUpPage);

    await act(async () => {
      root.render(
        <RealtimeProvider eventSourceFactory={() => null}>
          <FollowUpChildrenPanel sourceId="source-1" />
        </RealtimeProvider>,
      );
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const rows = Array.from(host.querySelectorAll('.follow-up-child-row'));
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector('[data-past-meeting-pending-badge="true"]')?.textContent)
      .toBe(PAST_MEETING_PENDING_BADGE_LABEL);
    expect(rows[1]?.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();
    expect(rows[2]?.querySelector('[data-past-meeting-pending-badge="true"]')).toBeNull();
  });
});
