/** @vitest-environment jsdom */
import { QueryCommits } from './helpers/query-commits';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as people from '../src/services/people-api';
import * as crm from '../src/services/crm-api';
import { JobList, type JobListState } from '../src/jobs/JobList';
import { JobWorkspace } from '../src/jobs/JobWorkspace';
import type { JobCardBoard, JobCardListItem, LifecycleCommand, Paginated } from '../src/jobs/jobs-api';
import { ApiError, type CurrentUser } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staff: CurrentUser = { id: '11111111-1111-4111-8111-111111111111', organizationId: 'org-1', name: 'Ayşe Personel', email: 'ayse@example.com', role: 'STAFF', mustChangePassword: false, isActive: true, version: 1 };
const manager: CurrentUser = { ...staff, id: '22222222-2222-4222-8222-222222222222', name: 'Murat Yönetici', role: 'MANAGER' };
const admin: CurrentUser = { ...manager, id: '33333333-3333-4333-8333-333333333333', name: 'Sistem yöneticisi', role: 'ADMIN' };
const item: JobCardListItem = {
  id: 'job-1', type: 'PRODUCT_DELIVERY', status: 'WAITING_APPROVAL', version: 7,
  engagementKind: null,
  title: 'ABC Klinik teslimi', priority: 'urgent', dueDate: '2026-07-20',
  scheduledAt: null,
  createdAt: '2026-07-10T10:00:00.000Z', updatedAt: '2026-07-13T10:00:00.000Z',
  staffCompletedAt: '2026-07-12T10:00:00.000Z', customer: { id: 'customer-1', name: 'ABC Klinik' },
  contact: { id: 'contact-1', name: 'Dr. Deniz' }, assignee: { id: staff.id, name: staff.name }, deliveryItemCount: 2,
  allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
};

function listJob(overrides: Partial<JobCardListItem> = {}): JobCardListItem {
  return { ...item, ...overrides };
}

function page(items: JobCardListItem[], offset = 0, total = items.length): Paginated<JobCardListItem> {
  return { items, total, limit: 25, offset };
}

const emptyBoard: JobCardBoard = {
  columns: {
    NEW: { items: [], count: 0 }, ACCEPTED: { items: [], count: 0 },
    IN_PROGRESS: { items: [], count: 0 }, WAITING_APPROVAL: { items: [], count: 0 },
    REVISION_REQUESTED: { items: [], count: 0 },
  },
  closedCounts: { COMPLETED: 0, CANCELLED: 0 },
};

function renderList(
  state: JobListState,
  user = manager,
  hasFilters = false,
  onCommand: (intent: { name: LifecycleCommand; jobId: string; expectedVersion: number }) => void = () => {},
) {
  return renderToStaticMarkup(<MemoryRouter><JobList state={state} user={user} hasFilters={hasFilters}
    onRetry={() => {}} onOffsetChange={() => {}} onCommand={onCommand} /></MemoryRouter>);
}

function renderListJob(
  job: JobCardListItem,
  user = manager,
  onCommand: (intent: { name: LifecycleCommand; jobId: string; expectedVersion: number }) => void = () => {},
) {
  return renderList({ kind: 'ready', page: page([job]) }, user, false, onCommand);
}

describe('structured JobCard list', () => {
  it('renders explicit loading, empty-organization, no-results, error, forbidden, and retry states', () => {
    const loading = renderList({ kind: 'loading' });
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('data-servora-loading-skeleton="true"');
    expect(loading).toContain('data-job-results-state="loading"');
    expect(loading).toContain('İşler yükleniyor');
    const empty = renderList({ kind: 'ready', page: page([]) });
    expect(empty).toContain('Aktif iş yok');
    expect(empty).toContain('data-servora-empty-state="true"');
    expect(empty).toContain('data-job-results-state="empty"');
    const filtered = renderList({ kind: 'ready', page: page([]) }, manager, true);
    expect(filtered).toContain('Seçilen filtrelere uygun iş yok');
    expect(filtered).toContain('data-job-results-state="filtered-empty"');
    const retry = renderList({ kind: 'error', code: 'NETWORK_ERROR', message: 'Bağlantı kurulamadı.', retryable: true });
    expect(retry).toContain('role="alert"');
    expect(retry).toContain('Tekrar dene');
    expect(retry).toContain('data-servora-result-state="true"');
    expect(retry).toContain('data-job-results-state="error"');
    const forbidden = renderList({ kind: 'error', code: 'FORBIDDEN', message: 'Yetkiniz yok.', retryable: false });
    expect(forbidden).toContain('Bu alana erişim yetkiniz yok');
    expect(forbidden).not.toContain('Tekrar dene');
    expect(forbidden).toContain('data-job-results-state="forbidden"');
  });

  it('renders semantic operational rows, text-plus-shape status, and hides technical version', () => {
    const html = renderList({ kind: 'ready', page: page([item]) });
    expect(html).toContain('<ul'); expect(html).toContain('<article');
    for (const value of ['ABC Klinik teslimi', 'Yönetici kontrolünde', 'Acil öncelik', 'ABC Klinik', 'Dr. Deniz', 'Ayşe Personel', '20 Tem 2026', '2 ürün kalemi']) expect(html).toContain(value);
    expect(html).toContain('Müşteri'); expect(html).toContain('İlgili kişi');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('Sürüm'); expect(html).not.toContain('Kayıt sürümü');
    expect(renderList({ kind: 'ready', page: page([{ ...item, contact: null }]) })).not.toContain('İlgili kişi');
  });

  it('shows the compact workflow summary for waiting approval', () => {
    const html = renderListJob(listJob({
      status: 'WAITING_APPROVAL',
      allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
    }), manager);
    expect(html).toContain('4 / 5');
    expect(html.match(/Yönetici kontrolünde/g)).toHaveLength(1);
    expect(html).toContain('5 aşamanın 4. aşaması');
    expect(html).toContain('İşlem beklenen: Yönetici');
    expect(html).toContain('compact-workflow');
    expect(html).not.toContain('compact-workflow--attention');
  });

  it.each(['COMPLETED', 'CANCELLED', 'INVALIDATED'] as const)('keeps %s separate from active stages', (status) => {
    const html = renderListJob(listJob({ status, allowedCommands: [] }), manager);
    expect(html).not.toContain('status-chip-stage');
    expect(html).toContain('İşlem beklenmiyor');
  });

  it('marks correction attention without claiming phases are completed', () => {
    const html = renderListJob(listJob({
      status: 'REVISION_REQUESTED',
      allowedCommands: ['RESUME', 'CANCEL'],
    }), staff);
    expect(html).toContain('3 / 5');
    expect(html).toContain('Düzeltme istendi');
    expect(html).toContain('Yönetici notu mevcut');
    expect(html).toContain('compact-workflow--attention');
    expect(html).not.toContain('3 aşama tamamlandı');
    expect(html).not.toContain('İşlem beklenen:');
  });

  it('uses backend allowed commands for open-for-action controls without a detail disclosure', () => {
    const html = renderListJob(listJob({
      status: 'IN_PROGRESS',
      allowedCommands: ['CANCEL'],
    }), staff);
    expect(html).not.toContain('Kontrole göndermek için aç');
    expect(html).not.toContain('Onaya göndermek için aç');
    expect(html).not.toContain('Tüm iş detaylarını aç');
    expect(html).not.toContain('Özeti aç');
    expect(html).not.toContain('Özeti kapat');
    expect(html).toContain('href="/jobs/job-1"');
  });

  it('offers open-for-action controls only for allowed primary and labelled secondary commands', () => {
    const html = renderListJob(listJob({
      status: 'WAITING_APPROVAL',
      allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
    }), manager);
    expect(html).toContain('Yönetici kontrolünü aç');
    expect(html).not.toContain('Düzeltme kararını aç');
    expect(html).not.toContain('Onaylamak için aç');
    expect(html).not.toContain('Düzeltme istemek için aç');
    expect(html).not.toContain('Kontrolden geri çek');
    expect(html).not.toContain('Özeti aç');
    expect(html).not.toContain('Tüm iş detaylarını aç');
    expect(html).toContain('data-job-command="APPROVE"');
    expect(html).toContain('data-job-command-priority="primary"');
    expect(html).not.toContain('data-job-command="REQUEST_REVISION"');
    expect(html).toMatch(/class="[^"]*primary-button[^"]*"[^>]*data-job-command="APPROVE"/);

    const revisionOnlyHtml = renderListJob(listJob({
      status: 'WAITING_APPROVAL',
      allowedCommands: ['REQUEST_REVISION', 'CANCEL'],
    }), manager);
    expect(revisionOnlyHtml).toContain('Düzeltme kararını aç');
    expect(revisionOnlyHtml).toContain('data-job-command="REQUEST_REVISION"');
    expect(revisionOnlyHtml).toContain('data-job-command-priority="secondary"');
    expect(revisionOnlyHtml).toMatch(/class="[^"]*secondary-button[^"]*"[^>]*data-job-command="REQUEST_REVISION"/);
  });

  it('offers ACCEPT_ASSIGNMENT quick action only to assigned Staff on NEW rows', () => {
    const staffHtml = renderListJob(listJob({
      status: 'NEW',
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
    }), staff);
    expect(staffHtml).toContain('Kabul etmek için aç');
    expect(staffHtml).toContain('data-job-command="ACCEPT_ASSIGNMENT"');
    expect(staffHtml).toContain('data-job-command-priority="primary"');
    expect(staffHtml).toMatch(/class="[^"]*primary-button[^"]*"[^>]*data-job-command="ACCEPT_ASSIGNMENT"/);

    const managerHtml = renderListJob(listJob({
      status: 'NEW',
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['CANCEL'],
    }), manager);
    expect(managerHtml).not.toContain('Kabul etmek için aç');
    expect(managerHtml).not.toContain('data-job-command="ACCEPT_ASSIGNMENT"');
  });

  it.each([
    ['ADMIN', admin],
    ['MANAGER', manager],
    ['unassigned STAFF', { ...staff, id: '44444444-4444-4444-8444-444444444444' }],
  ] as const)('does not render START for %s on an ACCEPTED row', (_label, user) => {
    const html = renderListJob(listJob({
      status: 'ACCEPTED',
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['START', 'CANCEL'],
    }), user);

    expect(html).not.toContain('data-job-command="START"');
  });

  it('keeps START visible for the assigned eligible STAFF on an ACCEPTED row', () => {
    const html = renderListJob(listJob({
      status: 'ACCEPTED',
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['START', 'CANCEL'],
    }), staff);

    expect(html).toContain('data-job-command="START"');
  });

  it('keeps invalid-schedule START navigation intact and shows a plan-incomplete signal', () => {
    const html = renderListJob(listJob({
      status: 'ACCEPTED',
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      scheduledAt: '2026-09-09T09:00:00.000Z',
      scheduledEndsAt: null,
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['START', 'CANCEL'],
    }), staff);

    // Navigation-only: the START button remains enabled (no disabled state),
    // and the row carries the plan-incomplete signal next to the schedule.
    expect(html).not.toMatch(/data-job-command="START"[^>]*disabled/);
    expect(html).toContain('Bitiş saati eksik');
    expect(html).toContain('data-job-command="START"');
  });

  it('signals missing planning without disabling navigation when SM has no schedule', () => {
    const html = renderListJob(listJob({
      status: 'ACCEPTED',
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      scheduledAt: null,
      scheduledEndsAt: null,
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['START', 'CANCEL'],
    }), staff);

    expect(html).not.toMatch(/data-job-command="START"[^>]*disabled/);
    expect(html).toContain('Planlanmadı');
  });

  it('never signals planning state on GENERAL_TASK rows', () => {
    const html = renderListJob(listJob({
      status: 'ACCEPTED',
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
      assignee: { id: staff.id, name: staff.name },
      allowedCommands: ['START', 'CANCEL'],
    }), staff);

    expect(html).not.toContain('Planlanmadı');
    expect(html).not.toContain('Bitiş saati eksik');
  });

  it('keeps scannable information order: title, type, customer, then metadata and actions', () => {
    const html = renderListJob(listJob({
      status: 'WAITING_APPROVAL',
      allowedCommands: ['APPROVE', 'REQUEST_REVISION'],
    }), manager);
    const titleAt = html.indexOf('ABC Klinik teslimi');
    const typeAt = html.indexOf('Ürün teslimi');
    const customerAt = html.indexOf('<dt>Müşteri</dt>');
    const signalsAt = html.indexOf('data-job-row-signals="true"');
    const commandsAt = html.indexOf('data-job-row-commands="true"');
    expect(titleAt).toBeGreaterThan(-1);
    expect(typeAt).toBeGreaterThan(titleAt);
    const countAt = html.indexOf('2 ürün kalemi');
    expect(countAt).toBeGreaterThan(typeAt);
    expect(customerAt).toBeGreaterThan(countAt);
    expect(signalsAt).toBeGreaterThan(customerAt);
    expect(commandsAt).toBeGreaterThan(signalsAt);
    expect(html).toContain('data-job-list-card="true"');
    expect(html).not.toContain('box-shadow');
  });

  it('does not fabricate delivery facts for General Task rows', () => {
    const html = renderList({ kind: 'ready', page: page([{
      ...item, type: 'GENERAL_TASK', title: 'Teklif dönüşünü takip et', deliveryItemCount: 0,
      engagementKind: null,
    }]) });

    expect(html).not.toContain('<dt>Teslim</dt>');
    expect(html).not.toContain('0 ürün kalemi');
  });

  it('labels Sales Meeting rows with planned day and no delivery fact', () => {
    const html = renderList({ kind: 'ready', page: page([{
      ...item, type: 'SALES_MEETING', title: 'İmplant görüşmesi', deliveryItemCount: 0,
      engagementKind: 'SALES_MEETING',
    }]) });
    expect(html).toContain('Satış görüşmesi'); expect(html).toContain('Planlanan görüşme günü');
    expect(html).not.toContain('ürün kalemi');
  });

  it('prefers scheduledAt over dueDate on list cards', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'));
    try {
      const html = renderList({ kind: 'ready', page: page([{
        ...item,
        scheduledAt: '2026-07-21T09:30:00.000Z',
        dueDate: '2026-07-25',
      }]) });
      expect(html).toContain('Planlanan teslim');
      expect(html).toContain('dateTime="2026-07-21T09:30:00.000Z"');
      expect(html).not.toContain('<dt>Termin</dt>');
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders the server page range and explicit previous/next actions', () => {
    const html = renderList({ kind: 'ready', page: page([item], 25, 80) });
    expect(html).toContain('Sayfa 2 / 4 · Toplam 80 iş');
    expect(html).toContain('Önceki sayfa');
    expect(html).toContain('Sonraki sayfa');
  });

});

function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function change(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('routed JobCard workspace', () => {
  let container: HTMLDivElement; let root: Root;
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 64rem'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['', '?q=Yeni'], ['', '?offset=25'], ['?view=board', '?q=Yeni&view=board'],
  ])('never commits previous jobs when moving from %s to %s', async (initial, search) => {
    const pending = new Promise(() => {});
    const load = vi.fn().mockResolvedValueOnce(page([item], 0, 26)).mockReturnValue(pending);
    const loadBoard = vi.fn().mockResolvedValueOnce({ ...emptyBoard, columns: {
      ...emptyBoard.columns, WAITING_APPROVAL: { items: [item], count: 1 },
    } }).mockReturnValue(pending);
    const stale: boolean[] = [];
    const router = createMemoryRouter([{ path: '/jobs', element:
      <QueryCommits sample={current => {
        if (current === search) stale.push(!!container.textContent?.includes(item.title));
      }}>
        <JobWorkspace user={manager} load={load} loadBoard={loadBoard} />
      </QueryCommits> }], { initialEntries: ['/jobs' + initial] });
    await act(async () => root.render(<RouterProvider router={router} />));
    expect(container.textContent).toContain(item.title);
    await act(async () => { await router.navigate('/jobs' + search); });
    expect(stale.length).toBeGreaterThan(0);
    expect(stale).not.toContain(true);
  });

  it('ignores an old 401 but revalidates a current 401 on the board', async () => {
    const onRevalidate = vi.fn();
    let rejectOld!: (reason: ApiError) => void;
    const load = vi.fn().mockReturnValueOnce(new Promise((_, reject) => { rejectOld = reject; }))
      .mockResolvedValue(page([item]));
    const expired = new ApiError(401, 'FORBIDDEN', 'private');
    const loadBoard = vi.fn().mockRejectedValue(expired);
    const router = createMemoryRouter([{ path: '/jobs', element:
      <JobWorkspace user={manager} onRevalidate={onRevalidate} load={load} loadBoard={loadBoard} /> }],
    { initialEntries: ['/jobs'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await router.navigate('/jobs?q=Yeni'); });
    await act(async () => rejectOld(expired));
    expect(container.textContent).toContain(item.title);
    expect(onRevalidate).not.toHaveBeenCalled();
    await act(async () => { await router.navigate('/jobs?view=board'); });
    expect(onRevalidate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Oturum doğrulanamadı');
    expect(container.textContent).not.toContain(item.title);
  });

  async function mount(initialEntry: string, load: Parameters<typeof JobWorkspace>[0]['load'], user = manager,
    loadBoard?: Parameters<typeof JobWorkspace>[0]['loadBoard']) {
    const router = createMemoryRouter([{ path: '/jobs', element: <JobWorkspace user={user} load={load} loadBoard={loadBoard} /> }], { initialEntries: [initialEntry] });
    await act(async () => root.render(<RouterProvider router={router} />));
    return router;
  }

  it.each([
    ['?followUp=only', 'Planlanmış takip işi yok'],
    ['?status=WAITING_APPROVAL', 'Onay bekleyen iş yok'],
    ['?priority=high', 'Seçilen filtrelere uygun iş yok'],
    ['?status=REVISION_REQUESTED', 'Düzeltme istenen iş yok'],
    ['?overdue=true', 'Geciken işiniz yok'],
  ])('names the applied scope %s', async (search, expected) => {
    await mount('/jobs' + search, vi.fn().mockResolvedValue(page([])), staff);
    expect(container.querySelector('.servora-empty-state h2')?.textContent).toBe(expected);
  });

  it('uses applied text, opens filters and clears both applied and pending search without re-applying', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([]));
      const router = await mount('/jobs?q=Titanyum&priority=high', load, staff);
      const input = container.querySelector<HTMLInputElement>('#job-search')!;
      await act(async () => change(input, 'Seramik'));
      expect(container.querySelector('.servora-empty-state h2')?.textContent).toBe('“Titanyum” için sonuç yok');
      await act(async () => container.querySelector<HTMLButtonElement>('.empty-list-actions .primary-button')!.click());
      expect(container.querySelector('.job-more-filters')?.getAttribute('aria-expanded')).toBe('true');
      await act(async () => container.querySelector<HTMLButtonElement>('.empty-list-actions .secondary-button')!.click());
      expect(router.state.location.search).toBe('?priority=high');
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);
      const callsAfterClear = load.mock.calls.length;
      await act(async () => vi.advanceTimersByTimeAsync(400));
      expect(router.state.location.search).toBe('?priority=high');
      expect(input.value).toBe('');
      expect(load).toHaveBeenCalledTimes(callsAfterClear);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops previous rows, counts, drafts and retry on access loss, even with a nonstandard code', async () => {
    const load = vi.fn().mockResolvedValueOnce(page([item]))
      .mockRejectedValueOnce(new ApiError(403, 'DENIED', 'private', true));
    const router = await mount('/jobs', load, staff);
    expect(container.querySelector('.job-list-card')).not.toBeNull();
    await act(async () => { await router.navigate('/jobs?q=private'); });
    expect(container.textContent).toContain('Bu alana erişim yetkiniz yok');
    expect(container.textContent).not.toContain('private');
    expect(container.textContent).not.toContain('Tekrar dene');
    expect(container.querySelector('.job-list-card, #job-search, .servora-pagination')).toBeNull();
  });

  it('retains the same page and draft on manual retry and ignores a superseded read', async () => {
    const old = deferred<Paginated<JobCardListItem>>();
    const load = vi.fn().mockReturnValueOnce(old.promise)
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'offline', true))
      .mockResolvedValueOnce(page([item], 25, 26));
    const router = await mount('/jobs', load, staff);
    await act(async () => { await router.navigate('/jobs?q=Titanyum&offset=25'); });
    const input = container.querySelector<HTMLInputElement>('#job-search')!;
    await act(async () => change(input, 'Seramik'));
    await act(async () => container.querySelector<HTMLButtonElement>('.servora-result-state button')!.click());
    expect(load).toHaveBeenCalledTimes(3);
    expect(load.mock.calls[2]).toEqual(load.mock.calls[1]);
    await act(async () => old.resolve(page([])));
    expect(container.querySelector('.job-list-card')).not.toBeNull();
    expect(input.value).toBe('Seramik');
  });

  it('initializes exact labelled filters from URL and requests the canonical server page', async () => {
    const assignedTo = '33333333-3333-4333-8333-333333333333';
    const customerId = '44444444-4444-4444-8444-444444444444';
    const load = vi.fn().mockResolvedValue(page([item], 25, 80));
    const router = await mount(`/jobs?q=klinik&status=WAITING_APPROVAL&type=PRODUCT_DELIVERY&assignedTo=${assignedTo}&customerId=${customerId}&priority=urgent&dueAfter=2026-07-01&dueBefore=2026-07-31&offset=25`, load);
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledWith({ q: 'klinik', status: 'WAITING_APPROVAL', type: 'PRODUCT_DELIVERY', assignedTo, customerId, priority: 'urgent', dueAfter: '2026-07-01', dueBefore: '2026-07-31', limit: 25, offset: 25 });
    const replacement = '55555555-5555-4555-8555-555555555555';
    const staffRead = vi.spyOn(people, 'listStaff').mockResolvedValue([
      { user: { ...staff, id: assignedTo, name: 'Aslı' } },
      { user: { ...staff, id: replacement, name: 'Ayşe' } },
    ] as people.StaffProfile[]);
    vi.spyOn(crm, 'getCustomer').mockResolvedValue({ id: customerId, name: 'Ege Klinik' } as crm.CustomerDetail);
    vi.spyOn(crm, 'listCustomers').mockResolvedValue({ items: [], total: 0, offset: 0, limit: 20 });
    await act(async () => container.querySelector<HTMLButtonElement>('.job-more-filters')!.click());
    expect(staffRead).toHaveBeenCalledExactlyOnceWith('active');
    expect(container.textContent).toContain('Aslı');
    expect(container.textContent).toContain('Ege Klinik');
    for (const id of ['job-search', 'job-status', 'job-priority', 'job-type', 'job-assignee', 'job-customer', 'job-due-after', 'job-due-before']) {
      expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull();
    }
    expect(container.textContent).toContain('En uzun süredir onay bekleyen işler önce gösterilir.');
    const assignee = container.querySelector<HTMLInputElement>('#job-assignee')!;
    await act(async () => change(assignee, 'ayşe'));
    expect(router.state.location.search).toContain(`assignedTo=${assignedTo}`);
    const option = Array.from(document.querySelectorAll<HTMLElement>('.ant-select-item-option'))
      .find(node => node.textContent?.includes('Ayşe'))!;
    await act(async () => option.click());
    expect(router.state.location.search).toContain(`assignedTo=${assignedTo}`);
    await act(async () => assignee.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(router.state.location.search).toContain(`assignedTo=${replacement}`);
    expect(router.state.location.search).not.toContain('offset=25');
  });

  it('keeps newer typing when the cleared search arrives late', async () => {
    const gate = deferred<null>();
    const clear = vi.fn(() => gate.promise);
    const load = vi.fn().mockResolvedValue(page([]));
    const router = createMemoryRouter([{
      path: '/jobs',
      hydrateFallbackElement: <></>,
      loader: ({ request }) => new URL(request.url).search ? null : clear(),
      element: <JobWorkspace user={manager} load={load} />,
    }], { initialEntries: ['/jobs?q=Eski'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    const search = container.querySelector<HTMLInputElement>('#job-search')!;
    await act(async () => container.querySelector<HTMLButtonElement>('.job-filter-search .list-search-field button')!.click());
    expect(router.state.navigation.state).toBe('loading');
    await act(async () => new Promise(resolve => setTimeout(resolve, 0)));
    expect(clear).toHaveBeenCalledTimes(1);
    await act(async () => change(search, 'Yeni '));
    await act(async () => gate.resolve(null));
    expect(router.state.location.search).toBe('');
    expect(search.value).toBe('Yeni ');
    await act(async () => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(router.state.location.search).toBe('?q=Yeni');
  });

  it.each(['/jobs', '/jobs?view=board'])('does not navigate on a repeated mobile view choice at %s', async path => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(),
    })));
    const router = await mount(path, vi.fn().mockResolvedValue(page([])), manager, vi.fn().mockResolvedValue(emptyBoard));
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Filtreler"]')!.click());
    const key = router.state.location.key;
    await act(async () => container.querySelector<HTMLButtonElement>('.job-view-switcher-option[aria-pressed="true"]')!.click());
    expect(router.state.location.key).toBe(key);
  });

  it('replaces live edits without losing word separators or explicit filter history', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([]));
      const router = await mount('/jobs?q=Eski&status=closed', load);
      await act(async () => change(container.querySelector<HTMLSelectElement>('#job-status')!, 'active'));
      expect(router.state.historyAction).toBe('PUSH');
      const search = container.querySelector<HTMLInputElement>('#job-search')!;
      await act(async () => change(search, 'diş '));
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'diş' }));
      expect(search.value).toBe('diş ');
      await act(async () => change(search, search.value + 'seti'));
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'diş seti' }));
      await act(async () => router.navigate(-1));
      expect(search.value).toBe('Eski');
      expect(router.state.location.search).toBe('?q=Eski&status=closed');
      await act(async () => router.navigate(1));
      expect(search.value).toBe('diş seti');
      const key = router.state.location.key;
      await act(async () => search.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
      expect(router.state.location.key).toBe(key);
      await act(async () => container.querySelector<HTMLButtonElement>('.job-filter-search .list-search-field button')!.click());
      expect(router.state.historyAction).toBe('REPLACE');
      expect(router.state.location.search).toBe('');
      await act(async () => router.navigate(-1));
      expect(router.state.location.search).toBe('?q=Eski&status=closed');
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes a pending board search once and restores the list and board through history', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([]));
      const loadBoard = vi.fn().mockResolvedValue(emptyBoard);
      const router = await mount('/jobs?q=Eski&priority=high&offset=25', load, manager, loadBoard);
      const search = container.querySelector<HTMLInputElement>('#job-search')!;
      expect(search.value).toBe('Eski');
      await act(async () => change(container.querySelector<HTMLSelectElement>('#job-view')!, 'board'));
      expect(router.state.historyAction).toBe('PUSH');
      expect(router.state.location.search).not.toContain('offset');
      const priority = container.querySelector<HTMLSelectElement>('#job-priority')!;
      await act(async () => change(priority, 'urgent'));
      loadBoard.mockClear();
      await act(async () => change(search, 'Yeni'));
      const enter = () => act(async () => {
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      await enter();
      expect(router.state.historyAction).toBe('REPLACE');
      const key = router.state.location.key;
      await enter();
      await act(async () => vi.advanceTimersByTimeAsync(400));
      expect(router.state.location.key).toBe(key);
      expect(loadBoard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ q: 'Yeni', priority: 'high' }));
      expect(priority.value).toBe('urgent');
      await act(async () => change(container.querySelector<HTMLSelectElement>('#job-view')!, 'list'));
      expect(router.state.historyAction).toBe('PUSH');
      const list = router.state.location.search;
      expect(list).toBe('?q=Yeni&priority=high');
      await act(async () => router.navigate(-1));
      expect(router.state.location.search).toBe(list + '&view=board');
      await act(async () => router.navigate(1));
      expect(router.state.location.search).toBe(list);
      expect(search.value).toBe('Yeni');
    } finally { vi.useRealTimers(); }
  });

  it('searches while typing without submitting advanced drafts or losing applied filters', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([item], 25, 80));
      const router = await mount('/jobs?priority=high&offset=25', load);
      const search = container.querySelector<HTMLInputElement>('#job-search')!;
      const priority = container.querySelector<HTMLSelectElement>('#job-priority')!;
      await act(async () => change(priority, 'urgent'));
      await act(async () => change(search, 'İş'));
      await act(async () => vi.advanceTimersByTimeAsync(220));
      await act(async () => change(search, 'İş kartı'));
      await act(async () => vi.advanceTimersByTimeAsync(299));
      expect(load).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(load).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'İş kartı', priority: 'high' }));
      expect(priority.value).toBe('urgent');
      expect(router.state.location.search).not.toContain('offset');
      expect(router.state.historyAction).toBe('REPLACE');
      await act(async () => change(search, 'Geçici'));
      await act(async () => router.navigate('/jobs?q=Başka'));
      await act(async () => vi.advanceTimersByTimeAsync(400));
      expect(search.value).toBe('Başka');
      expect(load).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('trims submitted search, resets offset, and writes quick views as canonical URLs', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?q=eski&offset=25', load); await act(async () => { await Promise.resolve(); });
    const search = container.querySelector<HTMLInputElement>('#job-search')!;
    await act(async () => change(search, '  klinik  '));
    await act(async () => search.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(router.state.location.search).toBe('?q=klinik');
    const approval = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'Onay kuyruğu')!;
    await act(async () => approval.click());
    expect(router.state.location.search).toBe('?q=klinik&status=WAITING_APPROVAL');
    const revision = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'Düzeltme istenenler')!;
    await act(async () => revision.click());
    expect(router.state.location.search).toBe('?q=klinik&status=REVISION_REQUESTED');
    const active = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'Aktif işler')!;
    await act(async () => active.click());
    expect(router.state.location.search).toBe('?q=klinik');
    const closed = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'Biten işler')!;
    await act(async () => closed.click());
    expect(router.state.location.search).toBe('?q=klinik&status=closed');
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'closed', limit: 25 }));
  });

  it('renders Biten işler after the existing quick views and resets list pagination', async () => {
    const load = vi.fn().mockResolvedValue(page([item], 25, 80));
    await mount('/jobs?q=klinik&status=closed&priority=high&offset=25', load);
    await act(async () => { await Promise.resolve(); });
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'));
    expect(links.map((link) => link.textContent)).toEqual([
      'Aktif işler', 'Takip işleri', 'Onay kuyruğu', 'Düzeltme istenenler', 'Biten işler', 'Geciken',
    ]);
    const closed = links[4]!;
    expect(closed.getAttribute('href')).toBe('/jobs?q=klinik&status=closed&priority=high');
    expect(closed.getAttribute('aria-current')).toBe('page');
    expect(closed.getAttribute('data-state')).toBe('current');
    expect(links.filter((link) => link !== closed)
      .every((link) => link.getAttribute('data-state') === 'idle')).toBe(true);
  });

  it('renders INVALIDATED as an explicit list-only status without a current quick view', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?status=INVALIDATED', load, manager);
    await act(async () => { await Promise.resolve(); });

    const current = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current).toEqual([]);
    expect(container.querySelector('[data-job-view-list-only]')?.textContent)
      .toBe('Görünüm: Liste · Yalnızca liste');
    expect(container.querySelector<HTMLSelectElement>('#job-status')?.value).toBe('INVALIDATED');
    expect(load).toHaveBeenLastCalledWith({ status: 'INVALIDATED', limit: 25, offset: 0 });
  });

  it('shows Biten işler to Staff without exposing the approval queue', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs', load, staff); await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Biten işler');
    expect(container.textContent).not.toContain('Onay kuyruğu');
  });

  it('wraps the quick-view strip in an overflow-affordance shell', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs', load, manager);
    await act(async () => { await Promise.resolve(); });
    const shell = container.querySelector('.job-quick-views-shell');
    expect(shell).not.toBeNull();
    expect(shell?.querySelector('[data-job-quick-views="true"]')).not.toBeNull();
    // jsdom reports zero box widths, so the strip cannot overflow here; the
    // rendered affordance itself is verified in Chromium (jobs-control-surface).
    expect(shell?.getAttribute('data-quick-views-overflow')).toBe('false');
  });

  it('renders the Geciken quick view with the server-owned overdue=true query', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs', load, manager); await act(async () => { await Promise.resolve(); });
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'));
    expect(links.map((link) => link.textContent)).toEqual([
      'Aktif işler', 'Takip işleri', 'Onay kuyruğu', 'Düzeltme istenenler', 'Biten işler', 'Geciken',
    ]);
    const overdue = links.at(-1)!;
    expect(overdue.getAttribute('href')).toBe('/jobs?overdue=true');
    expect(overdue.getAttribute('aria-current')).toBeNull();
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 25 }));
  });

  it('shows Geciken to Staff too without the approval queue', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs', load, staff); await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Geciken');
    expect(container.textContent).not.toContain('Onay kuyruğu');
  });

  it('marks Geciken selected for the overdue query state', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?overdue=true', load, manager);
    await act(async () => { await Promise.resolve(); });
    const overdue = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Geciken')!;
    expect(overdue.getAttribute('aria-current')).toBe('page');
    expect(overdue.getAttribute('data-state')).toBe('current');
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ overdue: true, limit: 25 }));
  });

  it('leaves Geciken unselected for a manual date-range filter', async () => {
    const plain = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?status=active&dueBefore=2026-07-31', plain, manager);
    await act(async () => { await Promise.resolve(); });
    const manual = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Geciken')!;
    expect(manual.getAttribute('data-state')).toBe('idle');
    expect(Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Aktif işler')?.getAttribute('aria-current')).toBe('page');
  });

  it('canonicalizes an overdue board URL to the overdue list and never loads the board', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const loadBoard = vi.fn();
    const router = createMemoryRouter([{
      path: '/jobs', element: <JobWorkspace user={manager} load={load} loadBoard={loadBoard} />,
    }], { initialEntries: ['/jobs?overdue=true&view=board&status=closed&dueBefore=2026-08-01'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toBe('?overdue=true');
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ overdue: true, limit: 25 }));
    expect(loadBoard).not.toHaveBeenCalled();
  });

  it('keeps a non-interactive list-only mode slot in the overdue view', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?overdue=true', load, manager);
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('[data-job-view-switcher]')).toBeNull();
    expect(container.querySelector('#job-view')).toBeNull();
    expect(container.querySelector('[data-job-view-list-only]')?.textContent)
      .toBe('Görünüm: Liste · Yalnızca liste');
  });

  it('distinguishes overdue membership from a filtered result', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?overdue=true', load, manager);
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Geciken iş yok');
    expect(container.textContent).toContain('Aktif işleri göster');
    expect(container.querySelector('[data-job-results-state="empty"]')).not.toBeNull();
  });

  it('removes overdue when switching to another quick view', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?overdue=true', load, manager);
    await act(async () => { await Promise.resolve(); });
    const active = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Aktif işler')!;
    await act(async () => active.click());
    expect(router.state.location.search).toBe('');
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 25 }));
  });

  it('canonicalizes a closed board URL and loads only the terminal list', async () => {
    const load = vi.fn().mockResolvedValue(page([item], 25, 80));
    const loadBoard = vi.fn();
    const router = createMemoryRouter([{
      path: '/jobs', element: <JobWorkspace user={manager} load={load} loadBoard={loadBoard} />,
    }], { initialEntries: ['/jobs?q=klinik&status=closed&view=board&offset=25'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toBe('?q=klinik&status=closed&offset=25');
    expect(load).toHaveBeenCalledWith(expect.objectContaining({
      q: 'klinik', status: 'closed', offset: 25, limit: 25,
    }));
    expect(loadBoard).not.toHaveBeenCalled();
  });

  it('ignores stale list responses while keeping URL-owned controls mounted', async () => {
    const initial = deferred<Paginated<JobCardListItem>>(); const latest = deferred<Paginated<JobCardListItem>>();
    const load = vi.fn().mockReturnValueOnce(initial.promise).mockReturnValueOnce(latest.promise);
    const router = await mount('/jobs', load);
    const status = container.querySelector<HTMLSelectElement>('#job-status')!;
    await act(async () => change(status, 'closed'));
    expect(router.state.location.search).toBe('?status=closed');
    await act(async () => latest.resolve(page([{ ...item, id: 'latest', title: 'Güncel iş' }])));
    await act(async () => initial.resolve(page([{ ...item, id: 'stale', title: 'Eski iş' }])));
    expect(container.textContent).toContain('Güncel iş'); expect(container.textContent).not.toContain('Eski iş');
    expect(container.querySelector('#job-status')).toBe(status);
  });

  it('restores URL filters through browser history', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?status=closed', load); await act(async () => { await Promise.resolve(); });
    await act(async () => change(container.querySelector<HTMLSelectElement>('#job-status')!, 'active'));
    expect(router.state.location.search).toBe('');
    await act(async () => { await router.navigate(-1); });
    expect(router.state.location.search).toBe('?status=closed');
    expect(container.querySelector<HTMLSelectElement>('#job-status')!.value).toBe('closed');
  });

  it('replaces non-canonical initial and history URLs while preserving valid allowed state', async () => {
    const customerId = '44444444-4444-4444-8444-444444444444';
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount(`/jobs?unknown=x&status=active&view=list&offset=0&q=bir&q=iki&priority=urgent&customerId=${customerId}`, load);
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toBe(`?customerId=${customerId}&priority=urgent`);
    expect(router.state.historyAction).toBe('REPLACE');
    expect(load).toHaveBeenLastCalledWith({ status: 'active', customerId, priority: 'urgent', limit: 25, offset: 0 });

    await act(async () => { await router.navigate('/jobs?status=closed'); });
    await act(async () => { await router.navigate('/jobs?unknown=x&status=active&q=bir&q=iki'); });
    expect(router.state.location.search).toBe('');
    expect(router.state.historyAction).toBe('REPLACE');
    await act(async () => { await router.navigate(-1); });
    expect(router.state.location.search).toBe('?status=closed');
    await act(async () => { await router.navigate(1); });
    expect(router.state.location.search).toBe('');
  });

  it('preserves unavailable legacy IDs without exposing them or applying unselected text', async () => {
    const original = '33333333-3333-4333-8333-333333333333';
    const other = '55555555-5555-4555-8555-555555555555';
    vi.spyOn(people, 'listStaff').mockResolvedValue([]);
    vi.spyOn(crm, 'listCustomers').mockResolvedValue({ items: [], total: 0, offset: 0, limit: 20 });
    vi.spyOn(crm, 'getCustomer').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'missing'));
    const router = await mount(`/jobs?assignedTo=${original}&customerId=${other}`, vi.fn().mockResolvedValue(page([])));
    await act(async () => container.querySelector<HTMLButtonElement>('.job-more-filters')!.click());
    const form = container.querySelector<HTMLFormElement>('form.job-filters')!;
    expect(form.textContent).toContain('Seçili personel listede yok');
    expect(form.textContent).toContain('Seçili müşteri bulunamadı');
    expect(form.textContent).not.toContain(original);
    expect(form.textContent).not.toContain(other);
    await act(async () => change(form.querySelector<HTMLInputElement>('#job-assignee')!, 'not-a-uuid'));
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(router.state.location.search).toBe(`?assignedTo=${original}&customerId=${other}`);
    await act(async () => router.navigate('/jobs?assignedTo=bad&customerId=bad'));
    expect(router.state.location.search).toBe('');
    await act(async () => router.navigate(-1));
    expect(router.state.location.search).toBe(`?assignedTo=${original}&customerId=${other}`);
  });

  it('replaces an out-of-range empty page with the last valid offset before rendering results', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(page([], 50, 50))
      .mockResolvedValueOnce(page([item], 25, 50));
    const router = await mount('/jobs?offset=50', load);
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toBe('?offset=25');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(container.textContent).toContain('Sayfa 2 / 2 · Toplam 50 iş');
    expect(container.textContent).not.toContain('76–50');
    expect(container.textContent).not.toContain('Aktif iş yok');
    expect(container.textContent).not.toContain('Seçilen filtrelere uygun iş yok');
    expect(load).toHaveBeenNthCalledWith(2, { status: 'active', limit: 25, offset: 25 });
  });

  it.each([
    ['/jobs?offset=25', '', 'Aktif iş yok', 'Seçilen filtrelere uygun iş yok'],
    ['/jobs?q=klinik&offset=25', '?q=klinik', '“klinik” için sonuç yok', 'Aktif iş yok'],
  ])('removes a positive offset before rendering an empty total for %s', async (initialEntry, expectedSearch, expectedEmpty, unexpectedEmpty) => {
    const initial = deferred<Paginated<JobCardListItem>>();
    const corrected = deferred<Paginated<JobCardListItem>>();
    const load = vi.fn().mockReturnValueOnce(initial.promise).mockReturnValueOnce(corrected.promise);
    const router = await mount(initialEntry, load);

    await act(async () => initial.resolve(page([], 25, 0)));
    expect(router.state.location.search).toBe(expectedSearch);
    expect(router.state.historyAction).toBe('REPLACE');
    expect(container.textContent).not.toContain('Aktif iş yok');
    expect(container.textContent).not.toContain('Seçilen filtrelere uygun iş yok');

    await act(async () => corrected.resolve(page([], 0, 0)));
    expect(container.textContent).toContain(expectedEmpty);
    expect(container.textContent).not.toContain(unexpectedEmpty);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('loads the compact PR B board without issuing a list request', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    const load = vi.fn().mockResolvedValue(page([]));
    const board: JobCardBoard = {
      columns: {
        NEW: { items: [], count: 0 },
        ACCEPTED: { items: [], count: 0 },
        IN_PROGRESS: { items: [], count: 0 },
        WAITING_APPROVAL: { items: [item], count: 1 },
        REVISION_REQUESTED: { items: [], count: 0 },
      },
      closedCounts: { COMPLETED: 0, CANCELLED: 0 },
    };
    const loadBoard = vi.fn().mockResolvedValue(board);
    await mount('/jobs?view=board', load, manager, loadBoard);
    await act(async () => { await Promise.resolve(); });
    expect(load).not.toHaveBeenCalled();
    expect(loadBoard).toHaveBeenCalledWith({});
    expect(container.querySelector('[data-workflow-lane]')?.getAttribute('data-workflow-lane'))
      .toBe('WAITING_APPROVAL');
    expect(container.textContent).toContain('ABC Klinik teslimi');
  });

  it('opens detail from the title link without a summary disclosure and emits only permitted commands', async () => {
    const command = vi.fn();
    const load = vi.fn().mockResolvedValue(page([{
      ...item,
      status: 'IN_PROGRESS',
      allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
    }]));
    const router = createMemoryRouter([{ path: '/jobs', element: <JobWorkspace user={staff} load={load} onCommand={command} /> }], { initialEntries: ['/jobs'] });
    await act(async () => root.render(<RouterProvider router={router} />)); await act(async () => { await Promise.resolve(); });

    const row = container.querySelector<HTMLElement>('[data-job-id="job-1"]')!;
    const titleLink = Array.from(row.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'ABC Klinik teslimi')!;
    expect(titleLink.getAttribute('href')).toBe('/jobs/job-1');
    expect(row.querySelector('[aria-expanded]')).toBeNull();
    expect(container.textContent).not.toContain('Özeti aç');
    expect(container.textContent).not.toContain('Özeti kapat');
    expect(container.textContent).not.toContain('Tüm iş detaylarını aç');
    expect(container.textContent).toContain('Kontrole göndermek için aç');
    expect(container.textContent).not.toContain('Yönetici kontrolünü aç');
    expect(container.textContent).not.toContain('Sürüm 7');
    for (const value of ['Uygulanıyor', 'Acil öncelik', 'ABC Klinik', 'Ayşe Personel', '20 Tem 2026']) {
      expect(row.textContent).toContain(value);
    }

    await act(async () => (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kontrole göndermek için aç') as HTMLButtonElement).click());
    expect(command).toHaveBeenCalledWith({ name: 'SUBMIT_FOR_APPROVAL', jobId: 'job-1', expectedVersion: 7 });
    expect(command.mock.results[0]?.value).toBeUndefined();
    expect(router.state.location.pathname).toBe('/jobs');
  });

  it('shows a single clear primary open control without expand for management review', async () => {
    const command = vi.fn();
    const load = vi.fn().mockResolvedValue(page([item]));
    const router = createMemoryRouter([{
      path: '/jobs', element: <JobWorkspace user={manager} load={load} onCommand={command} />,
    }], { initialEntries: ['/jobs'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Yönetici kontrolünü aç');
    expect(container.textContent).not.toContain('Düzeltme kararını aç');
    expect(container.textContent).not.toContain('Kontrolden geri çek');
    expect(container.textContent).not.toContain('Özeti aç');
    await act(async () => (
      Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yönetici kontrolünü aç') as HTMLButtonElement
    ).click());
    expect(command).toHaveBeenCalledWith({
      name: 'APPROVE', jobId: 'job-1', expectedVersion: 7,
    });
    expect(router.state.location.pathname).toBe('/jobs');
  });

  it('emits ACCEPT_ASSIGNMENT when assigned Staff clicks the NEW quick action button', async () => {
    const command = vi.fn();
    const load = vi.fn().mockResolvedValue(page([{
      ...item,
      status: 'NEW',
      allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
    }]));
    const router = createMemoryRouter([{
      path: '/jobs', element: <JobWorkspace user={staff} load={load} onCommand={command} />,
    }], { initialEntries: ['/jobs'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    const acceptButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kabul etmek için aç') as HTMLButtonElement;
    expect(acceptButton).toBeDefined();
    await act(async () => acceptButton.click());
    expect(command).toHaveBeenCalledWith({
      name: 'ACCEPT_ASSIGNMENT', jobId: 'job-1', expectedVersion: 7,
    });
    expect(router.state.location.pathname).toBe('/jobs');
  });

  it('shows the canonical General Task type on the card without an expand step', async () => {
    const load = vi.fn().mockResolvedValue(page([{
      ...item, type: 'GENERAL_TASK', title: 'Klinik dönüşünü takip et', deliveryItemCount: 0,
      engagementKind: null,
    }]));
    await mount('/jobs', load);
    await act(async () => { await Promise.resolve(); });

    const row = container.querySelector<HTMLElement>('[data-job-id="job-1"]')!;
    expect(row.textContent).toContain('Genel görev');
    expect(row.textContent).not.toContain('Ürün teslimi');
    expect(row.textContent).not.toContain('ürün kalemi');
    expect(row.querySelector('[aria-expanded]')).toBeNull();
    expect(row.textContent).not.toContain('Özeti aç');
  });

  it('exposes the Takip işleri quick view and loads active follow-ups', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs', load, manager);
    await act(async () => { await Promise.resolve(); });
    const followUp = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Takip işleri')!;
    expect(followUp.getAttribute('href')).toBe('/jobs?followUp=only');
    await act(async () => followUp.click());
    expect(router.state.location.search).toBe('?followUp=only');
    expect(load).toHaveBeenLastCalledWith({ status: 'active', followUp: 'only', limit: 25, offset: 0 });
    const current = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Takip işleri']);
  });

  it('requests follow-ups without a Staff assignee override', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/jobs?followUp=only', load, staff);
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenLastCalledWith({ status: 'active', followUp: 'only', limit: 25, offset: 0 });
    expect(container.textContent).toContain('Takip işleri');
  });

  it('exits the Takip işleri view when clicking Aktif işler and one other quick view', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?followUp=only', load, manager);
    await act(async () => { await Promise.resolve(); });
    const active = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Aktif işler')!;
    await act(async () => active.click());
    expect(router.state.location.search).toBe('');
    expect(load).toHaveBeenLastCalledWith({ status: 'active', limit: 25, offset: 0 });

    await act(async () => { await router.navigate('/jobs?followUp=only'); });
    await act(async () => { await Promise.resolve(); });
    const closed = Array.from(container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'))
      .find((link) => link.textContent === 'Biten işler')!;
    await act(async () => closed.click());
    expect(router.state.location.search).toBe('?status=closed');
  });

  it('composes followUp=only with a status change from the filter control', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?followUp=only', load, manager);
    await act(async () => { await Promise.resolve(); });
    await act(async () => change(container.querySelector<HTMLSelectElement>('#job-status')!, 'closed'));
    expect(router.state.location.search).toBe('?status=closed&followUp=only');
    expect(load).toHaveBeenLastCalledWith({ status: 'closed', followUp: 'only', limit: 25, offset: 0 });
  });

  it('preserves followUp=only when switching to the board without client-only filtering', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const loadBoard = vi.fn().mockResolvedValue({
      columns: {
        NEW: { items: [], count: 0 }, ACCEPTED: { items: [], count: 0 },
        IN_PROGRESS: { items: [], count: 0 }, WAITING_APPROVAL: { items: [], count: 0 },
        REVISION_REQUESTED: { items: [], count: 0 },
      },
      closedCounts: { COMPLETED: 0, CANCELLED: 0 },
    });
    const router = await mount('/jobs?followUp=only', load, manager, loadBoard);
    await act(async () => { await Promise.resolve(); });
    await act(async () => change(container.querySelector<HTMLSelectElement>('#job-view')!, 'board'));
    expect(router.state.location.search).toBe('?followUp=only&view=board');
    expect(loadBoard).toHaveBeenCalledWith({ followUp: 'only' });
  });

  it('applies and clears the follow-up filter from the desktop filter control', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs', load, manager);
    await act(async () => { await Promise.resolve(); });
    const checkbox = container.querySelector<HTMLInputElement>('#job-follow-up')!;
    expect(checkbox.checked).toBe(false);
    // AntD owns the checkbox: accessible name via the wrapper label, and the
    // input must NOT inherit the generic .field-group control presentation.
    expect(checkbox.closest('label')?.textContent).toContain('Yalnız takip işleri');
    expect(checkbox.classList.contains('ant-checkbox-input')).toBe(true);
    expect(checkbox.closest('.field-group')).toBeNull();
    await act(async () => checkbox.click());
    await act(async () => checkbox.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(router.state.location.search).toBe('?followUp=only');
    expect(load).toHaveBeenLastCalledWith({ status: 'active', followUp: 'only', limit: 25, offset: 0 });

    const applied = container.querySelector<HTMLInputElement>('#job-follow-up')!;
    expect(applied.checked).toBe(true);
    await act(async () => applied.click());
    await act(async () => applied.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(router.state.location.search).toBe('');
  });

  it('restores the explicit session board preference after Geciken and Biten', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const loadBoard = vi.fn().mockResolvedValue(emptyBoard);
    const router = await mount('/jobs', load, manager, loadBoard);
    await act(async () => { await Promise.resolve(); });
    await act(async () => change(container.querySelector<HTMLSelectElement>('#job-view')!, 'board'));
    expect(window.sessionStorage.getItem('servora.jobs.view-preference')).toBe('board');

    const quickView = (label: string) => Array.from(
      container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'),
    ).find((link) => link.textContent === label)!;

    await act(async () => quickView('Geciken').click());
    expect(router.state.location.search).toBe('?overdue=true');
    expect(container.querySelector('[data-job-view-list-only]')?.textContent)
      .toContain('Görünüm: Liste · Yalnızca liste');
    expect(container.querySelector('[data-job-view-mode-notice]')?.textContent)
      .toBe('Geciken işler yalnızca liste görünümünde gösterilir.');
    expect(window.sessionStorage.getItem('servora.jobs.view-preference')).toBe('board');

    await act(async () => quickView('Aktif işler').click());
    expect(router.state.location.search).toBe('?view=board');
    expect(container.querySelector('[data-job-view-mode-notice]')).toBeNull();

    await act(async () => quickView('Biten işler').click());
    expect(router.state.location.search).toBe('?status=closed');
    expect(container.querySelector('[data-job-view-mode-notice]')?.textContent)
      .toBe('Biten işler yalnızca liste görünümünde gösterilir.');
    await act(async () => quickView('Aktif işler').click());
    expect(router.state.location.search).toBe('?view=board');
  });

  it('keeps Onay and Düzeltme on the board and honors an explicit list preference', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const loadBoard = vi.fn().mockResolvedValue(emptyBoard);
    const router = await mount('/jobs?view=board', load, manager, loadBoard);
    await act(async () => { await Promise.resolve(); });
    const quickView = (label: string) => Array.from(
      container.querySelectorAll<HTMLAnchorElement>('.job-quick-views a'),
    ).find((link) => link.textContent === label)!;

    await act(async () => quickView('Onay kuyruğu').click());
    expect(router.state.location.search).toBe('?status=WAITING_APPROVAL&view=board');
    expect(container.querySelector('[data-workflow-lane]')?.getAttribute('data-workflow-lane'))
      .toBe('WAITING_APPROVAL');
    await act(async () => quickView('Düzeltme istenenler').click());
    expect(router.state.location.search).toBe('?status=REVISION_REQUESTED&view=board');
    expect(container.querySelector('[data-workflow-lane]')?.getAttribute('data-workflow-lane'))
      .toBe('REVISION_REQUESTED');

    await act(async () => change(container.querySelector<HTMLSelectElement>('#job-view')!, 'list'));
    expect(window.sessionStorage.getItem('servora.jobs.view-preference')).toBe('list');
    await act(async () => quickView('Biten işler').click());
    await act(async () => quickView('Aktif işler').click());
    expect(router.state.location.search).toBe('');
  });

  it('FilterSheet clear returns to Aktif and announces the membership reset', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: false, media: '(min-width: 64rem)', onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/jobs?overdue=true&priority=high', load, manager);
    await act(async () => { await Promise.resolve(); });
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.getAttribute('aria-label')?.startsWith('Filtreler'))!;
    await act(async () => trigger.click());
    const clear = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    expect(document.getElementById(clear.getAttribute('aria-describedby')!)?.textContent).toContain('Aktif işlere dön');
    await act(async () => clear.click());
    expect(router.state.location.search).toBe('');
    expect(container.querySelector('[data-job-view-mode-notice]')?.textContent)
      .toBe('Filtreler temizlendi; Aktif işler görünümüne dönüldü.');
  });
});
