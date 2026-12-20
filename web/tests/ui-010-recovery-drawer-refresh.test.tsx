/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AssignmentOffer,
  JobCard,
  JobCardChangeRequest,
} from '../src/jobs/jobs-api';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FUTURE_START = '2026-11-30T10:00:00.000Z';
const FUTURE_END = '2026-11-30T11:00:00.000Z';
const PROPOSED_FUTURE_START = '2026-12-01T13:00:00.000Z';
const PROPOSED_FUTURE_END = '2026-12-01T14:00:00.000Z';

const managerUser: CurrentUser = {
  id: 'manager-1',
  organizationId: 'org-1',
  name: 'Murat Yönetici',
  email: 'manager@servora.local',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffList: StaffMember[] = [
  {
    user: {
      id: 'staff-1',
      organizationId: 'org-1',
      name: 'Ayşe Personel',
      email: 'ayse@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-1', phone: null, jobTitle: 'Satış Temsilcisi', notes: null },
  },
  {
    user: {
      id: 'staff-2',
      organizationId: 'org-1',
      name: 'Mehmet Personel',
      email: 'mehmet@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-2', phone: null, jobTitle: 'Saha Uzmanı', notes: null },
  },
  {
    user: {
      id: 'manager-1',
      organizationId: 'org-1',
      name: 'Murat Yönetici',
      email: 'manager@servora.local',
      role: 'MANAGER',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-3', phone: null, jobTitle: 'Yönetici', notes: null },
  },
];

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-11-28T07:00:00.000Z',
    acceptanceDueAt: '2026-11-28T08:00:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-11-28T07:20:00.000Z',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka randevu çakışıyor.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: PROPOSED_FUTURE_START,
    proposedScheduledEndsAt: PROPOSED_FUTURE_END,
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeChangeRequest(overrides: Partial<JobCardChangeRequest> = {}): JobCardChangeRequest {
  return {
    id: 'cr-1',
    reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Müşteri yarın öğleden sonra uygun.',
    requestedAt: '2026-11-28T08:15:00.000Z',
    requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  const status = overrides.status ?? 'NEW';
  const type = overrides.type ?? 'SALES_MEETING';
  const defaultCommands: JobCard['workflowContext']['allowedCommands'] =
    status === 'NEW'
      ? ['CANCEL']
      : status === 'ACCEPTED'
        ? ['START', 'CANCEL']
        : status === 'IN_PROGRESS'
          ? ['SUBMIT_FOR_APPROVAL', 'CANCEL']
          : [];
  return {
    id: 'job-1',
    organizationId: 'org-1',
    title: 'Diş Kliniği İlk Ziyareti',
    description: 'İmplant tanıtım ziyareti.',
    type,
    engagementKind: type === 'SALES_MEETING' ? 'SALES_MEETING' : null,
    status,
    priority: 'normal',
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Özel Dent Klinik' },
    contact: null,
    dueDate: '2026-12-05',
    scheduledAt: FUTURE_START,
    scheduledEndsAt: FUTURE_END,
    version: 3,
    followUpContext: null,
    followUpProposal: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: null,
    workflowContext: {
      ...workflowContext,
      allowedCommands: defaultCommands,
      allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
      ...(overrides.workflowContext ?? {}),
    },
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
  const eventName = element instanceof HTMLSelectElement ? 'change' : 'input';
  element.dispatchEvent(new Event(eventName, { bubbles: true }));
  if (element instanceof HTMLInputElement && (element.type === 'datetime-local' || element.type === 'date')) {
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function buttonByText(host: ParentNode, text: string): HTMLButtonElement | null {
  return Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => b.textContent?.includes(text)) ?? null;
}

describe('UI-010 ManagerRecoveryDrawer in-place refresh', () => {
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

  async function renderSection(
    job: JobCard,
    opts: {
      onRefresh?: () => Promise<boolean>;
      onUnknownOutcome?: (message: string) => void;
    } = {},
  ) {
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={opts.onRefresh ?? vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={opts.onUnknownOutcome ?? vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();
  }

  it('keeps draft and selection on newer job prop and reloads in place without closing drawer', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      version: 3,
      changeRequest: makeChangeRequest(),
    });
    const newerJob = makeJob({
      status: 'ACCEPTED',
      version: 4,
      changeRequest: makeChangeRequest(),
    });
    const onRefresh = vi.fn().mockResolvedValue(true);

    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')!.click();
    });
    await settle();

    const rejectTextarea = host.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')!;
    await act(async () => {
      setNativeValue(rejectTextarea, 'Mevcut plan korunuyor.');
    });
    await settle();

    // Newer job prop arrives while drawer is open
    await renderSection(newerJob, { onRefresh });

    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')?.checked).toBe(true);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')?.value).toBe('Mevcut plan korunuyor.');
    expect(host.querySelector('[data-recovery-preview]')).toBeNull();
    expect(host.textContent).toContain(
      'Bu iş başka bir işlemle güncellendi. Seçimleriniz korunuyor; devam etmek için en güncel bilgileri yükleyin.',
    );

    const reloadBtn = buttonByText(host, 'En güncel bilgileri yükle');
    expect(reloadBtn).not.toBeNull();
    await act(async () => {
      reloadBtn!.click();
    });
    await settle();

    // Drawer stays open, selection and note preserved, controls re-enabled, reloaded status shown
    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    const radioAfter = host.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')!;
    const noteAfter = host.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')!;
    expect(radioAfter.checked).toBe(true);
    expect(noteAfter.value).toBe('Mevcut plan korunuyor.');
    expect(radioAfter.matches(':disabled')).toBe(false);
    expect(noteAfter.matches(':disabled')).toBe(false);
    expect(host.querySelector('[data-recovery-preview="REJECT_CHANGE_REQUEST"]')).not.toBeNull();
    expect(host.textContent).toContain(
      'Güncel bilgiler yüklendi. Seçimlerinizi kontrol edip yeniden onaylayın.',
    );
  });

  it('terminal canonical status disables an already-open cancellation confirmation', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      version: 3,
      changeRequest: makeChangeRequest(),
      workflowContext: {
        ...makeJob().workflowContext,
        allowedCommands: ['CANCEL'],
      },
    });
    const terminal = {
      ...job,
      status: 'COMPLETED' as const,
      version: 4,
      changeRequest: null,
      assignmentOffer: null,
      workflowContext: { ...job.workflowContext, allowedActions: [], allowedCommands: [] },
    };
    const onRefresh = vi.fn().mockResolvedValue(true);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ code: 'VERSION_CONFLICT', error: 'stale' }, { status: 409 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CANCEL"]')!.click();
    });
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    expect(host.querySelector('.reason-dialog textarea')).not.toBeNull();
    await renderSection(terminal, { onRefresh });
    const confirm = host.querySelector<HTMLButtonElement>('.reason-dialog button[type="submit"]');
    expect(confirm?.disabled).toBe(true);
    const reason = host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea');
    if (reason) {
      await act(async () => {
        setNativeValue(reason, 'İkinci oturum tamamladı.');
      });
      await act(async () => {
        host.querySelector<HTMLFormElement>('.reason-dialog form')!.requestSubmit();
      });
      await settle();
    }
    const cancelCalls = fetchMock.mock.calls.filter(([input, init]) =>
      String(input).endsWith('/cancel') && init?.method === 'POST',
    );
    expect(cancelCalls).toHaveLength(0);
  });

  it('reloads in place after 409 VERSION_CONFLICT without auto-resending and sends new clientActionId + expectedVersion on next submit', async () => {
    const job = makeJob({
      status: 'NEW',
      version: 3,
      assignmentOffer: makeOffer(),
    });
    const newerJob = makeJob({
      status: 'NEW',
      version: 4,
      assignmentOffer: makeOffer(),
    });
    const reofferBodies: Array<Record<string, unknown>> = [];
    let attempt = 0;

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && url === '/api/job-cards/job-1/assignment-offers/reoffer') {
        attempt += 1;
        reofferBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (attempt === 1) {
          return json({ error: 'İş güncellendi.', code: 'VERSION_CONFLICT' }, 409);
        }
        return json({
          jobCardId: 'job-1',
          offerId: 'offer-2',
          acceptanceDueAt: '2026-12-01T10:00:00.000Z',
          urgentReason: null,
        });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    }));

    let refreshCalls = 0;
    const onRefresh = vi.fn(async () => {
      refreshCalls += 1;
      if (refreshCalls >= 2) {
        root.render(
          <ManagerRecoverySection
            job={newerJob}
            user={managerUser}
            onCommitted={vi.fn().mockResolvedValue(undefined)}
            onActionStart={vi.fn()}
            onRefresh={onRefresh}
            onUnknownOutcome={vi.fn()}
            onReassigned={vi.fn()}
            onChanged={vi.fn()}
            loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          />,
        );
      }
      return true;
    });

    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REOFFER"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(reofferBodies).toHaveLength(1);
    expect(reofferBodies[0]?.expectedVersion).toBe(3);

    const reloadBtn = buttonByText(host, 'En güncel bilgileri yükle');
    expect(reloadBtn).not.toBeNull();
    await act(async () => {
      reloadBtn!.click();
    });
    await settle();

    // Drawer stays open with draft and no automatic retry was sent
    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[value="REOFFER"]')?.checked).toBe(true);
    expect(reofferBodies).toHaveLength(1);

    // User submits again: new clientActionId and expectedVersion === 4
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(reofferBodies).toHaveLength(2);
    expect(reofferBodies[1]?.clientActionId).toBeTruthy();
    expect(reofferBodies[1]?.clientActionId).not.toBe(reofferBodies[0]?.clientActionId);
    expect(reofferBodies[1]?.expectedVersion).toBe(4);
  });

  it('performs three-way adoption on CORRECT: untouched title follows newer record, user description kept, same-field conflict lists Başlık', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      version: 3,
      title: 'İlk başlık',
      description: 'İlk açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });
    const v4 = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      version: 4,
      title: 'Sunucu başlığı v4',
      description: 'İlk açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });
    const v5 = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      version: 5,
      title: 'Sunucu başlığı v5',
      description: 'İlk açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });

    const onRefresh = vi.fn().mockResolvedValue(true);

    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();

    // User edits only description, leaving title untouched
    const descInput = host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!;
    await act(async () => {
      setNativeValue(descInput, 'Kullanıcı açıklaması');
    });
    await settle();

    // v4 changes title on server; reload adopts untouched title and keeps user description
    await renderSection(v4, { onRefresh });
    await act(async () => {
      buttonByText(host, 'En güncel bilgileri yükle')!.click();
    });
    await settle();

    expect(host.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Sunucu başlığı v4');
    expect(host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')?.value).toBe('Kullanıcı açıklaması');

    // Now user edits title too, while v5 also changes title -> same-field conflict
    await act(async () => {
      setNativeValue(host.querySelector<HTMLInputElement>('input[name="title"]')!, 'Kullanıcı başlığı');
    });
    await settle();

    await renderSection(v5, { onRefresh });
    await act(async () => {
      buttonByText(host, 'En güncel bilgileri yükle')!.click();
    });
    await settle();

    expect(host.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Kullanıcı başlığı');
    const conflicts = host.querySelector('[data-recovery-adopt-conflicts="true"]');
    expect(conflicts?.textContent).toContain('Başka bir oturumda da değişen alanlar (sizin değeriniz korundu):');
    expect([...conflicts!.querySelectorAll('li')].map((field) => field.textContent)).toEqual(['Başlık']);
  });

  it.each(['same', 'changed'] as const)('keeps CORRECT usable when the adopted customer is %s', async (identity) => {
    const job = makeJob({ status: 'ACCEPTED', changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }) });
    const customer = {
      id: 'cust-1',
      organizationId: 'org-1',
      name: 'Özel Dent Klinik',
      customerType: 'clinic',
      taxNumber: null,
      phone: null,
      email: null,
      city: 'İstanbul',
      district: null,
      address: null,
      assignedStaffUserId: 'staff-1',
      status: 'active',
      version: 1,
      assignedStaffName: 'Ayşe Personel',
      primaryContact: null,
      contacts: [],
      hasOperationHistory: false,
      openJobCount: 1,
      completedJobCount: 0,
    };
    const newCustomer = { ...customer, id: 'cust-2', name: 'Yeni Klinik' };
    const expectedCustomer = identity === 'changed' ? newCustomer : customer;
    const patchedBodies: unknown[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url === '/api/customers/cust-1') return json(customer);
      if (url === '/api/customers/cust-2') return json(newCustomer);
      if (url.startsWith('/api/customers?')) return json({ items: [customer], total: 1, limit: 20, offset: 0 });
      if (url === '/api/job-cards/job-1' && init?.method === 'PATCH') {
        patchedBodies.push(JSON.parse(String(init.body)));
        return json({ ...job, version: 5, title: 'Düzeltilen başlık' });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    const onRefresh = vi.fn().mockResolvedValue(true);
    const submit = () => host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]');
    await renderSection(job, { onRefresh });
    await act(async () => host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger]')!.click());
    await settle();
    await act(async () => host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click());
    await settle();
    expect(submit()?.disabled).toBe(false);
    await act(async () => setNativeValue(host.querySelector<HTMLInputElement>('input[name="title"]')!, 'Düzeltilen başlık'));

    await renderSection({
      ...job, version: 4, description: 'Başka oturumun açıklaması',
      customerId: expectedCustomer.id, customer: { id: expectedCustomer.id, name: expectedCustomer.name },
    }, { onRefresh });
    await act(async () => buttonByText(host, 'En güncel bilgileri yükle')!.click());
    await settle();

    expect(submit()?.disabled).toBe(false);
    expect(host.querySelector('.customer-search-select')?.textContent).toContain(expectedCustomer.name);
    expect(fetch.mock.calls.filter(([input]) => String(input) === '/api/customers/cust-2')).toHaveLength(
      identity === 'changed' ? 1 : 0,
    );
    expect(patchedBodies).toHaveLength(0);
    await act(async () => submit()!.click());
    await settle();
    expect(patchedBodies).toEqual([expect.objectContaining({ expectedVersion: 4, title: 'Düzeltilen başlık' })]);
  });

  it('clears selected decision without auto-selecting another and shows removed-decision text when newer record disallows it', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      version: 3,
      assignmentOffer: makeOffer(),
      changeRequest: makeChangeRequest(),
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
      },
    });
    const newerJob = makeJob({
      status: 'ACCEPTED',
      version: 4,
      assignmentOffer: makeOffer(),
      changeRequest: null,
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE'],
      },
    });
    const onRefresh = vi.fn().mockResolvedValue(true);

    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')!.click();
    });
    await settle();

    await renderSection(newerJob, { onRefresh });
    await act(async () => {
      buttonByText(host, 'En güncel bilgileri yükle')!.click();
    });
    await settle();

    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    expect(host.querySelector('input[name="manager-recovery-decision"]:checked')).toBeNull();
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
    expect(document.activeElement).toBe(
      host.querySelector('input[name="manager-recovery-decision"]:not(:disabled)'),
    );
    expect(host.textContent).toContain(
      'Seçili karar artık geçerli değil. Güncel bilgileri inceleyip kararı yeniden seçin.',
    );
  });

  it('closes drawer and calls onUnknownOutcome with no retry on ambiguous mutation outcome', async () => {
    const job = makeJob({
      status: 'NEW',
      version: 3,
      assignmentOffer: makeOffer(),
    });
    const onUnknownOutcome = vi.fn();
    let reofferCalls = 0;

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && url === '/api/job-cards/job-1/assignment-offers/reoffer') {
        reofferCalls += 1;
        throw new TypeError('Failed to fetch');
      }
      throw new Error(`Unexpected ${method} ${url}`);
    }));

    await renderSection(job, { onUnknownOutcome });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REOFFER"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();
    expect(onUnknownOutcome).toHaveBeenCalledTimes(1);
    expect(reofferCalls).toBe(1);
  });

  it('ignores onRefresh resolving after drawer closed and initializes from current job on reopen', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      version: 3,
      title: 'İlk başlık',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });
    const newerJob = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      version: 4,
      title: 'Güncel başlık',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });

    let resolveOpeningRefresh: (ok: boolean) => void = () => {};
    let useGate = true;
    const onRefresh = vi.fn(() => {
      if (useGate) {
        return new Promise<boolean>((resolve) => {
          resolveOpeningRefresh = resolve;
        });
      }
      return Promise.resolve(true);
    });

    await renderSection(job, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Close drawer while opening onRefresh is still pending
    const cancelBtn = buttonByText(host, 'Vazgeç');
    expect(cancelBtn).not.toBeNull();
    await act(async () => {
      cancelBtn!.click();
    });
    await settle();
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();

    // Late resolution must not throw or reopen
    await act(async () => {
      resolveOpeningRefresh(true);
    });
    await settle();
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();

    // Reopen with newerJob initializes from current job
    useGate = false;
    await renderSection(newerJob, { onRefresh });
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();

    expect(host.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Güncel başlık');
  });
});
