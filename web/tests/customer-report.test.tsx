/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CustomerReport, CustomerReportView } from '../src/reports/CustomerReport';
import { getCustomerReport } from '../src/reports/reports-api';
import { resolveDatePreset } from '../src/reports/report-range';
import type { CustomerReportResponse } from '../src/reports/report-types';

vi.mock('../src/reports/reports-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/reports/reports-api')>(),
  getCustomerReport: vi.fn(),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn().mockReturnValue({
  matches: true, media: '(min-width: 64rem)', addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}) });

const DISCLOSURE = 'Seçilen dönem metrikleri, iş kartlarının rapor anındaki mevcut müşteri bağlantısına göre gruplanır.';

const snapshot = { active: 4, actionable: 2, waitingApproval: 1,
  revisionRequested: 0, overdue: 1 };
const zeroSnapshot = { active: 0, actionable: 0, waitingApproval: 0,
  revisionRequested: 0, overdue: 0 };
const period = { created: 3,
  createdWorkTypes: { PRODUCT_DELIVERY: 2, GENERAL_TASK: 1, SALES_MEETING: 0, SALE: 0 },
  managerApproved: 2, followUpChildren: 1 };
const zeroPeriod = { created: 0,
  createdWorkTypes: { PRODUCT_DELIVERY: 0, GENERAL_TASK: 0, SALES_MEETING: 0, SALE: 0 },
  managerApproved: 0, followUpChildren: 0 };

const activeRow = { customer: { id: 'customer-1', name: 'Klinik A',
  customerType: 'clinic', status: 'active' },
activity: { snapshot, period } };
const inactiveRow = { customer: { id: 'customer-2', name: 'Hastane B',
  customerType: 'hospital', status: 'inactive' },
activity: { snapshot: zeroSnapshot, period: zeroPeriod } };
const zeroPeriodRow = { customer: { id: 'customer-3', name: 'Bayi C',
  customerType: 'dealer', status: 'prospect' },
activity: { snapshot, period: zeroPeriod } };

const baseReport = (overrides: Partial<CustomerReportResponse> = {}): CustomerReportResponse => ({
  range: { from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Istanbul' },
  total: 2, limit: 6, offset: 0, items: [activeRow, inactiveRow],
  unassigned: { snapshot, period },
  ...overrides,
});

function markup(report: CustomerReportResponse, filtersActive = false) {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(
    <MemoryRouter>
      <CustomerReportView report={report} filtersActive={filtersActive} />
    </MemoryRouter>,
  );
  return container;
}

describe('Customer report presentation', () => {
  it('renders a structured customer list with drill-through names', () => {
    const view = markup(baseReport());
    const list = view.querySelector('ul.report-customer-list');
    expect(list).not.toBeNull();
    expect(list?.querySelectorAll('li.report-customer-card')).toHaveLength(2);
    const first = list?.querySelector('a[href="/customers/customer-1"]');
    expect(first?.textContent).toBe('Klinik A');
    expect(first?.getAttribute('aria-label')).toBe('Klinik A müşterisini aç');
    expect(list?.querySelector('a[href="/customers/customer-2"]')?.textContent).toBe('Hastane B');
  });

  it('shows Şu an and Seçilen dönem group headings with all metric labels', () => {
    const view = markup(baseReport());
    expect(view.textContent).toContain('Şu an');
    expect(view.textContent).toContain('Seçilen dönem');
    for (const label of ['Aktif işler', 'Aksiyon alınabilir', 'Onay bekliyor',
      'Düzeltme bekliyor', 'Gecikmiş']) {
      expect(view.textContent).toContain(label);
    }
    for (const label of ['Oluşturulan işler', 'Yönetici onaylı tamamlananlar',
      'Oluşturulan takip işleri']) {
      expect(view.textContent).toContain(label);
    }
  });

  it('discloses current-customer attribution under the collection heading', () => {
    const view = markup(baseReport());
    const hint = view.querySelector('.report-customer-collection > .report-section-hint');
    expect(hint?.textContent).toBe(DISCLOSURE);
  });

  it('keeps customer status textual and inactive customers readable', () => {
    const view = markup(baseReport());
    const rows = view.querySelectorAll('li.report-customer-card');
    expect(rows[0]?.textContent).toContain('Aktif');
    expect(rows[0]?.textContent).toContain('Klinik');
    expect(rows[1]?.textContent).toContain('Pasif');
    expect(rows[1]?.textContent).toContain('Hastane');
    expect(rows[1]?.querySelector('a[href="/customers/customer-2"]')).not.toBeNull();
  });

  it('shows bounded work-type chips for the four productive types', () => {
    const view = markup(baseReport());
    const chips = [...view.querySelectorAll('.report-customer-work-types span')]
      .map((chip) => chip.textContent);
    expect(chips).toEqual(['Ürün teslimi 2', 'Genel görev 1', 'Satış görüşmesi 0', 'Satış kaydı 0']);
  });

  it('keeps exactly one identity, one Şu an, and one Seçilen dönem block per card', () => {
    const view = markup(baseReport());
    const card = view.querySelector('li.report-customer-card');
    expect(card).not.toBeNull();
    expect(card?.querySelectorAll('.report-customer-identity')).toHaveLength(1);
    expect(card?.querySelectorAll('.report-customer-current')).toHaveLength(1);
    expect(card?.querySelectorAll('.report-customer-period')).toHaveLength(1);
    expect(card?.querySelector('.report-customer-identity a[href="/customers/customer-1"]'))
      .not.toBeNull();
  });

  it('spans the identity header across the full card grid and densifies wide metrics', () => {
    const css = readFileSync(resolve('src/styles.css'), 'utf8');
    expect(css).toContain('.report-customer-identity { grid-column: 1 / -1; }');
    expect(css).toContain('.report-customer-metrics--current { grid-template-columns: repeat(3, minmax(0, 1fr)); }');
    expect(css).toContain('.report-customer-metrics--period { grid-template-columns: repeat(3, minmax(0, 1fr)); }');
  });

  it('separates unassigned jobs into their own section above the collection', () => {
    const view = markup(baseReport());
    const unassigned = view.querySelector('.report-customer-unassigned');
    const collection = view.querySelector('.report-customer-collection');
    expect(unassigned).not.toBeNull();
    expect(unassigned?.textContent).toContain('Müşteri ilişkilendirilmemiş işler');
    expect(view.textContent.indexOf('Müşteri ilişkilendirilmemiş işler'))
      .toBeLessThan(view.textContent.indexOf('Müşteriler'));
    expect(unassigned?.querySelector('ul, a')).toBeNull();
    expect(unassigned?.querySelector('.report-customer-list')).toBeNull();
    expect(collection?.querySelector('.report-customer-list')).not.toBeNull();
  });

  it('limits unassigned metrics to active, overdue, created, and approved', () => {
    const view = markup(baseReport());
    const unassigned = view.querySelector('.report-customer-unassigned')!;
    for (const label of ['Aktif işler', 'Gecikmiş', 'Oluşturulan işler',
      'Yönetici onaylı tamamlananlar']) {
      expect(unassigned.textContent).toContain(label);
    }
    for (const label of ['Aksiyon alınabilir', 'Oluşturulan takip işleri', 'Ürün teslimi']) {
      expect(unassigned.textContent).not.toContain(label);
    }
  });

  it('shows the unassigned zero copy when no jobs are unassigned', () => {
    const view = markup(baseReport({ unassigned: { snapshot: zeroSnapshot, period: zeroPeriod } }));
    expect(view.textContent).toContain('Şu an müşteri ilişkilendirilmemiş iş bulunmuyor.');
  });

  it('shows row-level zero copy only inside a customer with no period activity', () => {
    const view = markup(baseReport({ total: 3, items: [activeRow, zeroPeriodRow] }));
    const rows = view.querySelectorAll('li.report-customer-card');
    expect(rows[0]?.textContent).not.toContain('Seçilen dönemde iş kaydı yok.');
    expect(rows[1]?.textContent).toContain('Seçilen dönemde iş kaydı yok.');
    expect(view.textContent).not.toContain('Seçilen dönemde iş kaydı bulunmuyor.');
  });

  it('never infers a global period-empty state from a populated page', () => {
    const view = markup(baseReport({ total: 3, items: [activeRow, zeroPeriodRow] }));
    expect(view.textContent).not.toContain('Henüz müşteri kaydı yok.');
    expect(view.textContent).not.toContain('Filtrelere uygun müşteri bulunamadı.');
    expect(view.textContent).not.toContain('Bu sayfada gösterilecek kayıt kalmadı.');
  });

  it('distinguishes the no-customer empty state from a filtered no-match state', () => {
    const empty = markup(baseReport({ total: 0, items: [] }));
    expect(empty.textContent).toContain('Henüz müşteri kaydı yok.');
    expect(empty.textContent).not.toContain('Filtrelere uygun müşteri bulunamadı.');
    const filtered = markup(baseReport({ total: 0, items: [] }), true);
    expect(filtered.textContent).toContain('Filtrelere uygun müşteri bulunamadı.');
    expect(filtered.textContent).toContain('Filtreleri sıfırla');
    expect(filtered.textContent).not.toContain('Henüz müşteri kaydı yok.');
  });
});

describe('Customer report screen', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(getCustomerReport).mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render(path: string) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <CustomerReport />
        </MemoryRouter>,
      );
    });
    await act(async () => { await Promise.resolve(); });
  }

  it('loads the customer report from the parsed URL state', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&search=Klinik&status=active&customerType=clinic&offset=0');
    expect(getCustomerReport).toHaveBeenCalledWith(expect.objectContaining({
      search: 'Klinik', status: 'active', customerType: 'clinic',
      requestedRange: { from: '2026-07-01', to: '2026-07-31' }, offset: 0, limit: 6,
    }));
    expect(container.textContent).toContain('Klinik A');
  });

  it('resets unsubmitted filters when only search is applied', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&search=Klinik&offset=0');
    const status = () => container.querySelector<HTMLSelectElement>('select[name="status"]')!;
    status().value = 'inactive';
    await act(async () => container.querySelector<HTMLButtonElement>('.report-active-filters button')!.click());
    expect(status().value).toBe('');
    expect(container.querySelector<HTMLInputElement>('input[name="search"]')!.value).toBe('');
  });

  it.each(['Klinik A', 'Previous error'])('never restores "%s" when the debounce expires', async (previous) => {
    vi.useFakeTimers();
    try {
      const api = vi.mocked(getCustomerReport);
      if (previous === 'Klinik A') api.mockResolvedValueOnce(baseReport());
      else api.mockRejectedValueOnce(new Error(previous));
      api.mockImplementation(() => new Promise<CustomerReportResponse>(() => {}));

      // Capture intermediate DOM commits before passive effects can hide stale content.
      const staleCommits: string[] = [];
      const path = '/reports/customers?from=2026-07-01&to=2026-07-31&offset=0';
      await act(async () => root.render(
        <Profiler id="report" onRender={() => {
          if (container.textContent?.includes(previous)) staleCommits.push(previous);
        }}>
          <MemoryRouter initialEntries={[path]}><CustomerReport /></MemoryRouter>
        </Profiler>,
      ));
      expect(container.textContent).toContain(previous);
      const input = container.querySelector<HTMLInputElement>('input[name="search"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Yeni');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(container.textContent).not.toContain(previous);
      staleCommits.length = 0;
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(api).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Yeni' }));
      expect(staleCommits).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the focused search and pending edit while the first response supplies URL dates', async () => {
    vi.useFakeTimers();
    try {
      const api = vi.mocked(getCustomerReport);
      let respond!: (report: CustomerReportResponse) => void;
      api.mockResolvedValue(baseReport()).mockReturnValueOnce(new Promise(resolve => { respond = resolve; }));
      await render('/reports/customers?offset=0');
      expect(api).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requestedRange: null }));
      const field = container.querySelector<HTMLInputElement>('#customer-report-search')!;
      const form = field.form!;
      const status = form.querySelector<HTMLSelectElement>('[name="status"]')!;
      status.value = 'inactive';
      field.focus();
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Kuzey ');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => respond(baseReport()));
      const range = { from: '2026-07-01', to: '2026-07-31' };
      expect(api).toHaveBeenLastCalledWith(expect.objectContaining({ requestedRange: range, search: '' }));
      expect(container.querySelector('#customer-report-search')).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('Kuzey ');
      expect(status.value).toBe('inactive');
      expect(new FormData(form).get('from')).toBe(range.from);
      expect(new FormData(form).get('to')).toBe(range.to);
      api.mockClear();
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(api).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        requestedRange: range, search: 'Kuzey', status: null,
      }));
      expect(document.activeElement).toBe(field);
    } finally { vi.useRealTimers(); }
  });

  it('keeps a newer edit when the clear navigation finishes', async () => {
    vi.useFakeTimers();
    try {
      const api = vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
      await render('/reports/customers?from=2026-07-01&to=2026-07-31&search=Kuzey&offset=0');
      const field = container.querySelector<HTMLInputElement>('#customer-report-search')!;
      await act(async () => {
        container.querySelector<HTMLButtonElement>('.report-query button')!.click();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Ege');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(field.value).toBe('Ege');
      expect(document.activeElement).toBe(field);
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(api.mock.calls.map(([input]) => input.search)).toEqual(['Kuzey', '', 'Ege']);
    } finally { vi.useRealTimers(); }
  });

  it('searches on typing, preserves focus and filter drafts, and clears without a second request', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(getCustomerReport).mockImplementation(async input =>
        baseReport({ items: input.search ? [inactiveRow] : [activeRow], total: 1, offset: 0 }));
      await render('/reports/customers?from=2026-07-01&to=2026-07-31&status=active&offset=6');
      const field = container.querySelector<HTMLInputElement>('input[name="search"]')!;
      const status = container.querySelector<HTMLSelectElement>('select[name="status"]')!;
      status.value = 'inactive';
      field.focus();
      const type = (text: string) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      vi.mocked(getCustomerReport).mockClear();
      await type('Has');
      await type('Hastane ');
      await act(async () => vi.advanceTimersByTimeAsync(299));
      expect(getCustomerReport).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(getCustomerReport).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        search: 'Hastane', status: 'active', offset: 0, requestedRange: { from: '2026-07-01', to: '2026-07-31' },
      }));
      expect(container.textContent).toContain('Hastane B');
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('Hastane ');
      expect(status.value).toBe('inactive');
      await type('Hastane B');
      await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
      expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Hastane B', status: 'active' }));
      await type('yeni');
      await act(async () => container.querySelector<HTMLButtonElement>('.report-query button')!.click());
      await act(async () => vi.advanceTimersByTimeAsync(400));
      expect(getCustomerReport).toHaveBeenCalledTimes(3);
      expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({ search: '', status: 'active' }));
      expect(field.value).toBe('');
      expect(document.activeElement).toBe(field);
      expect(status.value).toBe('inactive');
    } finally { vi.useRealTimers(); }
  });

  it('applies filters on explicit submit and resets the offset', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&offset=50');
    const searchInput = container.querySelector<HTMLInputElement>('input[name="search"]')!;
    searchInput.value = 'Hastane';
    await act(async () => {
      searchInput.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({
      search: 'Hastane', status: null, customerType: null, offset: 0,
    }));
  });

  it('reset filters clears search, status, and type but preserves from/to', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
    function Location() { return <output data-location>{useLocation().search}</output>; }
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/reports/customers?from=2026-07-01&to=2026-07-31&search=Klinik&status=active&customerType=clinic&offset=50']}>
          <CustomerReport />
          <Location />
        </MemoryRouter>,
      );
    });
    await act(async () => { await Promise.resolve(); });
    const reset = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Filtreleri sıfırla'));
    await act(async () => { reset!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(container.querySelector('[data-location]')?.textContent).toBe(
      '?from=2026-07-01&to=2026-07-31&offset=0',
    );
    expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({
      search: '', status: null, customerType: null, offset: 0,
    }));
  });

  it('offers recovery when the page is empty but records exist, without loops', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(
      baseReport({ total: 2, limit: 6, offset: 6, items: [] }),
    );
    function Location() { return <output data-location>{useLocation().search}</output>; }
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/reports/customers?from=2026-07-01&to=2026-07-31&offset=6']}>
          <CustomerReport />
          <Location />
        </MemoryRouter>,
      );
    });
    await act(async () => { await Promise.resolve(); });
    expect(container.textContent).toContain('Bu sayfada gösterilecek kayıt kalmadı.');
    expect(container.textContent).not.toContain('Henüz müşteri kaydı yok.');
    expect(container.textContent).not.toContain('Filtrelere uygun müşteri bulunamadı.');
    const recover = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Önceki sayfaya dön'))!;
    await act(async () => { recover.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(container.querySelector('[data-location]')?.textContent).toBe(
      '?from=2026-07-01&to=2026-07-31&offset=0',
    );
    expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
  });

  it('recovers an out-of-range page directly to the last six-record page', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(
      baseReport({ total: 13, limit: 6, offset: 48, items: [] }),
    );
    function Location() { return <output data-location>{useLocation().search}</output>; }
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/reports/customers?from=2026-07-01&to=2026-07-31&offset=48']}>
          <CustomerReport />
          <Location />
        </MemoryRouter>,
      );
    });
    await act(async () => { await Promise.resolve(); });
    const recover = [...container.querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Önceki sayfaya dön'))!;
    await act(async () => { recover.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(container.querySelector('[data-location]')?.textContent).toBe(
      '?from=2026-07-01&to=2026-07-31&offset=12',
    );
    expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({
      offset: 12, limit: 6,
    }));
  });

  it('paginates report customers with a six-record server page and a readable summary', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport({ total: 13, limit: 6 }));
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&offset=0');
    const pagination = container.querySelector('.servora-list-pagination');
    expect(pagination).not.toBeNull();
    expect(pagination?.getAttribute('aria-label')).toBe('Müşteri operasyon sayfaları');
    expect(pagination?.textContent).toContain('Sayfa 1 / 3');
    expect(pagination?.textContent).toContain('Toplam 13 müşteri');
    expect(getCustomerReport).toHaveBeenCalledWith(expect.objectContaining({ limit: 6, offset: 0 }));
  });

  it('hides pagination when only one page exists', async () => {
    vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&offset=0');
    expect(container.querySelector('.servora-list-pagination')).toBeNull();
  });

  it('renders the shared date presets disabled until the organization timezone resolves', async () => {
    vi.mocked(getCustomerReport).mockReturnValue(new Promise<never>(() => {}));
    await render('/reports/customers?from=2026-07-01&to=2026-07-31&offset=0');
    const presets = [...container.querySelectorAll<HTMLButtonElement>('.report-preset-button')]
      .map((button) => button.textContent);
    expect(presets).toEqual(['Bugün', 'Son 7 gün', 'Son 30 gün', 'Bu ay']);
    for (const button of container.querySelectorAll<HTMLButtonElement>('.report-preset-button')) {
      expect(button.disabled).toBe(true);
    }
  });

  it('applies a preset with the resolved timezone, preserving filters and resetting the offset', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T10:00:00.000Z'));
    try {
      vi.mocked(getCustomerReport).mockResolvedValue(baseReport());
      function Location() { return <output data-location>{useLocation().search}</output>; }
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={['/reports/customers?from=2026-07-01&to=2026-07-31&search=Klinik&status=active&customerType=clinic&offset=50']}>
            <CustomerReport />
            <Location />
          </MemoryRouter>,
        );
      });
      await act(async () => { await Promise.resolve(); });

      const presets = [...container.querySelectorAll<HTMLButtonElement>('.report-preset-button')]
        .map((button) => button.textContent);
      expect(presets).toEqual(['Bugün', 'Son 7 gün', 'Son 30 gün', 'Bu ay']);
      for (const button of container.querySelectorAll<HTMLButtonElement>('.report-preset-button')) {
        expect(button.disabled).toBe(false);
      }

      const last7 = [...container.querySelectorAll<HTMLButtonElement>('.report-preset-button')]
        .find((button) => button.textContent === 'Son 7 gün')!;
      const expected = resolveDatePreset('last7', 'Europe/Istanbul',
        new Date('2026-07-15T10:00:00.000Z'));
      vi.mocked(getCustomerReport).mockClear();
      await act(async () => {
        last7.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-location]')?.textContent).toBe(
        `?from=${expected.from}&to=${expected.to}&search=Klinik&status=active&customerType=clinic&offset=0`,
      );
      expect(getCustomerReport).toHaveBeenLastCalledWith(expect.objectContaining({
        search: 'Klinik', status: 'active', customerType: 'clinic',
        requestedRange: { from: expected.from, to: expected.to }, offset: 0,
      }));
    } finally {
      vi.useRealTimers();
    }
  });
});