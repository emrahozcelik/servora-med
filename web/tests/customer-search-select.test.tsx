/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConfigProvider } from 'antd';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CUSTOMER_SEARCH_DEBOUNCE_MS,
  CUSTOMER_SEARCH_PAGE_SIZE,
  CustomerSearchSelect,
} from '../src/jobs/CustomerSearchSelect';
import type { CustomerSummary } from '../src/services/crm-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const crm = vi.hoisted(() => ({ listCustomers: vi.fn(), getCustomer: vi.fn() }));

vi.mock('../src/services/crm-api', async (original) => ({
  ...await original<typeof import('../src/services/crm-api')>(),
  listCustomers: crm.listCustomers,
  getCustomer: crm.getCustomer,
}));

function makeSummary(index: number, overrides: Partial<CustomerSummary> = {}): CustomerSummary {
  return {
    id: `customer-${index}`,
    organizationId: 'org-1',
    name: `Müşteri ${index}`,
    customerType: 'clinic',
    taxNumber: null,
    phone: `053200000${String(index).padStart(2, '0')}`,
    email: null,
    city: 'İstanbul',
    district: null,
    address: null,
    assignedStaffUserId: null,
    status: 'active',
    version: 1,
    assignedStaffName: null,
    primaryContact: null,
    ...overrides,
  };
}

function page(items: CustomerSummary[], total: number, offset = 0) {
  return { items, total, limit: CUSTOMER_SEARCH_PAGE_SIZE, offset };
}

describe('CustomerSearchSelect shared remote selector', () => {
  let root: Root;
  let host: HTMLDivElement;
  let onChange: ReturnType<typeof vi.fn>;
  let onCustomerResolved: ReturnType<typeof vi.fn>;
  let onReadyChange: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({
      matches: false, media: '', onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    crm.listCustomers.mockResolvedValue(page([], 0));
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    onChange = vi.fn();
    onCustomerResolved = vi.fn();
    onReadyChange = vi.fn();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.querySelectorAll('.ant-select-dropdown').forEach((node) => node.remove());
    vi.unstubAllGlobals();
  });

  async function renderSelector(props: {
    filterContext?: { onAccessError: () => void };
    value?: string; pinnedCustomer?: CustomerSummary | null; allowClear?: boolean;
    invalid?: boolean; describedBy?: string;
    clearValueWhenMissing?: boolean; isEligible?: (customer: CustomerSummary) => boolean;
  } = {}) {
    await act(async () => {
      root.render(
        <ConfigProvider>
          <label htmlFor="customer-search">Müşteri</label>
          <CustomerSearchSelect
            id="customer-search"
            filterContext={props.filterContext}
            value={props.value ?? ''}
            onChange={onChange}
            onCustomerResolved={onCustomerResolved}
            pinnedCustomer={props.pinnedCustomer}
            onReadyChange={onReadyChange}
            allowClear={props.allowClear}
            invalid={props.invalid}
            describedBy={props.describedBy}
            clearValueWhenMissing={props.clearValueWhenMissing}
            isEligible={props.isEligible}
          />
          {props.describedBy && <span id={props.describedBy} className="field-error">Hata</span>}
        </ConfigProvider>,
      );
    });
    await flush();
  }

  async function flush() {
    await act(async () => { await Promise.resolve(); });
  }

  async function settleDebounce() {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, CUSTOMER_SEARCH_DEBOUNCE_MS + 120));
    });
    await flush();
  }

  function openDropdown() {
    const selector = host.querySelector('.ant-select-content') as HTMLElement;
    selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    selector.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  async function open() {
    await act(async () => { openDropdown(); });
    await flush();
  }

  function typeSearch(text: string) {
    const input = host.querySelector('input.ant-select-input') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function search(text: string) {
    await act(async () => { typeSearch(text); });
    await settleDebounce();
  }

  function options() {
    return Array.from(document.querySelectorAll('.ant-select-item-option'));
  }

  function optionTitles() {
    return options().map((node) => node.textContent ?? '');
  }

  async function clickOption(index: number) {
    await act(async () => {
      options()[index]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      options()[index]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
  }

  function scrollDropdownToBottom() {
    const dropdown = document.querySelector('.ant-select-dropdown') as HTMLElement;
    // Ant Design 6.7 renamed the virtual-list classes (no `rc-virtual-list-*`);
    // keep the old selector as a fallback for earlier versions.
    const scroller = dropdown.querySelector<HTMLElement>('.ant-select-dropdown-list-holder')
      ?? dropdown.querySelector<HTMLElement>('[class*="virtual-list-holder"]')
      ?? dropdown;
    // jsdom has no layout, so its scrollTop is never clamped. Keep the offset
    // inside the rendered content height; an out-of-range value makes the
    // virtual list fall back to the first rows instead of scrolling.
    const filler = scroller.firstElementChild as HTMLElement | null;
    const contentHeight = Number.parseFloat(filler?.style.height ?? '0');
    const viewportHeight = Number.parseFloat(scroller.style.maxHeight || '0');
    scroller.scrollTop = Math.max(0, contentHeight - viewportHeight);
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
  }

  async function clickLoadMore() {
    const button = document.querySelector<HTMLButtonElement>('.customer-search-more button');
    expect(button).not.toBeNull();
    await act(async () => { button!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await flush();
  }
  it('loads only a bounded first page on open, without a full-catalog loop', async () => {
    crm.listCustomers.mockResolvedValue(page([makeSummary(1), makeSummary(2)], 2));
    await renderSelector();
    await open();
    await settleDebounce();
    expect(crm.listCustomers).toHaveBeenCalledTimes(1);
    expect(crm.listCustomers).toHaveBeenCalledWith({ limit: CUSTOMER_SEARCH_PAGE_SIZE, offset: 0 });
    expect(CUSTOMER_SEARCH_PAGE_SIZE).toBeLessThanOrEqual(50);
    expect(optionTitles().join(' ')).toContain('Müşteri 1');
    const offsets = crm.listCustomers.mock.calls.map((call) => (call[0] as { offset: number }).offset);
    expect(offsets).toEqual([0]);
  });

  it('sends the typed text as a server q query', async () => {
    crm.listCustomers.mockResolvedValue(page([], 0));
    await renderSelector();
    await open();
    await settleDebounce();
    crm.listCustomers.mockClear();
    crm.listCustomers.mockResolvedValue(page([makeSummary(7, { name: 'Denta Star' })], 1));
    await search('denta');
    expect(crm.listCustomers).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'denta', limit: CUSTOMER_SEARCH_PAGE_SIZE, offset: 0 }),
    );
    expect(optionTitles().join(' ')).toContain('Denta Star');
    const label = document.querySelector('.customer-search-popup .customer-option-label');
    expect(label?.firstElementChild?.textContent).toBe('Denta Star');
    expect(label?.querySelector('.customer-option-meta')?.textContent).toContain('0532');
  });

  it('debounces rapid typing into a single request with the final text', async () => {
    crm.listCustomers.mockResolvedValue(page([], 0));
    await renderSelector();
    await open();
    await settleDebounce();
    crm.listCustomers.mockClear();
    await act(async () => {
      typeSearch('d');
      await new Promise((resolve) => setTimeout(resolve, 60));
      typeSearch('de');
      await new Promise((resolve) => setTimeout(resolve, 60));
      typeSearch('den');
    });
    await settleDebounce();
    const queries = crm.listCustomers.mock.calls.map((call) => (call[0] as { q?: string }).q);
    expect(queries).toEqual(['den']);
  });

  it('removes stale choices before debounce and while waiting for the replacement page', async () => {
    let finish!: (value: ReturnType<typeof page>) => void;
    const pending = new Promise<ReturnType<typeof page>>(resolve => { finish = resolve; });
    crm.listCustomers.mockImplementation((filters: { q?: string }) => filters.q === 'Bursa'
      ? pending : Promise.resolve(page([makeSummary(1, { name: 'Ankara' })], 30)));
    await renderSelector();
    await open();
    expect(optionTitles().join(' ')).toContain('Ankara');
    await act(async () => typeSearch('Bursa'));
    expect(options()).toHaveLength(0);
    expect(document.querySelector('.customer-search-more')).toBeNull();
    await settleDebounce();
    expect(options()).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => finish(page([makeSummary(2, { name: 'Bursa' })], 1)));
    expect(optionTitles().join(' ')).toContain('Bursa');
    await clickOption(0);
    expect(onChange).toHaveBeenCalledExactlyOnceWith('customer-2');
  });

  it('does not restore stale choices after a replacement error', async () => {
    crm.listCustomers.mockResolvedValue(page([makeSummary(1, { name: 'Ankara' })], 30));
    await renderSelector();
    await open();
    crm.listCustomers.mockRejectedValue(new Error('offline'));
    await search('Bursa');
    expect(optionTitles().join(' ')).not.toContain('Ankara');
    expect(document.querySelector('.customer-search-more')).toBeNull();
    expect(document.body.textContent?.match(/Tekrar dene/g)).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();
    crm.listCustomers.mockResolvedValue(page([makeSummary(2, { name: 'Bursa' })], 1));
    await act(async () => document.querySelector<HTMLButtonElement>('.customer-search-empty button')!.click());
    expect(optionTitles().join(' ')).toContain('Bursa');
    expect(optionTitles().join(' ')).not.toContain('Ankara');
  });

  it('offers one retry for a failed search after an empty page and retries the same query', async () => {
    crm.listCustomers.mockResolvedValue(page([], 0));
    await renderSelector();
    await open();
    crm.listCustomers.mockRejectedValue(new Error('offline'));
    await search('Bursa');
    expect(document.body.textContent?.match(/Tekrar dene/g)).toHaveLength(1);
    expect(document.body.textContent).toContain('Arama sırasında bir sorun oluştu.');
    expect(document.body.textContent).not.toContain('Müşteriler yüklenemedi.');
    expect(document.body.textContent).not.toContain('Sonuç bulunamadı');
    crm.listCustomers.mockResolvedValue(page([makeSummary(2, { name: 'Bursa' })], 1));
    await act(async () => document.querySelector<HTMLButtonElement>('.customer-search-empty button')!.click());
    expect(crm.listCustomers).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Bursa', offset: 0 }));
    expect(optionTitles().join(' ')).toContain('Bursa');
    expect(document.body.textContent).not.toContain('Tekrar dene');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the initial retry accessible with the popup closed and avoids duplicating it on open', async () => {
    crm.listCustomers.mockRejectedValue(new Error('offline'));
    await renderSelector();
    expect(host.textContent).toContain('Müşteriler yüklenemedi.');
    expect(host.textContent).toContain('Tekrar dene');
    await open();
    expect(document.body.textContent?.match(/Tekrar dene/g)).toHaveLength(1);
    expect(document.body.textContent?.match(/Müşteriler yüklenemedi/g)).toHaveLength(1);
  });

  it('prevents a stale earlier response from overwriting a newer query', async () => {
    let resolveSlow!: (value: unknown) => void;
    const slow = new Promise((resolve) => { resolveSlow = resolve; });
    crm.listCustomers.mockImplementation((filters: { q?: string }) => {
      if ((filters.q ?? '') === 'den') return slow as Promise<never>;
      return Promise.resolve(page([makeSummary(9, { name: 'Denta Yeni' })], 1));
    });
    await renderSelector();
    await open();
    await settleDebounce();
    await act(async () => { typeSearch('den'); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, CUSTOMER_SEARCH_DEBOUNCE_MS + 120)); });
    await act(async () => { typeSearch('denta'); });
    await settleDebounce();
    await act(async () => { resolveSlow(page([makeSummary(1, { name: 'Eski Sonuç' })], 1)); });
    await flush();
    expect(optionTitles().join(' ')).toContain('Denta Yeni');
    expect(optionTitles().join(' ')).not.toContain('Eski Sonuç');
  });

  it('selects a customer and reports its summary', async () => {
    const summary = makeSummary(3, { name: 'Seçilen Klinik', assignedStaffUserId: 'staff-9' });
    crm.listCustomers.mockResolvedValue(page([summary], 1));
    await renderSelector();
    await open();
    await settleDebounce();
    await clickOption(0);
    expect(onChange).toHaveBeenCalledWith('customer-3');
    expect(onCustomerResolved).toHaveBeenCalledWith(expect.objectContaining({
      id: 'customer-3', assignedStaffUserId: 'staff-9',
    }));
  });

  it('keeps the selected customer visible after the query changes', async () => {
    const summary = makeSummary(3, { name: 'Seçilen Klinik' });
    crm.listCustomers.mockResolvedValue(page([summary], 1));
    await renderSelector();
    await open();
    await settleDebounce();
    await clickOption(0);
    crm.listCustomers.mockResolvedValue(page([makeSummary(8, { name: 'Başka Klinik' })], 1));
    await search('başka');
    const titles = optionTitles().join(' ');
    expect(titles).toContain('Seçilen Klinik');
    expect(titles).toContain('Başka Klinik');
  });

  it('clears the selection when allowed', async () => {
    const summary = makeSummary(3, { name: 'Seçilen Klinik' });
    crm.listCustomers.mockResolvedValue(page([summary], 1));
    await renderSelector({ value: 'customer-3', pinnedCustomer: summary, allowClear: true });
    expect(onCustomerResolved).toHaveBeenCalledWith(expect.objectContaining({ id: 'customer-3' }));
    const clear = host.querySelector('.ant-select-clear') as HTMLElement;
    expect(clear).not.toBeNull();
    await act(async () => {
      clear.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      clear.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(onChange).toHaveBeenCalledWith('');
    expect(onCustomerResolved).toHaveBeenCalledWith(null);
  });

  it('keeps a valid selection when a later search fails, with a retry path', async () => {
    const summary = makeSummary(3, { name: 'Seçilen Klinik' });
    crm.listCustomers.mockResolvedValue(page([summary], 1));
    await renderSelector();
    await open();
    await settleDebounce();
    await clickOption(0);
    crm.listCustomers.mockRejectedValue(new Error('ağ hatası'));
    await search('bozuk');
    expect(onChange).toHaveBeenCalledTimes(1);
    const titles = optionTitles().join(' ');
    expect(titles).toContain('Seçilen Klinik');
    expect(document.body.textContent ?? '').toContain('Tekrar dene');
    crm.listCustomers.mockResolvedValue(page([summary], 1));
    const retry = Array.from(document.querySelectorAll('.inline-action'))
      .find((node) => node.textContent === 'Tekrar dene') as HTMLElement;
    await act(async () => {
      retry.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
    expect(crm.listCustomers).toHaveBeenCalledWith(expect.objectContaining({ q: 'bozuk', offset: 0 }));
  });

  it('shows searching and no-result states when a pinned customer is selected', async () => {
    const summary = makeSummary(3, { name: 'Seçilen Klinik' });
    let finish!: (value: ReturnType<typeof page>) => void;
    const pending = new Promise<ReturnType<typeof page>>((resolve) => { finish = resolve; });
    crm.listCustomers.mockImplementation((filters: { q?: string }) => (
      filters.q === 'eslesmez' ? pending : Promise.resolve(page([summary], 1))
    ));
    await renderSelector({ value: 'customer-3', pinnedCustomer: summary });
    await open();
    await act(async () => { typeSearch('eslesmez'); });
    expect(document.querySelector('.customer-search-status')?.textContent).toBe('Aranıyor…');
    expect(optionTitles().join(' ')).toContain('Seçilen Klinik');
    await settleDebounce();
    expect(document.querySelector('.customer-search-status')?.textContent).toBe('Aranıyor…');
    await act(async () => { finish(page([], 0)); });
    await flush();
    expect(document.querySelector('.customer-search-status')?.textContent).toBe('Sonuç bulunamadı');
    await clickOption(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows an explicit no-result state and never auto-creates', async () => {
    crm.listCustomers.mockResolvedValue(page([], 0));
    await renderSelector();
    await open();
    await settleDebounce();
    await search('zzz-eslesen-yok');
    expect(document.body.textContent ?? '').toContain('Sonuç bulunamadı');
    expect(onChange).not.toHaveBeenCalled();
    expect(onCustomerResolved).not.toHaveBeenCalledWith(expect.objectContaining({ id: expect.anything() }));
  });

  it('paginates with load-more and deduplicates by id', async () => {
    const first = Array.from({ length: 20 }, (_, index) => makeSummary(index + 1));
    const second = [
      { ...makeSummary(20), name: 'KOPYA-20' },
      { ...makeSummary(19), name: 'KOPYA-19' },
      ...Array.from({ length: 5 }, (_, index) => makeSummary(index + 21)),
    ];
    crm.listCustomers.mockImplementation((filters: { offset: number }) => Promise.resolve(
      filters.offset === 0 ? page(first, 25, 0) : page(second, 25, 20),
    ));
    await renderSelector();
    await open();
    await settleDebounce();
    expect(document.body.textContent ?? '').toContain('Müşteri 1');
    await clickLoadMore();
    expect(crm.listCustomers).toHaveBeenCalledWith(
      expect.objectContaining({ limit: CUSTOMER_SEARCH_PAGE_SIZE, offset: 20 }),
    );
    // Ant Select virtualizes the appended rows; move the viewport to the
    // loaded part before checking the new item is actually visible.
    await act(async () => { scrollDropdownToBottom(); });
    await flush();
    // Appended page is reachable …
    expect(document.body.textContent ?? '').toContain('Müşteri 21');
    // … while duplicate ids keep their first occurrence (no KOPYA rows rendered).
    const scroller = document.querySelector('.ant-select-dropdown .ant-select-dropdown-list-holder')
      ?? document.querySelector<HTMLElement>('.ant-select-dropdown [class*="virtual-list-holder"]')
      ?? document.querySelector('.ant-select-dropdown') as HTMLElement;
    (scroller as HTMLElement).scrollTop = 0;
    await act(async () => { (scroller as HTMLElement).dispatchEvent(new Event('scroll', { bubbles: true })); });
    await flush();
    expect(document.body.textContent ?? '').not.toContain('KOPYA');
  });

  it('returns focus to the search input when the focused load-more button is removed', async () => {
    const first = Array.from({ length: 20 }, (_, index) => makeSummary(index + 1));
    let resolveNextPage!: (result: ReturnType<typeof page>) => void;
    const nextPage = new Promise<ReturnType<typeof page>>((resolve) => { resolveNextPage = resolve; });
    crm.listCustomers.mockImplementation(({ offset }: { offset: number }) =>
      offset === 0 ? Promise.resolve(page(first, 21)) : nextPage,
    );
    await renderSelector();
    await open();
    const input = host.querySelector('#customer-search');
    const loadMore = document.querySelector<HTMLButtonElement>('.customer-search-more button');
    expect(input).not.toBeNull();
    expect(loadMore).not.toBeNull();

    await act(async () => {
      loadMore!.focus();
      expect(document.activeElement).toBe(loadMore);
      loadMore!.click();
    });
    expect(document.body.textContent).toContain('Daha fazla müşteri yükleniyor…');
    expect(document.activeElement).toBe(input);

    await act(async () => { resolveNextPage(page([makeSummary(21)], 21, 20)); });
    expect(document.body.textContent).not.toContain('Daha fazla müşteri yükleniyor…');
    expect(document.activeElement).toBe(input);
  });

  it('keeps the linked customer pending when a populated page arrives first', async () => {
    let finish!: (customer: CustomerSummary) => void;
    crm.getCustomer.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    crm.listCustomers.mockResolvedValue(page([makeSummary(1)], 1));
    await renderSelector({ value: 'customer-5', filterContext: { onAccessError: vi.fn() } });
    expect(onReadyChange).not.toHaveBeenCalledWith(true);
    expect(host.textContent).not.toContain('Seçili müşteri bulunamadı');
    expect(host.textContent).toContain('Müşteri yükleniyor');
    await act(async () => finish(makeSummary(5)));
    expect(host.textContent).toContain('Müşteri 5');
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it.each([true, false])('retries the selected ID independently of the list (list first %s)', async listFirst => {
    let fail!: () => void;
    let finish!: () => void;
    crm.getCustomer.mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error('offline')); }))
      .mockResolvedValueOnce(makeSummary(5));
    crm.listCustomers.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(page([makeSummary(1)], 1)); }));
    await renderSelector({ value: 'customer-5', filterContext: { onAccessError: vi.fn() } });
    await act(async () => listFirst ? finish() : fail());
    await act(async () => listFirst ? fail() : finish());
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    const retry = host.querySelector<HTMLButtonElement>('.field-error button')!;
    await act(async () => retry.click());
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(crm.getCustomer).toHaveBeenLastCalledWith('customer-5');
    expect(crm.listCustomers).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Müşteri 5');
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it('shows a missing linked customer without a contradictory retryable load alert', async () => {
    const { ApiError } = await import('../src/services/api');
    crm.getCustomer.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'missing'));
    crm.listCustomers.mockResolvedValue(page([makeSummary(1)], 1));
    await renderSelector({ value: 'customer-gone', filterContext: { onAccessError: vi.fn() } });
    expect(host.textContent).toContain('Seçili müşteri bulunamadı');
    expect(host.textContent).not.toContain('Seçili müşteri yüklenemedi');
    expect(host.querySelector('.field-error')).toBeNull();
    expect(host.textContent).not.toContain('Tekrar dene');
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
  });

  it('shows a non-retryable missing alert outside filterContext when clearValueWhenMissing is unset', async () => {
    const { ApiError } = await import('../src/services/api');
    crm.getCustomer.mockRejectedValueOnce(new ApiError(404, 'NOT_FOUND', 'missing'));
    crm.listCustomers.mockResolvedValue(page([makeSummary(1)], 1));
    await renderSelector({ value: 'customer-gone' });
    expect(host.querySelector('.field-error')?.textContent).toBe('Seçili müşteri bulunamadı.');
    expect(host.textContent).not.toContain('Tekrar dene');
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
  });

  it('keeps the list retry separate when both requests fail', async () => {
    crm.getCustomer.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(makeSummary(5));
    crm.listCustomers.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(page([], 0));
    await renderSelector({ value: 'customer-5', filterContext: { onAccessError: vi.fn() } });
    expect(host.textContent).not.toContain('Seçili müşteri bulunamadı');
    const detailRetry = host.querySelector<HTMLButtonElement>('button[aria-label="Tekrar dene (seçili müşteri)"]')!;
    await act(async () => detailRetry.click());
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
    expect(crm.listCustomers).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Müşteriler yüklenemedi.');
    await act(async () => host.querySelector<HTMLButtonElement>('.field-error button')!.click());
    expect(crm.listCustomers).toHaveBeenCalledTimes(2);
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('Müşteri 5');
    expect(host.textContent).not.toContain('Tekrar dene');
  });

  it('resolves an initial customer through direct lookup without a catalog fetch', async () => {
    const summary = makeSummary(5, { name: 'Kayıtlı Müşteri' });
    crm.getCustomer.mockResolvedValue(summary);
    await renderSelector({ value: 'customer-5' });
    expect(crm.getCustomer).toHaveBeenCalledWith('customer-5');
    expect(crm.listCustomers).not.toHaveBeenCalledWith(
      expect.objectContaining({ limit: 200 }),
    );
    const loops = crm.listCustomers.mock.calls.filter(
      (call) => (call[0] as { offset: number }).offset > 0,
    );
    expect(loops).toEqual([]);
    expect(onCustomerResolved).toHaveBeenCalledWith(expect.objectContaining({ id: 'customer-5' }));
    expect(onReadyChange).toHaveBeenCalledWith(true);
  });

  it('pins a newly created customer even when the current query excludes it', async () => {
    const created = makeSummary(99, { name: 'Yeni Oluşan Klinik' });
    crm.listCustomers.mockResolvedValue(page([makeSummary(1)], 30));
    await renderSelector({ value: 'customer-99', pinnedCustomer: created });
    expect(crm.getCustomer).not.toHaveBeenCalled();
    await open();
    await settleDebounce();
    const titles = optionTitles().join(' ');
    expect(titles).toContain('Yeni Oluşan Klinik');
    expect(onCustomerResolved).toHaveBeenCalledWith(expect.objectContaining({ id: 'customer-99' }));
  });

  it('searches a large catalog with bounded requests and finds off-page items', async () => {
    const total = 500;
    crm.listCustomers.mockImplementation((filters: { q?: string; offset: number }) => {
      if (filters.q === 'derin-sonuc') {
        return Promise.resolve(page([makeSummary(499, { name: 'Derin Sonuç Klinik' })], 1));
      }
      const items = Array.from({ length: CUSTOMER_SEARCH_PAGE_SIZE }, (_, index) =>
        makeSummary(filters.offset + index + 1));
      return Promise.resolve(page(items, total, filters.offset));
    });
    await renderSelector();
    await open();
    await settleDebounce();
    const requestedRows = crm.listCustomers.mock.calls.reduce(
      (sum, call) => sum + ((call[0] as { limit: number }).limit ?? 0), 0,
    );
    expect(requestedRows).toBe(CUSTOMER_SEARCH_PAGE_SIZE);
    expect(options().length).toBeLessThanOrEqual(CUSTOMER_SEARCH_PAGE_SIZE);
    await search('derin-sonuc');
    expect(optionTitles().join(' ')).toContain('Derin Sonuç Klinik');
    // Even after loading several pages the rendered window stays bounded (virtualized).
    crm.listCustomers.mockImplementation((filters: { q?: string; offset: number }) => {
      const items = Array.from({ length: CUSTOMER_SEARCH_PAGE_SIZE }, (_, index) =>
        makeSummary(filters.offset + index + 1));
      return Promise.resolve(page(items, total, filters.offset));
    });
    await search('');
    await clickLoadMore();
    await clickLoadMore();
    expect(options().length).toBeLessThan(60);
  });

  it('clears a gone initial id instead of keeping a stale selection', async () => {
    const { ApiError } = await import('../src/services/api');
    crm.getCustomer.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Bulunamadı.'));
    await renderSelector({ value: 'customer-gone', clearValueWhenMissing: true });
    expect(crm.getCustomer).toHaveBeenCalledWith('customer-gone');
    expect(onChange).toHaveBeenCalledWith('');
    expect(onReadyChange).toHaveBeenCalledWith(true);
  });

  it('drops an ineligible initial customer the same way', async () => {
    const inactive = makeSummary(6, { name: 'Pasif Müşteri', status: 'inactive' });
    crm.getCustomer.mockResolvedValue(inactive);
    await renderSelector({
      value: 'customer-6',
      clearValueWhenMissing: true,
      isEligible: (customer) => customer.status !== 'inactive',
    });
    expect(onChange).toHaveBeenCalledWith('');
    expect(onCustomerResolved).toHaveBeenCalledWith(null);
  });

  it('wires combobox semantics and field-error association', async () => {    crm.listCustomers.mockResolvedValue(page([], 0));
    await renderSelector({ invalid: true, describedBy: 'customer-search-error' });
    const input = host.querySelector('input.ant-select-input') as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('customer-search-error');
    expect(host.querySelector('label[for="customer-search"]')).not.toBeNull();
    expect(document.activeElement === input || input.tabIndex >= -1).toBe(true);
  });
});
