/** @vitest-environment jsdom */
import { QueryCommits } from './helpers/query-commits';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDesktopMatchMedia } from './antd-match-media';

import {
  CustomerCreateForm,
  CustomerListScreen,
  CustomerListView,
  createRequestGate,
  createTemporaryReferenceBuffer,
  createCustomerWithRecovery,
  customerFiltersFromParams,
  customerInputFromFormData,
  customerRequestFilters,
  CUSTOMER_PAGE_SIZE,
  scheduleCustomerSearch,
  type CustomerListState,
} from '../src/CustomerList';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { CustomerFilters, CustomerSummary, Paginated } from '../src/services/crm-api';
import type { StaffProfile } from '../src/services/people-api';

const manager: CurrentUser = { id: 'manager-1', organizationId: 'org-1', name: 'Murat', email: 'murat@example.com', role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1 };
const admin: CurrentUser = { ...manager, id: 'admin-1', name: 'Deniz', email: 'deniz@example.com', role: 'ADMIN' };
const staffUser: CurrentUser = { ...manager, id: 'staff-1', name: 'Ayşe', role: 'STAFF' };
const customer: CustomerSummary = {
  id: 'customer-1', organizationId: 'org-1', name: 'Demo Dental Klinik', customerType: 'clinic',
  taxNumber: null, phone: null, email: null, city: 'İstanbul', district: null, address: null,
  assignedStaffUserId: 'staff-1', assignedStaffName: 'Ayşe Personel', status: 'active', version: 1,
  primaryContact: { id: 'contact-1', name: 'Dr. Ayşe Yılmaz', title: 'Doktor' },
};
const profile: StaffProfile = {
  id: 'profile-1', user: { ...staffUser, lastLoginAt: null, createdAt: '2026-07-12', updatedAt: '2026-07-12' },
  title: 'Saha Personeli', phone: null, region: 'Marmara', managerUserId: 'manager-1', managerName: 'Murat', version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
};

function list(state: CustomerListState, user = manager, hasFilters = false) {
  return renderToStaticMarkup(<MemoryRouter><CustomerListView state={state} user={user} hasFilters={hasFilters}
    onRetry={() => {}} onCreate={() => {}} /></MemoryRouter>);
}

describe('Customer list and creation', () => {
  it('renders distinct loading, initial-empty, filtered-empty, and retry states', () => {
    const loading = list({ kind: 'loading' });
    expect(loading).toContain('data-servora-loading-skeleton');
    expect(loading).toContain('aria-busy="true"');
    expect(loading).not.toContain('data-servora-empty-state');
    expect(list({ kind: 'ready', customers: [] })).toContain('Aktif veya aday müşteri yok');
    expect(list({ kind: 'ready', customers: [] }, manager, true)).toContain('Filtrelere uygun müşteri bulunamadı');
    const error = list({ kind: 'error', message: 'Bağlantı kurulamadı.', retryable: true });
    expect(error).toContain('role="alert"');
    expect(error).toContain('Tekrar dene');
  });

  it('uses a semantic list and shows operational facts without color-only meaning', () => {
    const html = list({ kind: 'ready', customers: [customer] });
    expect(html).toContain('<ul');
    expect(html).toContain('Demo Dental Klinik');
    expect(html).toContain('Aktif');
    expect(html).toContain('Sorumlu personel');
    expect(html).toContain('Ayşe Personel');
    expect(html).toContain('Birincil kişi');
    expect(html).toContain('Dr. Ayşe Yılmaz');
    expect(html).toContain('/customers/customer-1');
    expect(html).toContain('customer-list-card');
    expect(html).toContain('customer-title-link');
    expect(html).not.toContain('Kaydı aç');
  });

  it('retains the duplicate-candidate route only for authorized management', () => {
    const state = { kind: 'ready' as const, customers: [customer] };
    const capabilities = { ...manager.capabilities, duplicateCustomerComparison: true };
    const enabled = list(state, { ...manager, capabilities });
    expect(enabled).toContain('Olası yinelenenler');
    expect(enabled).toContain('/customers/duplicate-candidates');
    expect(list(state, manager)).not.toContain('Olası yinelenenler');
    expect(list(state, { ...staffUser, capabilities })).not.toContain('Olası yinelenenler');
  });

  it('renders customer headings without a CRM eyebrow label', () => {
    const listHtml = list({ kind: 'ready', customers: [] });
    expect(listHtml).toContain('Müşteriler');
    expect(listHtml).toContain('page-header-title');
    expect(listHtml).not.toContain('>CRM<');
    expect(listHtml).not.toContain('eyebrow">CRM');

    const createHtml = renderToStaticMarkup(
      <MemoryRouter>
        <CustomerCreateForm
          staff={[profile]}
          pending={false}
          similarCustomers={[]}
          onCancel={() => {}}
          onSubmit={(event) => event.preventDefault()}
        />
      </MemoryRouter>,
    );
    expect(createHtml).toContain('Yeni müşteri');
    expect(createHtml).not.toContain('>CRM<');
    expect(createHtml).not.toContain('eyebrow">CRM');
  });

  it('keeps the summary list free of row-level edit and delete commands', () => {
    expect(list({ kind: 'ready', customers: [] }, staffUser)).toContain('Yeni müşteri');
    expect(list({ kind: 'ready', customers: [] }, manager)).toContain('Yeni müşteri');
    for (const role of [staffUser, manager, admin]) {
      const html = list({ kind: 'ready', customers: [customer] }, role);
      // Every row is a single navigation target to the detail page, where the
      // record commands live (UI audit F-15).
      expect(html).not.toContain('müşterisini düzenle');
      expect(html).not.toContain('müşterisini sil');
      expect(html).not.toContain('customer-row-commands');
      expect(html.match(/href="\/customers\/customer-1"/g) ?? []).toHaveLength(1);
      expect(html).toContain('customer-title-link');
      expect(html).toContain('customer-list-card');
    }
  });

  it('restores supported URL filters and ignores inactive status', () => {
    expect(customerFiltersFromParams(new URLSearchParams())).toEqual({});
    expect(customerFiltersFromParams(new URLSearchParams(
      'q=Ay%C5%9Fe&status=active&customerType=clinic&city=Ankara&assignedStaffUserId=staff-1&unassigned=true',
    ))).toEqual({ q: 'Ayşe', status: 'active', customerType: 'clinic', city: 'Ankara', assignedStaffUserId: 'staff-1', unassigned: true });
    expect(customerFiltersFromParams(new URLSearchParams('status=inactive'))).toEqual({});
  });

  it('maps copied/default URL state to the exact backend filter contract', () => {
    expect(customerRequestFilters(customerFiltersFromParams(new URLSearchParams()), '')).toEqual({ q: undefined, status: undefined, limit: 6, offset: 0 });
    expect(customerRequestFilters(customerFiltersFromParams(new URLSearchParams('status=active&q=Eski')), 'Eski'))
      .toMatchObject({ status: 'active', q: 'Eski' });
  });

  it('requests six customers at a time and renders bounded pagination controls', () => {
    expect(CUSTOMER_PAGE_SIZE).toBe(6);
    const copied = customerFiltersFromParams(new URLSearchParams('limit=50&offset=7&status=active'));
    expect(customerRequestFilters(copied, '')).toMatchObject({ status: 'active', limit: 6, offset: 6 });
    const html = renderToStaticMarkup(<MemoryRouter><CustomerListView
      state={{ kind: 'ready', customers: [customer], total: 13, offset: 6 }} user={manager}
      hasFilters={false} onRetry={() => {}} onCreate={() => {}} onPageChange={() => {}} />
    </MemoryRouter>);
    expect(html).toContain('aria-label="Müşteri listesi sayfaları"');
    expect(html).toContain('Sayfa 2 / 3');
    expect(html).toContain('Toplam 13 müşteri');
    expect(html).toContain('pagination-next');
    expect(html).not.toContain('pagination-options');
  });

  it('does not send malformed or unsafe URL offsets to the server', () => {
    for (const offset of ['invalid', '-5', '7.5', 'Infinity', '1e100', '9007199254740992']) {
      const filters = customerFiltersFromParams(new URLSearchParams({ offset }));
      expect(customerRequestFilters(filters, '').offset, offset).toBe(0);
    }
  });

  it('debounces text search and rejects stale similar-name generations', () => {
    vi.useFakeTimers(); const callback = vi.fn(); scheduleCustomerSearch(callback);
    vi.advanceTimersByTime(249); expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(callback).toHaveBeenCalledOnce(); vi.useRealTimers();
    const gate = createRequestGate(); const older = gate.next(); const latest = gate.next();
    expect(gate.isCurrent(older)).toBe(false); expect(gate.isCurrent(latest)).toBe(true);
  });

  it('retires a temporary Customer snapshot only after canonical same-ID acknowledgement', () => {
    const buffer = createTemporaryReferenceBuffer<{ id: string; name: string }>();
    buffer.add({ id: 'created', name: 'Snapshot' }, 1);

    expect(buffer.reconcile([{ id: 'other', name: 'Diğer' }], 2)).toEqual([
      { id: 'other', name: 'Diğer' },
      { id: 'created', name: 'Snapshot' },
    ]);
    expect(buffer.has('created')).toBe(true);

    expect(buffer.reconcile([{ id: 'created', name: 'Canonical' }], 3)).toEqual([
      { id: 'created', name: 'Canonical' },
    ]);
    expect(buffer.has('created')).toBe(false);
    expect(buffer.reconcile([{ id: 'created', name: 'En yeni canonical' }], 4)).toEqual([
      { id: 'created', name: 'En yeni canonical' },
    ]);
  });

  it('lets a created snapshot win over a same-generation pre-create response', () => {
    const buffer = createTemporaryReferenceBuffer<{ id: string; name: string }>();
    buffer.add({ id: 'created', name: 'Created snapshot' }, 1);

    expect(buffer.reconcile([{ id: 'created', name: 'Stale list record' }], 1)).toEqual([
      { id: 'created', name: 'Created snapshot' },
    ]);
    expect(buffer.has('created')).toBe(true);
  });

  it('keeps canonical request B when older request A resolves after it', () => {
    const gate = createRequestGate();
    const buffer = createTemporaryReferenceBuffer<{ id: string; name: string }>();
    const requestA = gate.next();
    buffer.add({ id: 'created', name: 'Snapshot' }, gate.current());
    const requestB = gate.next();
    let state = buffer.reconcile([{ id: 'created', name: 'Canonical B' }], requestB);

    if (gate.isCurrent(requestA)) {
      state = buffer.reconcile([{ id: 'old', name: 'Stale A' }], requestA);
    }

    expect(state).toEqual([{ id: 'created', name: 'Canonical B' }]);
    expect(buffer.has('created')).toBe(false);
  });

  it('renders labeled filters and an accessible creation form with pending state', () => {
    const filters = renderToStaticMarkup(<CustomerListView state={{ kind: 'ready', customers: [] }} user={manager}
      hasFilters={false} onRetry={() => {}} onCreate={() => {}} filters={{ status: 'active' }} staff={[profile]} onFilterChange={() => {}} />);
    expect(filters).toContain('<label for="customer-search">Müşteri ara</label>');
    for (const label of ['Durum', 'Müşteri türü', 'Şehir', 'Sorumlu personel', 'Atanmamış müşteriler']) expect(filters).toContain(label);
    expect(filters).toContain('Aktif ve aday');
    expect(filters).not.toContain('>Pasif</option>');
    expect(filters).not.toContain('<option value="all">');

    expect(filters).toContain('customer-filters surface-flat');
    const activeDesktop = renderToStaticMarkup(<CustomerListView state={{ kind: 'ready', customers: [] }} user={manager}
      hasFilters onRetry={() => {}} onCreate={() => {}} filters={{ q: 'dent' }} staff={[profile]}
      onFilterChange={() => {}} onApplyFilters={() => {}} />);
    expect(activeDesktop).toContain('Tümünü temizle');

    const form = renderToStaticMarkup(<MemoryRouter><CustomerCreateForm staff={[profile]} pending similarCustomers={[customer]}
      fieldErrors={{ name: 'Müşteri adı zorunludur.' }} error="Sunucu alanları kabul etmedi."
      onCancel={() => {}} onSubmit={() => {}} /></MemoryRouter>);
    expect(form).toContain('<label for="customer-name">Müşteri / kurum adı</label>');
    expect(form).toContain('Klinik, poliklinik, şirket veya kişi adı yazabilirsiniz.');
    expect(form).toContain('Müşteri adı zorunludur.');
    expect(form).toContain('aria-describedby="customer-name-error customer-name-help"');
    expect(form).toContain('Benzer müşteri kayıtları');
    expect(form).toContain('Demo Dental Klinik');
    expect(form).toContain('disabled=""');
    expect(form).toContain('role="alert"'); expect(form).toContain('tabindex="-1"');
  });

  it('renders exactly one primary create-customer command in the workspace heading', () => {
    const html = list({ kind: 'ready', customers: [] }, manager);
    const primaryMatches = [...html.matchAll(/class="primary-button[^"]*"[^>]*>/g)];
    const createButtons = primaryMatches.filter((m) => html.slice(m.index! - 40, m.index! + m[0].length + 40).includes('Yeni müşteri'));
    expect(createButtons).toHaveLength(1);
  });

  it('uses page-header and form-actions with Cancel-before-Submit DOM order in CustomerCreateForm', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CustomerCreateForm
          staff={[profile]}
          pending={false}
          similarCustomers={[]}
          onCancel={() => {}}
          onSubmit={(event) => event.preventDefault()}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('page-header-title');
    expect(html).not.toContain('class="detail-heading"');

    // Exactly one Cancel button inside form-actions
    const cancelMatches = [...html.matchAll(/Vazgeç/g)];
    expect(cancelMatches).toHaveLength(1);

    // DOM order: Cancel secondary first, Submit primary second inside form-actions
    const formActionsMatch = html.match(/<div class="form-actions">.*?<\/div>/s);
    expect(formActionsMatch).toBeTruthy();
    const faContent = formActionsMatch![0];
    const cancelIdx = faContent.indexOf('secondary-button');
    const submitIdx = faContent.indexOf('primary-button');
    expect(cancelIdx).toBeGreaterThan(0);
    expect(submitIdx).toBeGreaterThan(cancelIdx);
  });

  it('shows stable customer-row information hierarchy: title → signals → location → facts', () => {
    const html = list({ kind: 'ready', customers: [customer] }, manager);
    const row = html.match(/<article[^>]*customer-row[^>]*>[\s\S]*?<\/article>/);
    expect(row).toBeTruthy();
    const rowContent = row![0];
    const signalsIdx = rowContent.indexOf('customer-signals');
    const titleIdx = rowContent.indexOf('customer-title-link');
    const locationIdx = rowContent.indexOf('İstanbul');
    const factsIdx = rowContent.indexOf('customer-facts');
    expect(titleIdx).toBeGreaterThan(0);
    expect(signalsIdx).toBeGreaterThan(titleIdx);
    expect(locationIdx).toBeGreaterThan(signalsIdx);
    expect(factsIdx).toBeGreaterThan(locationIdx);
    expect(rowContent).not.toContain('customer-row-commands');
  });

  it('refetches after an unknown create result without claiming a same-name Customer identity', async () => {
    const create = vi.fn().mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı koptu.', true));
    const refetch = vi.fn().mockResolvedValue({ items: [customer], total: 1, limit: 25, offset: 0 });
    await expect(createCustomerWithRecovery({ ...customer, status: undefined }, { create, refetch }))
      .resolves.toEqual({ customer: null, resultUnknown: true, matches: [customer] });
    expect(create).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ q: 'Demo Dental Klinik' });
  });

  it('builds the exact create payload and finishes no-match recovery before returning ambiguity', async () => {
    const data = new FormData(); data.set('name', '  Yeni Klinik  '); data.set('customerType', 'clinic');
    data.set('taxNumber', ' AB 123 '); data.set('email', ''); data.set('assignedStaffUserId', 'staff-1');
    expect(customerInputFromFormData(data)).toEqual({ name: 'Yeni Klinik', customerType: 'clinic', taxNumber: 'AB 123',
      phone: null, email: null, city: null, district: null, address: null, assignedStaffUserId: 'staff-1', status: 'prospect' });
    const create = vi.fn().mockRejectedValue(new ApiError(0, 'INVALID_RESPONSE', 'Yanıt okunamadı.'));
    const refetch = vi.fn().mockResolvedValue({ items: [], total: 0, limit: 6, offset: 0 });
    await expect(createCustomerWithRecovery(customerInputFromFormData(data), { create, refetch }))
      .resolves.toEqual({ customer: null, resultUnknown: true, matches: [] });
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});


Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

stubDesktopMatchMedia();

describe('Customer list navigation feedback', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.useRealTimers();
  });

  const activePage = { items: [customer], total: 13, limit: 6, offset: 6 };
  const partialUrl = '/customers?city=Ankara&assignedStaffUserId=staff-1&offset=6';

  it.each(['?city=Bursa', '?q=Yeni', '?offset=6'])('never commits previous customers under %s', async search => {
    const load = vi.fn().mockResolvedValueOnce({ ...activePage, offset: 0 }).mockReturnValue(new Promise(() => {}));
    const stale: boolean[] = [];
    const router = createMemoryRouter([{ path: '/customers', element:
      <QueryCommits sample={current => {
        if (current === search) stale.push(!!container.querySelector('.customer-list-card, .customer-pagination'));
      }}>
        <CustomerListScreen user={staffUser} load={load} />
      </QueryCommits> }], { initialEntries: ['/customers'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    expect(container.textContent).toContain(customer.name);
    await act(async () => { await router.navigate('/customers' + search); });
    expect(stale.length).toBeGreaterThan(0);
    expect(stale).not.toContain(true);
  });

  it('isolates staff failure and retries only options while keeping filter, page and customer', async () => {
    let finish!: (value: StaffProfile[]) => void;
    const load = vi.fn().mockResolvedValue(activePage);
    const loadStaff = vi.fn().mockRejectedValueOnce(new ApiError(503, 'OFFLINE', '', true))
      .mockReturnValueOnce(new Promise<StaffProfile[]>(resolve => { finish = resolve; }));
    const router = createMemoryRouter([{ path: '/customers',
      element: <CustomerListScreen user={manager} load={load} loadStaff={loadStaff} /> }], { initialEntries: [partialUrl] });
    await act(async () => root.render(<RouterProvider router={router} />));
    const field = container.querySelector<HTMLSelectElement>('#customer-staff')!;
    expect(field.disabled).toBe(true);
    expect(field.value).toBe('staff-1');
    expect(field.selectedOptions[0].textContent).toBe('Sorumlu seçili');
    expect(container.querySelector<HTMLInputElement>('#customer-city')!.disabled).toBe(false);
    expect(container.textContent).toContain(customer.name);
    expect(container.querySelector('.customer-pagination')).not.toBeNull();
    const button = container.querySelector<HTMLButtonElement>('.customer-options-warning button')!;
    button.focus();
    await act(async () => button.click());
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await act(async () => button.click());
    expect(container.textContent).toContain(customer.name);
    await act(async () => finish([profile]));
    expect(router.state.location.pathname + router.state.location.search).toBe(partialUrl);
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadStaff).toHaveBeenCalledTimes(2);
    expect(field.disabled).toBe(false);
    expect(field.selectedOptions[0].textContent).toBe(profile.user.name);
    expect(container.querySelector('.customer-options-warning')).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it('retries the main read without fetching options again, then clears protected content on 403', async () => {
    const load = vi.fn().mockResolvedValueOnce(activePage)
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Geçici hata', true))
      .mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'private', true));
    const loadStaff = vi.fn().mockResolvedValue([profile]);
    const router = createMemoryRouter([{ path: '/customers',
      element: <CustomerListScreen user={manager} load={load} loadStaff={loadStaff} /> }], { initialEntries: [partialUrl] });
    await act(async () => root.render(<RouterProvider router={router} />));
    expect(container.textContent).toContain(customer.name);
    await act(async () => { await router.navigate(partialUrl.replace('Ankara', 'Bursa')); });
    await act(async () => container.querySelector<HTMLButtonElement>('.servora-result-state button')!.click());
    expect(loadStaff).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[1]).toEqual(load.mock.calls[2]);
    expect(container.textContent).toContain('Bu alana erişim yetkiniz yok');
    expect(container.textContent).not.toContain('private');
    expect(container.textContent).not.toContain(customer.name);
    expect(container.querySelector('.customer-pagination, #customer-staff, .customer-list, .page-create-action')).toBeNull();
  });

  it('coalesces customer and staff 401s without automatic retries', async () => {
    const onRevalidate = vi.fn();
    const expired = new ApiError(401, 'FORBIDDEN', 'private');
    const load = vi.fn().mockRejectedValue(expired);
    const loadStaff = vi.fn().mockRejectedValue(expired);
    await act(async () => root.render(<MemoryRouter>
      <CustomerListScreen user={manager} load={load} loadStaff={loadStaff} onRevalidate={onRevalidate} />
    </MemoryRouter>));
    expect(container.textContent).toContain('Oturum doğrulanamadı');
    expect(container.querySelector('[data-result-status="403"], #customer-staff')).toBeNull();
    expect(onRevalidate).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(loadStaff).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])('handles option access loss %i without exposing denied names or retrying', async status => {
    const onRevalidate = vi.fn();
    const loadStaff = vi.fn().mockRejectedValue(new ApiError(status, 'NO_ACCESS', 'private', true));
    const load = vi.fn().mockResolvedValue(activePage);
    await act(async () => root.render(<MemoryRouter initialEntries={[partialUrl]}>
      <CustomerListScreen user={manager} load={load} loadStaff={loadStaff} onRevalidate={onRevalidate} />
    </MemoryRouter>));
    expect(onRevalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(container.textContent).not.toContain('private');
    expect(container.querySelector('.customer-options-warning button')).toBeNull();
    expect(!!container.querySelector('.customer-list-card')).toBe(status === 403);
  });

  it.each([{ organizationId: 'org-2' }, { id: 'manager-2' }, { role: 'STAFF' as const },
    { capabilities: { overviewDashboard: false, calendar: false, messaging: false } }])(
    'discards customer and staff data and ignores late options on a viewer change %o', async next => {
      let late!: (value: StaffProfile[]) => void;
      const loadStaff = vi.fn().mockReturnValueOnce(new Promise<StaffProfile[]>(resolve => { late = resolve; }))
        .mockResolvedValue([]);
      const load = vi.fn().mockResolvedValueOnce(activePage).mockReturnValueOnce(new Promise(() => {}));
      const render = (user: CurrentUser) => act(async () => root.render(<MemoryRouter>
        <CustomerListScreen user={user} load={load} loadStaff={loadStaff} />
      </MemoryRouter>));
      await render(manager);
      expect(container.textContent).toContain(customer.name);
      await render({ ...manager, ...next });
      expect(container.querySelector('.customer-list-card, .customer-pagination')).toBeNull();
      await act(async () => late([profile]));
      expect(container.innerHTML).not.toContain(profile.user.name);
      expect(container.querySelector('.customer-options-warning')).toBeNull();
      expect(loadStaff).toHaveBeenCalledTimes('role' in next ? 1 : 2);
    });

  it('navigates from the whole row and keeps the title link as the keyboard target', async () => {
    const onOpen = vi.fn();
    await act(async () => root.render(
      <MemoryRouter>
        <CustomerListView state={{ kind: 'ready', customers: [customer], total: 1, offset: 0 }} user={manager}
          hasFilters={false} onRetry={() => {}} onCreate={() => {}} onOpenCustomer={onOpen} />
      </MemoryRouter>,
    ));
    const row = container.querySelector('.customer-list-card') as HTMLElement;
    const title = container.querySelector('.customer-title-link') as HTMLAnchorElement;
    expect(title.getAttribute('href')).toBe('/customers/customer-1');
    expect(row.getAttribute('tabindex')).toBeNull();
    expect(row.getAttribute('role')).toBeNull();

    await act(async () => row.click());
    expect(onOpen).toHaveBeenCalledWith('customer-1');

    onOpen.mockClear();
    await act(async () => title.click());
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('ignores an old response while the next search is being debounced', async () => {
    vi.useFakeTimers();
    let resolveOld!: (page: Paginated<CustomerSummary>) => void;
    const oldPage = new Promise<Paginated<CustomerSummary>>((resolve) => { resolveOld = resolve; });
    const load = vi.fn(async (filters: CustomerFilters) => filters.q === 'Yeni'
      ? { items: [{ ...customer, name: 'Yeni Klinik' }], total: 1, limit: 6, offset: 0 }
      : oldPage);
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={staffUser} load={load} />,
    }], { initialEntries: ['/customers?q=Eski'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await router.navigate('/customers?q=Yeni'); });
    await act(async () => resolveOld({ items: [{ ...customer, name: 'Eski Klinik' }], total: 1, limit: 6, offset: 0 }));
    expect(container.textContent).not.toContain('Eski Klinik');
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(container.textContent).toContain('Yeni Klinik');
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Yeni', limit: 6, offset: 0 }));
  });

  it('keeps the latest page when an older page response arrives later', async () => {
    let resolveOld!: (page: Paginated<CustomerSummary>) => void;
    const oldPage = new Promise<Paginated<CustomerSummary>>((resolve) => { resolveOld = resolve; });
    const secondPage = Array.from({ length: 6 }, (_, i) => ({ ...customer, id: `page-two-${i}`, name: `İkinci sayfa klinik ${i}` }));
    const load = vi.fn(async (filters: CustomerFilters) => filters.offset === 6
      ? { items: secondPage, total: 12, limit: 6, offset: 6 } : oldPage);
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={staffUser} load={load} />,
    }], { initialEntries: ['/customers'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await router.navigate('/customers?offset=6'); });
    expect(container.textContent).toContain('İkinci sayfa klinik 0');
    await act(async () => resolveOld({ items: [{ ...customer, name: 'Eski sayfa' }], total: 12, limit: 6, offset: 0 }));
    expect(container.textContent).not.toContain('Eski sayfa');
    expect(container.textContent).toContain('İkinci sayfa klinik 0');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('pages through the server rather than downloading all customers', async () => {
    const customers = Array.from({ length: 7 }, (_, index) => ({
      ...customer, id: `customer-${index + 1}`, name: `Klinik ${index + 1}`,
    }));
    const load = vi.fn(async (filters: { limit?: number; offset?: number }) => ({
      items: customers.slice(filters.offset ?? 0, (filters.offset ?? 0) + (filters.limit ?? 6)),
      total: customers.length, limit: 6, offset: filters.offset ?? 0,
    }));
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={staffUser} load={load as never} />,
    }], { initialEntries: ['/customers'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ limit: 6, offset: 0 }));
    expect(container.textContent).toContain('Klinik 1');
    expect(container.textContent).not.toContain('Klinik 7');
    const next = container.querySelector<HTMLButtonElement>('.customer-pagination [class*="pagination-next"] button');
    expect(next).toBeTruthy();
    await act(async () => next!.click());
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toContain('offset=6');
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 6, offset: 6 }));
    expect(container.textContent).toContain('Klinik 7');
    expect(container.textContent).not.toContain('Klinik 1');
  });

  it('canonicalizes a legacy offset to the six-record boundary with one request', async () => {
    const load = vi.fn().mockResolvedValue({ items: [customer], total: 13, limit: 6, offset: 6 });
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={staffUser} load={load as never} />,
    }], { initialEntries: ['/customers?q=Klinik&status=active&offset=7'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toBe('?q=Klinik&status=active&offset=6');
    expect(router.state.historyAction).toBe('REPLACE');
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(expect.objectContaining({
      q: 'Klinik', status: 'active', limit: 6, offset: 6,
    }));
  });

  it('realigns valid legacy pages and sends malformed offsets to the first page', async () => {
    for (const [raw, expectedSearch, expectedOffset, total] of [
      ['13', '?status=active&offset=12', 12, 20],
      ['-5', '?status=active', 0, 0],
      ['7.5', '?status=active', 0, 0],
      ['9007199254740992', '?status=active', 0, 0],
    ] as const) {
      const host = document.createElement('div'); document.body.append(host);
      const localRoot = createRoot(host);
      const load = vi.fn().mockResolvedValue({ items: [], total, limit: 6, offset: expectedOffset });
      const router = createMemoryRouter([{
        path: '/customers', element: <CustomerListScreen user={staffUser} load={load as never} />,
      }], { initialEntries: [`/customers?status=active&offset=${raw}`] });
      await act(async () => localRoot.render(<RouterProvider router={router} />));
      await act(async () => { await Promise.resolve(); });
      expect(router.state.location.search, raw).toBe(expectedSearch);
      expect(router.state.historyAction, raw).toBe('REPLACE');
      expect(load, raw).toHaveBeenCalledTimes(1);
      expect(load, raw).toHaveBeenCalledWith(expect.objectContaining({ offset: expectedOffset, limit: 6 }));
      await act(async () => localRoot.unmount()); host.remove();
    }
  });

  it('recovers an out-of-range page without losing filtered results', async () => {
    const customers = Array.from({ length: 7 }, (_, index) => ({
      ...customer, id: `customer-${index + 1}`, name: `Klinik ${index + 1}`,
    }));
    const load = vi.fn(async (filters: { limit?: number; offset?: number }) => ({
      items: customers.slice(filters.offset ?? 0, (filters.offset ?? 0) + 6),
      total: customers.length, limit: 6, offset: filters.offset ?? 0,
    }));
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={staffUser} load={load as never} />,
    }], { initialEntries: ['/customers?status=active&offset=15'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(router.state.location.search).toContain('offset=6');
    expect(router.state.location.search).toContain('status=active');
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 6, offset: 6, status: 'active' }));
    expect(container.textContent).toContain('Klinik 7');
  });

  it('shows the delete success notice after navigation and loads the list once', async () => {
    const load = vi.fn().mockResolvedValue({ items: [], total: 0, limit: 6, offset: 0 });
    const router = createMemoryRouter([{
      path: '/customers', element: <CustomerListScreen user={manager} load={load as never} />,
    }], { initialEntries: [{ pathname: '/customers', state: { customerNotice: 'Demo Klinik kalıcı olarak silindi.' } }] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.success-message[role="status"]')?.textContent).toContain('Demo Klinik kalıcı olarak silindi.');
    expect(router.state.location.state).toBe(null);
  });
});

describe('Customer list compact filter trigger', () => {
  let root: Root;
  let container: HTMLDivElement;

  function stubNarrowMatchMedia() {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }

  beforeEach(() => {
    stubNarrowMatchMedia();
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount()); container.remove();
    stubDesktopMatchMedia();
  });

  async function render(filters: CustomerFilters, onFilterChange = () => {}) {
    await act(async () => root.render(
      <MemoryRouter>
        <CustomerListView state={{ kind: 'ready', customers: [] }} user={manager}
          hasFilters={false} onRetry={() => {}} onCreate={() => {}} filters={filters} staff={[profile]}
          onFilterChange={onFilterChange} onApplyFilters={() => {}} />
      </MemoryRouter>,
    ));
  }

  it('renders an icon-only filter trigger with a name and no active badge', async () => {
    await render({});
    const trigger = container.querySelector<HTMLButtonElement>('button.filter-sheet-trigger')!;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe('Filtreler');
    expect(trigger.getAttribute('title')).toBe('Filtreler');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.textContent?.trim()).toBe('');
    expect(trigger.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-filter-badge="true"]')).toBeNull();

    await act(async () => trigger.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('announces the active filter count and shows it as a visible badge', async () => {
    await render({ status: 'active', city: 'Ankara', unassigned: true });
    const trigger = container.querySelector<HTMLButtonElement>('button.filter-sheet-trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Filtreler, 3 etkin');
    expect(trigger.getAttribute('title')).toBe('Filtreler, 3 etkin');
    expect(trigger.getAttribute('data-filter-count')).toBe('3');
    const badge = trigger.querySelector<HTMLElement>('[data-filter-badge="true"]')!;
    expect(badge.textContent).toBe('3');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
    // No worded label competes with the icon on the compact row.
    expect(trigger.textContent?.trim()).toBe('3');
  });
  it('excludes visible search and opens extra criteria without applying pending edits', async () => {
    const change = vi.fn();
    await render({ q: 'Dent', status: 'active', city: 'İstanbul', customerType: 'clinic' }, change);
    expect(container.querySelector('.filter-sheet-trigger')?.getAttribute('data-filter-count')).toBe('3');
    expect(container.querySelectorAll('[data-filter-remove]')).toHaveLength(1);
    const more = container.querySelector<HTMLButtonElement>('.applied-filters button:last-child')!;
    expect(more.textContent).toBe('2 diğer filtre');
    await act(async () => more.click());
    const city = container.querySelector<HTMLInputElement>('#customer-sheet-city')!;
    expect(city.value).toBe('İstanbul');
    await act(async () => container.querySelector<HTMLButtonElement>('.filter-sheet-header button')!.click());
    expect(change).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('.list-search-field button')!.click());
    expect(change).toHaveBeenCalledWith('q', '');
  });

});
