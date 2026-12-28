/** @vitest-environment jsdom */
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDesktopMatchMedia } from './antd-match-media';
import { CustomerDetailView } from '../src/CustomerDetail';
import { JobDetailPanel } from '../src/JobDetail';
import { ChangeRequestSection } from '../src/jobs/ChangeRequests';
import { JobApprovalReviewPanel } from '../src/jobs/JobApprovalReviewPanel';
import { MeetingResultFacts } from '../src/jobs/MeetingDetails';
import { SaleDetailsSection } from '../src/jobs/SaleDetails';
import { StaffProfileEditView } from '../src/StaffProfiles';
import { ServoraAntProvider } from '../src/ui/antd';
import { formatTrPhone } from '../src/ui/phone';
import type { CurrentUser } from '../src/services/api';
import type {
  CustomerDetail, CustomerOperationalSummary,
} from '../src/services/crm-api';
import type {
  JobCard, JobLifecycleFacts, JobWorkflowContext, MeetingDetails,
} from '../src/jobs/jobs-api';
import type { SaleDetails } from '../src/jobs/sale-api';
import type { StaffProfile } from '../src/services/people-api';
import { workflowContext } from './fixtures/job-workflow';
import { stubMatchMedia } from './customer-search-select-harness';

stubDesktopMatchMedia();
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staff: CurrentUser = {
  id: 's1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'a@x',
  role: 'STAFF', mustChangePassword: false, isActive: true, version: 1,
};
const manager: CurrentUser = {
  ...staff, id: 'm1', name: 'Murat Yönetici', role: 'MANAGER', email: 'm@x',
};
const admin: CurrentUser = { ...manager, id: 'a1', role: 'ADMIN', email: 'admin@x' };

// Local-time evening-to-midnight window: renders as two dates in every timezone.
const localScheduledAt = new Date(2026, 10, 4, 23, 30).toISOString();
const localScheduledEndsAt = new Date(2026, 10, 5, 0, 30).toISOString();

const baseLifecycle: JobLifecycleFacts = {
  createdAt: '2026-11-04T08:00:00.000Z', acceptedAt: '2026-11-04T08:15:00.000Z',
  acceptedBy: { id: 's1', name: 'Ayşe Personel' }, startedAt: '2026-11-04T09:00:00.000Z',
  submittedAt: null, submittedBy: null, submissionNote: null, approvedAt: null,
  approvedBy: null, approvalNote: null, revisionRequestedAt: null,
  revisionRequestedBy: null, revisionReason: null, cancelledAt: null, cancelledBy: null,
  cancelReason: null, cancelledFromStatus: null,
};

function context(partial: Partial<JobWorkflowContext> = {}): JobWorkflowContext {
  return {
    ...workflowContext,
    allowedCommands: partial.allowedCommands ?? ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
    allowedActions: partial.allowedActions ?? ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
    lifecycle: partial.lifecycle ?? baseLifecycle,
    submissionReadiness: partial.submissionReadiness === undefined
      ? workflowContext.submissionReadiness
      : partial.submissionReadiness,
  } as JobWorkflowContext;
}

function meetingJob(overrides: Partial<JobCard> = {}, ctx: Partial<JobWorkflowContext> = {}): JobCard {
  return {
    id: 'job-meeting', organizationId: 'org-1', type: 'SALES_MEETING', status: 'IN_PROGRESS',
    version: 3, engagementKind: 'SALES_MEETING', title: 'Marmara Ortodonti görüşmesi',
    description: 'Ürün tanıtımı', customerId: 'c1', contactId: 'contact-1', assignedTo: 's1',
    createdBy: 'm1', priority: 'normal', dueDate: null,
    scheduledAt: localScheduledAt, scheduledEndsAt: localScheduledEndsAt,
    assignee: { id: 's1', name: 'Ayşe Personel' },
    customer: { id: 'c1', name: 'Marmara Ortodonti Kliniği' },
    contact: { id: 'contact-1', name: 'Dr. Ece Aydın' },
    followUpContext: null, followUpProposal: null, earlyStartAuthorization: null,
    submitLocationComparison: null, changeRequest: null, assignmentOffer: null,
    hasOpenOverdueIncident: false, correctionDueAt: null,
    workflowContext: context(ctx),
    ...overrides,
  } as JobCard;
}

const allMetReadiness = {
  evaluatedAt: '2026-11-05T08:00:00.000Z', ready: true,
  items: [
    { code: 'MEETING_TIME_VALID', state: 'met' as const },
    { code: 'MEETING_OUTCOME_VALID', state: 'met' as const },
    { code: 'MEETING_SUMMARY_PRESENT', state: 'met' as const },
  ],
};

const partialReadiness = {
  evaluatedAt: '2026-11-05T08:00:00.000Z', ready: false,
  items: [
    { code: 'MEETING_TIME_VALID', state: 'met' as const },
    { code: 'MEETING_OUTCOME_VALID', state: 'missing' as const },
  ],
};

describe('P-09.1 job detail: task context and responsibility actions', () => {
  let host: HTMLDivElement; let root: Root;

  beforeEach(() => {
    stubMatchMedia();
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function render(node: ReactNode) {
    await act(async () => root.render(<ServoraAntProvider>{node}</ServoraAntProvider>));
  }

  function buttonByText(name: string): HTMLButtonElement | null {
    return (Array.from(host.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === name) as HTMLButtonElement | undefined) ?? null;
  }

  it('shows customer, plan, contact and assignee context and puts only plain meeting edit beside the staff suggestion', async () => {
    const job = meetingJob({}, {
      allowedActions: ['EDIT_JOB_FIELDS', 'REQUEST_CHANGE', 'VIEW_NOTES'],
      submissionReadiness: allMetReadiness,
    });
    const onRecordEdit = vi.fn();
    await render(<JobDetailPanel job={job} items={[]} user={staff} pending={false} message=""
      onCommand={() => {}} onRecordEdit={onRecordEdit}
      changeRequest={<ChangeRequestSection job={job} user={staff} />} />);

    const contextPanel = host.querySelector('.workflow-responsibility-context')!;
    expect(contextPanel).not.toBeNull();
    expect(contextPanel.textContent).toContain('Marmara Ortodonti Kliniği');
    expect(contextPanel.textContent).toContain('Planlanan ·');
    expect(contextPanel.textContent).toContain('4 Kas 2026');
    expect(contextPanel.textContent).toContain('5 Kas 2026');
    expect(contextPanel.textContent).toContain('Planlanan kişi: Dr. Ece Aydın');
    expectAssignee(contextPanel, 'Ayşe Personel');

    const actions = host.querySelector('.workflow-responsibility-actions')!;
    const edit = Array.from(actions.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Görüşmeyi düzenle'))!;
    const suggestion = actions.querySelector('[data-change-request-action="true"]')!;
    expect(edit).toBeTruthy();
    expect(suggestion.textContent?.trim()).toBe('Yöneticiye öneri gönder');
    expect(edit).not.toBe(suggestion);

    const panel = host.querySelector('[data-job-decision-panel="true"]')!;
    expect(panel.querySelector('.detail-action-record-edit')).toBeNull();
    expect(Array.from(panel.querySelectorAll('button')).map((button) => button.textContent?.trim()))
      .toEqual(expect.arrayContaining(['Kontrole gönder', 'İşi iptal et']));

    await act(async () => edit.click());
    expect(onRecordEdit).toHaveBeenCalledWith('EDIT_JOB_FIELDS', edit);
  });

  it('keeps withdraw-and-edit in the decision panel and hides context actions when stale', async () => {
    const job = meetingJob({ status: 'WAITING_APPROVAL' }, {
      allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
      allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES'],
    });
    await render(<JobDetailPanel job={job} items={[]} user={staff} pending={false} message=""
      onCommand={() => {}} onRecordEdit={() => {}} />);
    const panel = host.querySelector('[data-job-decision-panel="true"]')!;
    expect(panel.querySelector('.detail-action-record-edit')?.textContent)
      .toContain('Kontrolden geri çek ve düzenle');
    expect(host.querySelector('[data-requirements-ready]')).toBeNull();
    expect(host.textContent).not.toContain('3 / 3 hazır');
    expect(host.querySelector('.workflow-responsibility-actions')).toBeNull();

    const staleJob = meetingJob({}, {
      submissionReadiness: allMetReadiness,
      allowedActions: ['EDIT_JOB_FIELDS', 'REQUEST_CHANGE', 'VIEW_NOTES'],
    });
    await render(<JobDetailPanel job={staleJob} items={[]} user={staff} pending={false} message=""
      suggestionStale onCommand={() => {}} onRecordEdit={() => {}}
      changeRequest={<ChangeRequestSection job={staleJob} user={staff} />} />);
    expect(host.querySelector('[data-requirements-ready]')).toBeNull();
    expect(host.textContent).not.toContain('3 / 3 hazır');
    expect(host.querySelector('.workflow-responsibility-actions')).toBeNull();
    expect(buttonByText('Görüşmeyi düzenle')).toBeNull();
    expect(host.querySelector('[data-change-request="staff"]')).toBeNull();
  });

  it('recovers readiness when a successful realtime notice replaces stale data', async () => {
    const job = meetingJob({}, { submissionReadiness: allMetReadiness });
    const panel = (stale: boolean) => <JobDetailPanel job={job} items={[]} user={staff}
      pending={false} message="" onCommand={() => {}} realtimeStale={stale}
      realtimeStaleNotice={<p>{stale ? 'Eski kayıt' : 'Güncel bilgiler yüklendi.'}</p>} />;
    await render(panel(true));
    expect(host.querySelector('[data-requirements-ready]')).toBeNull();
    await render(panel(false));
    expect(host.querySelector('[data-requirements-ready]')).not.toBeNull();
  });

  it('does not direct a blocked or stale assignee to submit even when every item is met', async () => {
    const job = meetingJob({}, { submissionReadiness: allMetReadiness });
    for (const props of [
      { pending: true }, { mutationLocked: true }, { realtimeStale: true },
      { submitGate: { message: 'Eksik', actionLabel: null } },
      { job: meetingJob({}, { submissionReadiness: { ...allMetReadiness, ready: false } }) },
      { job: meetingJob({}, { submissionReadiness: allMetReadiness, allowedCommands: [] }) },
    ]) {
      await render(<JobDetailPanel job={job} items={[]} user={staff} pending={false} message=""
        onCommand={() => {}} {...props} />);
      expect(host.querySelector('.workflow-responsibility-next')?.textContent)
        .not.toMatch(/yönetici kontrolüne gönderin/i);
    }
  });

  it('summarizes all-met requirements and folds the facts block', async () => {
    const job = meetingJob({}, { submissionReadiness: allMetReadiness });
    await render(<JobDetailPanel job={job} items={[]} user={staff} pending={false} message=""
      onCommand={() => {}} />);

    expect(host.querySelector('.workflow-submit-ready')?.textContent).toContain('Yönetici kontrolüne gönderin');
    const ready = host.querySelector('.workflow-requirements--ready')!;
    const disclosure = ready.querySelector('details.workflow-requirements-disclosure')!;
    expect(disclosure.hasAttribute('open')).toBe(false);
    expect(ready.querySelector('[data-requirements-ready="true"]')?.textContent?.trim())
      .toBe('3 / 3 hazır');
    expect(ready.querySelector('[data-requirements-ready="true"] svg')).not.toBeNull();
    expect(ready.querySelectorAll('.workflow-requirement')).toHaveLength(3);
    expect(host.querySelector('.workflow-responsibility-ready [data-requirements-ready="true"]')
      ?.textContent?.trim()).toBe('3 / 3 hazır');

    const facts = host.querySelector('[data-job-detail-section="facts"] .job-facts-disclosure')!;
    expect(facts.tagName).toBe('DETAILS');
    expect(facts.hasAttribute('open')).toBe(false);
    expect(facts.querySelector('summary')?.textContent).toBe('İş bilgileri ve açıklama');
    expect(facts.querySelector('.servora-record-descriptions')).not.toBeNull();
  });

  it('shows the requirement list when any requirement is missing or invalid', async () => {
    const job = meetingJob({}, { submissionReadiness: partialReadiness });
    await render(<JobDetailPanel job={job} items={[]} user={staff} pending={false} message=""
      onCommand={() => {}} />);
    expect(host.querySelector('[data-requirements-all-met="true"]')).toBeNull();
    expect(host.querySelector('.workflow-requirements details')).toBeNull();
    expect(host.querySelector('.workflow-requirements-progress')?.textContent?.trim())
      .toBe('1 / 2 hazır');
    expect(host.querySelectorAll('.workflow-requirement')).toHaveLength(2);
    expect(host.querySelector('.workflow-responsibility-ready')).toBeNull();
  });

  it('exposes sale decision scope and focuses the products heading', async () => {
    const saleJob = meetingJob({
      id: 'sale-1', type: 'SALE', status: 'WAITING_APPROVAL', engagementKind: null,
      title: 'Anadolu satışı', customer: { id: 'c1', name: 'Anadolu Ağız ve Diş Sağlığı Polikliniği' },
      contact: null,
    }, {
      allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      allowedActions: ['VIEW_NOTES'],
    });
    const saleDetails: SaleDetails = {
      jobCardId: 'sale-1', jobCardVersion: 3, soldAt: '2026-11-04T13:45:00.000Z', saleContact: null,
      sourceVisit: { kind: 'STANDALONE' },
      items: [
        { id: 'item-1', productId: 'p1', name: 'İmplant Seti', sku: 'IMP-1', brand: 'DentArt', model: 'M1', unit: 'adet', quantity: 2 },
        { id: 'item-2', productId: 'p2', name: 'Frez Seti', sku: 'FRZ-2', brand: 'DentArt', model: 'M2', unit: 'kutu', quantity: 1 },
      ],
    } as SaleDetails;
    const onReturn = vi.fn();
    await render(<JobDetailPanel job={saleJob} items={[]} user={manager} pending={false} message=""
      onCommand={() => {}}
      saleContext={{ soldAt: saleDetails.soldAt, itemCount: saleDetails.items.length, linkedDelivery: null }}
      records={<SaleDetailsSection details={saleDetails} onReturnToDecision={onReturn} />} />);

    const contextPanel = host.querySelector('.workflow-responsibility-context')!;
    expect(contextPanel.textContent).toContain('Anadolu Ağız ve Diş Sağlığı Polikliniği');
    expect(contextPanel.textContent).toContain('Gerçekleşen satış');
    expectAssignee(contextPanel, 'Ayşe Personel');
    expect(contextPanel.textContent).toContain('Teslimat planlanmadı');
    const inspect = contextPanel.querySelector<HTMLAnchorElement>('a.workflow-context-link')!;
    expect(inspect.textContent).toBe('2 kalemi incele');
    expect(inspect.getAttribute('href')).toBe('#sale-products-title');

    const products = host.querySelector('.sale-products-block')!;
    const heading = host.querySelector<HTMLElement>('#sale-products-title')!;
    expect(products.contains(heading)).toBe(true);
    expect(heading.textContent).toBe('Satılan ürünler');
    expect(heading.tabIndex).toBe(-1);
    expect(products.querySelectorAll('.sale-product-line')).toHaveLength(2);
    expect(products.querySelector('.sale-product-quantity')?.textContent).toContain('2');

    await act(async () => inspect.click());
    expect(document.activeElement).toBe(heading);

    const back = host.querySelector<HTMLButtonElement>('.sale-return-to-decision')!;
    expect(back.textContent).toBe('Karar alanına dön');
    await act(async () => back.click());
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
});

describe('P-09.1 meeting facts and manager review', () => {
  const details: MeetingDetails = {
    jobCardId: 'job-1', jobCardVersion: 3, meetingAt: '2026-11-04T10:30:00.000Z',
    outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    meetingSummary: 'Klinik hekimleri tarayıcı hızını beğendi.', metContactId: 'contact-1',
    metContact: { id: 'contact-1', name: 'Dr. Ece Aydın', title: 'Başhekim' },
    nextFollowUpAt: '2026-11-12T10:00:00.000Z',
  };

  it('keeps time, outcome, person and follow-up first and folds summary and reason', () => {
    const html = renderToStaticMarkup(<MeetingResultFacts details={details} />);
    const host = document.createElement('div'); host.innerHTML = html;
    const labels = Array.from(host.querySelectorAll('.detail-summary:first-of-type dt'))
      .map((dt) => dt.textContent);
    expect(labels.slice(0, 4)).toEqual(['Gerçekleşme zamanı', 'Sonuç', 'Görüşülen kişi', 'Takip zamanı']);
    const more = host.querySelector('details.meeting-result-more')!;
    expect(more.hasAttribute('open')).toBe(false);
    expect(more.querySelector('summary')?.textContent).toBe('Görüşme özeti ve nedeni');
    expect(more.textContent).toContain('Klinik hekimleri tarayıcı hızını beğendi.');
    expect(more.textContent).toContain('Daha sonra görüşülmesi istendi');
  });

  it('omits the summary fold when there is no summary or reason', () => {
    const html = renderToStaticMarkup(<MeetingResultFacts details={{
      ...details, outcome: 'POSITIVE', unsuccessfulReason: null, meetingSummary: null,
    }} />);
    const host = document.createElement('div'); host.innerHTML = html;
    expect(host.querySelector('.meeting-result-more')).toBeNull();
  });

  it('folds approval requirements only when all are met', () => {
    const allMet = allMetReadiness.items.map((item, index) => ({
      code: item.code, state: item.state, label: `Koşul ${index + 1}`,
    }));
    const job = meetingJob({ status: 'WAITING_APPROVAL' }, {
      allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      allowedActions: [],
      submissionReadiness: allMetReadiness,
    });
    const lifecycle = { ...baseLifecycle, submittedAt: '2026-11-05T09:00:00.000Z',
      submittedBy: { id: 's1', name: 'Ayşe Personel' } };
    const html = renderToStaticMarkup(<JobApprovalReviewPanel job={job} lifecycle={lifecycle}
      requirements={allMet as never} />);
    const host = document.createElement('div'); host.innerHTML = html;
    const disclosure = host.querySelector('details.approval-review-requirements-disclosure')!;
    expect(disclosure.hasAttribute('open')).toBe(false);
    expect(disclosure.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim())
      .toBe('3 / 3 koşul sağlandı');
    expect(disclosure.querySelectorAll('.workflow-requirement')).toHaveLength(3);
  });
});

describe('P-09.2 customer detail hierarchy', () => {
  const customer: CustomerDetail = {
    id: 'customer-1', organizationId: 'org-1', name: 'Demo Dental Klinik', customerType: 'clinic',
    taxNumber: 'AB123', phone: '+905321234567', email: 'klinik@example.com', city: 'İstanbul',
    district: 'Şişli', address: 'Örnek Sokak', assignedStaffUserId: 'staff-1',
    assignedStaffName: 'Ayşe Personel', status: 'active', version: 3,
    primaryContact: { id: 'contact-1', name: 'Dr. Ayşe', title: 'Doktor' },
    contacts: [], hasOperationHistory: true, openJobCount: 2, completedJobCount: 3,
  };
  const summary: CustomerOperationalSummary = {
    latestInteraction: { jobCardId: 'job-latest', title: 'Teslimat 1', type: 'PRODUCT_DELIVERY',
      completedAt: '2026-08-01T09:00:00.000Z', assignee: { id: 'staff-1', name: 'Ayşe Personel' } },
    nextPlannedWork: { jobCardId: 'job-next', title: 'Revizyonlu İş', type: 'GENERAL_TASK',
      status: 'REVISION_REQUESTED', scheduledAt: '2026-08-05T09:00:00.000Z',
      assignee: { id: 'staff-1', name: 'Ayşe Personel' } },
    pendingReview: { waitingApprovalCount: 1, revisionRequestedCount: 2 },
    latestMeetingOutcome: { jobCardId: 'job-meeting', meetingAt: '2026-08-02T10:00:00.000Z',
      outcome: 'POSITIVE', unsuccessfulReason: null, meetingSummary: 'Olumlu geçti', nextFollowUpAt: null },
    followUp: { jobCardId: 'job-follow', kind: 'FOLLOW_UP_JOB' },
  };

  function renderCustomer(props: Partial<Parameters<typeof CustomerDetailView>[0]> = {}) {
    return renderToStaticMarkup(<MemoryRouter><CustomerDetailView customer={customer}
      user={manager} staff={[]} pending={false} error="" notice="" editOpen
      onSave={() => {}} onCreateContact={() => {}}
      historyStatus="all" historyPage={{ items: [], total: 0, limit: 20, offset: 0 }}
      historyLoading={false} historyError="" summary={summary}
      {...props} /></MemoryRouter>);
  }

  it('leads with responsible staff, location, customer phone and primary contact link', () => {
    const html = renderCustomer();
    const host = document.createElement('div'); host.innerHTML = html;
    const identity = host.querySelector('.customer-detail-identity')!;
    expect(identity.textContent).toContain('Sorumlu personel');
    expect(identity.textContent).toContain('Ayşe Personel');
    expect(identity.textContent).toContain('Konum');
    expect(identity.textContent).toContain('İstanbul, Şişli');
    expect(identity.textContent).toContain('Müşteri telefonu');
    expect(identity.textContent).toContain(formatTrPhone(customer.phone));
    expect(identity.textContent).toContain('Birincil kişi');
    const link = identity.querySelector<HTMLAnchorElement>('a.contact-title-link')!;
    expect(link.textContent).toBe('Dr. Ayşe');
    expect(link.getAttribute('href')).toBe('/customers/customer-1/contacts/contact-1');
  });

  it('separates plan and approval from latest developments and folds general details', () => {
    const html = renderCustomer();
    const host = document.createElement('div'); host.innerHTML = html;
    const plan = host.querySelector('.customer-detail-plan')!;
    expect(plan.textContent).toContain('Plan ve onay');
    expect(plan.textContent).toContain('Sonraki planlı iş');
    expect(plan.textContent).toContain('Onay durumu');
    expect(plan.textContent).toContain('Takip bağlantısı');
    const latest = host.querySelector('.customer-detail-latest')!;
    expect(latest.textContent).toContain('Son gelişmeler');
    expect(latest.textContent).toContain('Son etkileşim');
    expect(latest.textContent).toContain('Son görüşme sonucu');

    const general = host.querySelector('details.customer-general-disclosure')!;
    expect(general.hasAttribute('open')).toBe(false);
    expect(general.querySelector('summary')?.textContent).toBe('Adres, e-posta ve vergi bilgileri');
    expect(general.textContent).toContain('AB123');
    expect(general.textContent).toContain('klinik@example.com');
    expect(general.textContent).toContain('Örnek Sokak');

    expect(html.indexOf('operational-summary')).toBeLessThan(html.indexOf('general-title'));
    expect(html.indexOf('operational-summary')).toBeLessThan(html.indexOf('detail-customer-name'));
    const adminHtml = renderCustomer({ user: admin });
    expect(adminHtml.indexOf('customer-history')).toBeLessThan(adminHtml.indexOf('customer-delete-blocked-title'));
  });

  it('distinguishes missing relation, access loss and load errors while keeping customer facts', () => {
    const missing = renderCustomer({ summary: null, summaryError: 'Bulunamadı.', summaryErrorKind: 'missing' });
    expect(missing).toContain('operasyonel özet verisi bulunmuyor');
    expect(missing).toContain('Demo Dental Klinik');
    expect(missing).toContain('İş geçmişi');
    const forbidden = renderCustomer({ summary: null, summaryError: 'Yasak.', summaryErrorKind: 'forbidden' });
    expect(forbidden).toContain('Operasyonel özeti görüntüleme yetkiniz yok.');
    expect(forbidden).toContain('Demo Dental Klinik');
    const failed = renderCustomer({ summary: null, summaryError: 'Özet yüklenemedi.', summaryErrorKind: 'error' });
    expect(failed).toContain('Özet yüklenemedi.');
    expect(failed).toContain('Demo Dental Klinik');
  });

  it('keeps missing contact and unassigned staff distinct', () => {
    const html = renderCustomer({ customer: {
      ...customer, assignedStaffName: null, primaryContact: null, contacts: [],
    } });
    const host = document.createElement('div'); host.innerHTML = html;
    const identity = host.querySelector('.customer-detail-identity')!;
    expect(identity.textContent).toContain('Atanmadı');
    expect(identity.textContent).toContain('Belirtilmedi');
    expect(identity.querySelector('a.contact-title-link')).toBeNull();
  });
});

describe('P-09.4 staff profile hierarchy', () => {
  const profile: StaffProfile = {
    id: 'profile-1', user: { id: 'staff-1', organizationId: 'org-1', name: 'Ayşe',
      email: 'staff@example.com', role: 'STAFF', mustChangePassword: false, isActive: true,
      version: 2, lastLoginAt: null, createdAt: '2026-07-12', updatedAt: '2026-07-12' },
    title: 'Saha Satış Temsilcisi', phone: '0532 555 01 03', region: 'İstanbul Anadolu',
    managerUserId: 'manager-1', managerName: 'Deniz Demir', version: 1,
    counters: { open: 1, waitingApproval: 2, revisionRequested: 3, completedThisMonth: 4, overdue: 5 },
  };

  it('starts with a readable summary and keeps the edit form in a closed disclosure', () => {
    const html = renderToStaticMarkup(<StaffProfileEditView profile={profile} managers={[]}
      onBack={() => {}} onChanged={() => {}} onOpenReport={() => {}} />);
    const host = document.createElement('div'); host.innerHTML = html;
    const summary = host.querySelector('.staff-profile-summary')!;
    expect(host.querySelector('.staff-status')?.textContent).toBe('Aktif');
    expect(summary.textContent).toContain('Saha Satış Temsilcisi');
    expect(summary.textContent).toContain('İstanbul Anadolu');
    expect(summary.textContent).toContain('Deniz Demir');
    expect(summary.textContent).toContain('0532 555 01 03');
    expect(html.indexOf('staff-profile-summary')).toBeLessThan(html.indexOf('Profili düzenle'));

    const disclosure = host.querySelector('details.staff-profile-edit-disclosure')!;
    expect(disclosure.hasAttribute('open')).toBe(false);
    expect(disclosure.querySelector('form')).not.toBeNull();
    expect(host.querySelectorAll('.form-actions')).toHaveLength(1);
    expect(host.textContent).toContain('Profili kaydet');
    expect(host.textContent).toContain('Operasyon raporunu aç');
  });

  it('shows passive status and distinguishes unassigned manager from missing fields', () => {
    const html = renderToStaticMarkup(<StaffProfileEditView
      profile={{ ...profile, user: { ...profile.user, isActive: false }, title: null,
        phone: null, region: null, managerName: null, managerUserId: null }}
      managers={[]} onBack={() => {}} onChanged={() => {}} />);
    const host = document.createElement('div'); host.innerHTML = html;
    const summary = host.querySelector('.staff-profile-summary')!;
    expect(host.querySelector('.staff-status')?.textContent).toBe('Pasif');
    const facts = Array.from(summary.querySelectorAll('.staff-profile-facts > div')).map((row) => [
      row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent,
    ]);
    expect(facts).toContainEqual(['Unvan', 'Belirtilmedi']);
    expect(facts).toContainEqual(['Yönetici', 'Atanmadı']);
    expect(facts).toContainEqual(['Bölge', 'Belirtilmedi']);
    expect(facts).toContainEqual(['Telefon', 'Belirtilmedi']);
  });

  it('keeps confidential notes closed and unrequested until management opens them', () => {
    const managerHtml = renderToStaticMarkup(<MemoryRouter><StaffProfileEditView profile={profile}
      actor={manager} managers={[]} onBack={() => {}} onChanged={() => {}} /></MemoryRouter>);
    const host = document.createElement('div'); host.innerHTML = managerHtml;
    const notes = host.querySelector('details.staff-profile-notes-disclosure')!;
    expect(notes).not.toBeNull();
    expect(notes.hasAttribute('open')).toBe(false);
    expect(notes.querySelector('summary')?.textContent).toBe('Gizli yönetim notları');
    expect(notes.querySelector('section.staff-confidential-notes')).toBeNull();
    expect(notes.textContent?.trim()).toBe('Gizli yönetim notları');

    const staffHtml = renderToStaticMarkup(<MemoryRouter><StaffProfileEditView profile={profile}
      actor={staff} managers={[]} onBack={() => {}} onChanged={() => {}} /></MemoryRouter>);
    expect(staffHtml).not.toContain('Gizli yönetim notları');
    expect(staffHtml).not.toContain('staff-confidential-notes');
    expect(staffHtml).not.toContain('confidential-note');
  });

  it('opens the edit form from the summary and keeps an unsaved draft across collapse', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(<StaffProfileEditView profile={profile} managers={[]}
        onBack={() => {}} onChanged={() => {}} />));
      const disclosure = host.querySelector<HTMLDetailsElement>('details.staff-profile-edit-disclosure')!;
      const summary = disclosure.querySelector('summary')!;
      const title = disclosure.querySelector<HTMLInputElement>('input[name="title"]')!;
      expect(disclosure.open).toBe(false);
      await act(async () => summary.click());
      expect(disclosure.open).toBe(true);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(title, 'Kıdemli Uzman');
        title.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => summary.click());
      expect(disclosure.open).toBe(false);
      await act(async () => summary.click());
      expect(disclosure.open).toBe(true);
      expect(disclosure.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Kıdemli Uzman');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});

function expectAssignee(panel: Element, name: string) {
  const copy = panel.cloneNode(true) as Element;
  const avatar = copy.querySelector('.inline-avatar[aria-hidden="true"]');
  expect(avatar).not.toBeNull();
  avatar?.remove();
  expect(copy.textContent).toContain(`Sorumlu personel: ${name}`);
}
