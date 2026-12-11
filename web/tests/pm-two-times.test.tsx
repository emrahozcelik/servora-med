/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { JobApprovalReviewPanel } from '../src/jobs/JobApprovalReviewPanel';
import { MeetingDetailsSection, MeetingResultFacts } from '../src/jobs/MeetingDetails';
import type {
  JobCard,
  JobLifecycleFacts,
  MeetingDetails,
  MeetingHeldDeclaration,
} from '../src/jobs/jobs-api';
import type { CurrentUser } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const STAFF_MEETING_AT = '2026-12-01T09:15:00.000Z';
const RETROSPECTIVE_RECORDED_AT = '2026-12-01T12:00:00.000Z';
const MANAGER_REPORTED_AT = '2026-12-01T10:45:00.000Z';
const MANAGER_DECLARED_AT = '2026-12-01T11:20:00.000Z';

const managerUser: CurrentUser = {
  id: 'm1',
  organizationId: 'org-1',
  name: 'Murat Yönetici',
  email: 'murat@servora.local',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const baseLifecycle: JobLifecycleFacts = {
  ...workflowContext.lifecycle,
  acceptedAt: '2026-12-01T08:00:00.000Z',
  acceptedBy: { id: 's1', name: 'Ayşe Personel' },
  submittedAt: '2026-12-01T13:00:00.000Z',
  submittedBy: { id: 's1', name: 'Ayşe Personel' },
};

function makeDeclaration(
  overrides: Partial<MeetingHeldDeclaration> = {},
): MeetingHeldDeclaration {
  return {
    changeRequestId: 'cr-1',
    reportedMeetingAt: MANAGER_REPORTED_AT,
    declaredBy: { id: 'm1', name: 'Murat Yönetici' },
    declaredAt: MANAGER_DECLARED_AT,
    note: 'Klinik müdürü telefonla teyit etti.',
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-pm-2',
    organizationId: 'org-1',
    organizationTimezone: 'Europe/Istanbul',
    type: 'SALES_MEETING',
    status: 'WAITING_APPROVAL',
    version: 6,
    engagementKind: 'CUSTOMER_VISIT',
    title: 'ABC Klinik Ziyareti',
    description: 'Ziyaret detayları.',
    customerId: 'c1',
    contactId: null,
    assignedTo: 's1',
    createdBy: 'm1',
    priority: 'normal',
    dueDate: null,
    scheduledAt: '2026-12-01T09:00:00.000Z',
    scheduledEndsAt: '2026-12-01T10:00:00.000Z',
    assignee: { id: 's1', name: 'Ayşe Personel' },
    customer: { id: 'c1', name: 'ABC Klinik' },
    contact: null,
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
      lifecycle: baseLifecycle,
      submissionReadiness: {
        evaluatedAt: '2026-12-01T13:00:00.000Z',
        ready: true,
        items: [
          { code: 'MEETING_TIME_VALID', state: 'met' },
          { code: 'MEETING_OUTCOME_VALID', state: 'met' },
          { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
        ],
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
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    ...overrides,
  };
}

function makeMeetingDetails(overrides: Partial<MeetingDetails> = {}): MeetingDetails {
  return {
    jobCardId: 'job-pm-2',
    meetingAt: STAFF_MEETING_AT,
    outcome: 'POSITIVE',
    unsuccessfulReason: null,
    meetingSummary: 'Görüşme olumlu geçti.',
    nextFollowUpAt: null,
    metContactId: 'ct-1',
    metContact: { id: 'ct-1', name: 'Dr. Deniz', title: null },
    jobCardVersion: 6,
    ...overrides,
  };
}

function fmt(value: string): string {
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function settle() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe('PM PR-2 W3: Two actual times (MeetingResultFacts & JobApprovalReviewPanel)', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('min-width'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('MeetingResultFacts omits retrospectiveRecordedAt and meetingHeldDeclaration when absent', async () => {
    const details = makeMeetingDetails();
    await act(async () => {
      root.render(<MeetingResultFacts details={details} />);
    });

    expect(host.textContent).toContain('Gerçekleşme zamanı');
    expect(host.textContent).toContain(fmt(STAFF_MEETING_AT));
    expect(host.textContent).not.toContain('Geçmiş kayıt zamanı');
    expect(host.textContent).not.toContain('Yönetici beyanı');
    expect(host.querySelector('[data-meeting-retrospective-recorded-at="true"]')).toBeNull();
    expect(host.querySelector('[data-meeting-held-declaration="true"]')).toBeNull();
  });

  it('MeetingResultFacts shows retrospectiveRecordedAt and meetingHeldDeclaration independently when present', async () => {
    const details = makeMeetingDetails();
    const declaration = makeDeclaration();
    await act(async () => {
      root.render(
        <MeetingResultFacts
          details={details}
          retrospectiveRecordedAt={RETROSPECTIVE_RECORDED_AT}
          meetingHeldDeclaration={declaration}
        />,
      );
    });

    expect(host.textContent).toContain('Gerçekleşme zamanı');
    expect(host.textContent).toContain(fmt(STAFF_MEETING_AT));

    const retro = host.querySelector('[data-meeting-retrospective-recorded-at="true"]')!;
    expect(retro).not.toBeNull();
    expect(retro.textContent).toContain('Geçmiş kayıt zamanı');
    expect(retro.textContent).toContain(fmt(RETROSPECTIVE_RECORDED_AT));

    const decl = host.querySelector('[data-meeting-held-declaration="true"]')!;
    expect(decl).not.toBeNull();
    expect(decl.textContent).toContain('Yönetici beyanı');
    expect(decl.textContent).toContain(fmt(MANAGER_REPORTED_AT));
    expect(decl.textContent).toContain('Murat Yönetici');
    expect(decl.textContent).toContain(fmt(MANAGER_DECLARED_AT));
    expect(decl.textContent).toContain('Klinik müdürü telefonla teyit etti.');
    // Does not label difference between staff time and manager time as an error
    expect(host.textContent).not.toMatch(/hata|uyuşmazlık|çelişki/i);
  });

  it('MeetingDetailsSection threads job.retrospectiveRecordedAt and job.meetingHeldDeclaration (even without declaration note)', async () => {
    const job = makeJob({
      status: 'IN_PROGRESS',
      retrospectiveRecordedAt: RETROSPECTIVE_RECORDED_AT,
      meetingHeldDeclaration: makeDeclaration({ note: null, declaredBy: null }),
    });
    const details = makeMeetingDetails();

    await act(async () => {
      root.render(
        <MeetingDetailsSection
          job={job}
          details={details}
          user={managerUser}
          mutationPending={false}
          onSave={vi.fn()}
        />,
      );
    });

    expect(host.querySelector('[data-meeting-retrospective-recorded-at="true"]')).not.toBeNull();
    const decl = host.querySelector('[data-meeting-held-declaration="true"]')!;
    expect(decl).not.toBeNull();
    expect(decl.textContent).toContain(fmt(MANAGER_REPORTED_AT));
    expect(decl.textContent).toContain(fmt(MANAGER_DECLARED_AT));
    expect(decl.textContent).not.toContain('Klinik müdürü telefonla teyit etti.');
  });

  it('JobApprovalReviewPanel is unchanged without meetingHeldDeclaration', async () => {
    const job = makeJob({ meetingHeldDeclaration: null });
    await act(async () => {
      root.render(
        <JobApprovalReviewPanel
          job={job}
          lifecycle={baseLifecycle}
          requirements={[{ code: 'MEETING_TIME_VALID', label: 'Görüşme zamanı geçerli', state: 'met' }]}
          meetingAt={STAFF_MEETING_AT}
        />,
      );
    });

    expect(host.querySelector('[data-approval-review-meeting-times="true"]')).toBeNull();
    expect(host.textContent).not.toContain('Personelin kaydettiği görüşme zamanı');
    expect(host.textContent).not.toContain('Yöneticinin beyan ettiği görüşme zamanı');
  });

  it('JobApprovalReviewPanel shows both actual times side by side when meetingHeldDeclaration exists', async () => {
    const job = makeJob({
      retrospectiveRecordedAt: RETROSPECTIVE_RECORDED_AT,
      meetingHeldDeclaration: makeDeclaration(),
    });
    await act(async () => {
      root.render(
        <JobApprovalReviewPanel
          job={job}
          lifecycle={baseLifecycle}
          requirements={[{ code: 'MEETING_TIME_VALID', label: 'Görüşme zamanı geçerli', state: 'met' }]}
          meetingAt={STAFF_MEETING_AT}
        />,
      );
    });

    const timesBlock = host.querySelector('[data-approval-review-meeting-times="true"]')!;
    expect(timesBlock).not.toBeNull();
    expect(timesBlock.textContent).toContain('Personelin kaydettiği görüşme zamanı');
    expect(timesBlock.textContent).toContain(fmt(STAFF_MEETING_AT));
    expect(timesBlock.textContent).toContain('Yöneticinin beyan ettiği görüşme zamanı');
    expect(timesBlock.textContent).toContain(fmt(MANAGER_REPORTED_AT));
    expect(timesBlock.textContent).toContain('Murat Yönetici');
    expect(timesBlock.textContent).toContain('Klinik müdürü telefonla teyit etti.');
  });

  it('JobDetailScreen threads meetingDetails.meetingAt to JobApprovalReviewPanel alongside MeetingResultFacts', async () => {
    const job = makeJob({
      retrospectiveRecordedAt: RETROSPECTIVE_RECORDED_AT,
      meetingHeldDeclaration: makeDeclaration(),
    });
    const details = makeMeetingDetails();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = withoutSaleCapability(String(input));
        if (url.endsWith('/api/notifications/read-by-entity')) return json({});
        if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
          return json({ items: [], total: 0, limit: 50, offset: 0 });
        }
        if (url.includes('/submission-lateness')) return json({ open: null });
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-pm-2/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-pm-2/meeting-details') return json(details);
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-pm-2/follow-up-draft') return json(null, 404);
        if (url.split('?')[0] === '/api/job-cards/job-pm-2') return json(job);
        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <JobDetailScreen jobId="job-pm-2" user={managerUser} onBack={() => {}} onChanged={() => {}} />
        </MemoryRouter>,
      );
    });
    await settle();

    const approvalTimes = host.querySelector('[data-approval-review-meeting-times="true"]')!;
    expect(approvalTimes).not.toBeNull();
    expect(approvalTimes.textContent).toContain('Personelin kaydettiği görüşme zamanı');
    expect(approvalTimes.textContent).toContain(fmt(STAFF_MEETING_AT));
    expect(approvalTimes.textContent).toContain('Yöneticinin beyan ettiği görüşme zamanı');
    expect(approvalTimes.textContent).toContain(fmt(MANAGER_REPORTED_AT));

    const meetingFacts = host.querySelector('.meeting-details .detail-summary')!;
    expect(meetingFacts.textContent).toContain('Gerçekleşme zamanı');
    expect(meetingFacts.textContent).toContain(fmt(STAFF_MEETING_AT));
    expect(meetingFacts.textContent).toContain('Geçmiş kayıt zamanı');
    expect(meetingFacts.textContent).toContain('Yönetici beyanı');
  });
});
