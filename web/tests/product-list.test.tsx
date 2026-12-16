/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDesktopMatchMedia } from './antd-match-media';

import {
  ProductListView,
  ProductListScreen,
  productFiltersFromParams,
  updateProductSearchParams,
  type ProductListState,
} from '../src/ProductList';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { Product } from '../src/services/products-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

stubDesktopMatchMedia();

const manager: CurrentUser = { id: 'manager-1', organizationId: 'org-1', name: 'Murat', email: 'murat@example.com', role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1 };
const staff: CurrentUser = { ...manager, id: 'staff-1', name: 'Ayşe', role: 'STAFF' };
const admin: CurrentUser = { ...manager, id: 'admin-1', name: 'Deniz', role: 'ADMIN' };
const product: Product = {
  id: 'product-1', organizationId: 'org-1', name: 'Dental İmplant Seti', sku: 'IMP-01',
  brand: 'Servora', category: 'İmplant', model: 'M1', unit: 'set', referencePrice: 1250,
  isActive: true, version: 1, createdAt: '2026-07-13T08:00:00.000Z', updatedAt: '2026-07-13T08:00:00.000Z',
};

function render(state: ProductListState, user = manager, hasFilters = false) {
  return renderToStaticMarkup(<MemoryRouter><ProductListView state={state} user={user} hasFilters={hasFilters}
    filters={{}} onFilterChange={() => {}} onRetry={() => {}} /></MemoryRouter>);
}

describe('Product list', () => {
  it('renders explicit loading, empty, no-results, retry, and forbidden states', () => {
    expect(render({ kind: 'loading' })).toContain('aria-busy="true"');
    expect(render({ kind: 'ready', page: { items: [], total: 0, limit: 6, offset: 0 } })).toContain('Henüz ürün kaydı yok');
    expect(render({ kind: 'ready', page: { items: [], total: 0, limit: 6, offset: 0 } }, manager, true)).toContain('Filtrelere uygun ürün bulunamadı');
    const retry = render({ kind: 'error', code: 'NETWORK_ERROR', message: 'Bağlantı kurulamadı.', retryable: true });
    expect(retry).toContain('role="alert"'); expect(retry).toContain('Tekrar dene');
    const forbidden = render({ kind: 'error', code: 'FORBIDDEN', message: 'Yetkiniz yok.', retryable: false });
    expect(forbidden).toContain('Bu alana erişim yetkiniz yok'); expect(forbidden).not.toContain('Tekrar dene');
  });

  it('treats empty catalog without a query as the initial catalog state', () => {
    const filters = productFiltersFromParams(new URLSearchParams());
    const html = renderToStaticMarkup(<MemoryRouter><ProductListView state={{ kind: 'ready', page: { items: [], total: 0, limit: 6, offset: 0 } }}
      user={manager} filters={filters} hasFilters={false} onFilterChange={() => {}} onRetry={() => {}} /></MemoryRouter>);
    expect(html).toContain('Henüz ürün kaydı yok');
    expect(html).not.toContain('Filtrelere uygun ürün bulunamadı');
  });

  it('uses semantic structured rows with visible operational labels', () => {
    const html = render({ kind: 'ready', page: { items: [product], total: 1, limit: 6, offset: 0 } });
    expect(html).toContain('<ul'); expect(html).toContain('<article');
    expect(html).toContain('Dental İmplant Seti'); expect(html).toContain('İmplant');
    expect(html).toContain('SKU'); expect(html).toContain('IMP-01');
    expect(html).toContain('Birim'); expect(html).toContain('set');
    expect(html).toContain('/products/product-1');
    expect(html).toContain('product-list-card');
    expect(html).toContain('product-title-link');
    expect(html).not.toContain('Ürünü aç');
    expect(html).not.toContain('Aktif');
    expect(html).not.toContain('Pasif');
    expect(html).not.toContain('product-status');
  });

  it('keeps Staff read-only and gives every role one row-level navigation target', () => {
    const ready = { kind: 'ready', page: { items: [], total: 0, limit: 6, offset: 0 } } as const;
    expect(render(ready, staff)).not.toContain('Yeni ürün');
    expect(render(ready, manager)).toContain('Yeni ürün');
    for (const role of [staff, manager, admin]) {
      const html = render({ kind: 'ready', page: { items: [product], total: 1, limit: 6, offset: 0 } }, role);
      // Record commands (edit, permanent delete) live on the product detail
      // page; a list row never carries a destructive control (UI audit F-15).
      expect(html).not.toContain('ürününü düzenle');
      expect(html).not.toContain('ürününü sil');
      expect(html).not.toContain('product-row-commands');
      expect(html).not.toContain('>Sil<');
      expect(html.match(/href="\/products\/product-1"/g) ?? []).toHaveLength(1);
      expect(html).toContain('product-title-link');
      expect(html).toContain('product-list-card');
    }
  });

  it('keeps one semantic route heading without the redundant catalog eyebrow', () => {
    const html = render({ kind: 'ready', page: { items: [], total: 0, limit: 6, offset: 0 } });
    expect(html).toContain('<h1');
    expect(html).toContain('page-header-title');
    expect(html).toContain('>Ürünler</h1>');
    expect(html).not.toContain('Ürün kataloğu');
  });

  it('restores q/offset from the URL and resets offset when search changes', () => {
    expect(productFiltersFromParams(new URLSearchParams('q=implant&status=inactive&offset=50')))
      .toEqual({ q: 'implant', offset: 48 });
    expect(productFiltersFromParams(new URLSearchParams('offset=25'))).toEqual({ offset: 24 });
    expect(updateProductSearchParams(new URLSearchParams('q=implant&offset=50'), 'q', 'vida').toString())
      .toBe('q=vida');
  });

  it('shows explicit previous and next controls from page metadata', () => {
    const html = render({ kind: 'ready', page: { items: [product], total: 80, limit: 6, offset: 6 } });
    expect(html).toContain('Sayfa 2 / 14');
    expect(html).toContain('Toplam 80 ürün');
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function page(items: Product[], offset = 0, total = items.length) {
  return { items, total, limit: 6, offset };
}

function change(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('routed Product list screen', () => {
  let container: HTMLDivElement; let root: Root;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  async function mount(initialEntry: string, load: Parameters<typeof ProductListScreen>[0]['load']) {
    const router = createMemoryRouter([{ path: '/products', element: <ProductListScreen user={manager} load={load} /> }], { initialEntries: [initialEntry] });
    await act(async () => root.render(<RouterProvider router={router} />));
    return router;
  }

  it('keeps focused search operable through multi-character pending refetches and ignores stale results', async () => {
    vi.useFakeTimers();
    const older = deferred<ReturnType<typeof page>>(); const latest = deferred<ReturnType<typeof page>>();
    const load = vi.fn().mockResolvedValueOnce(page([])).mockReturnValueOnce(older.promise).mockReturnValueOnce(latest.promise);
    const router = await mount('/products', load); await act(async () => { await Promise.resolve(); });
    const search = container.querySelector('#product-search') as HTMLInputElement; search.focus();

    await act(async () => change(search, 'i'));
    expect(router.state.location.search).toBe('?q=i'); expect(document.activeElement).toBe(search);
    expect(container.querySelector('#product-search')).toBe(search);
    expect(container.querySelector('.product-results')?.getAttribute('aria-busy')).toBe('true');

    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => change(search, 'im'));
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(router.state.location.search).toBe('?q=im'); expect(document.activeElement).toBe(search);
    await act(async () => latest.resolve(page([{ ...product, id: 'latest', name: 'İmplant' }])));
    await act(async () => older.resolve(page([{ ...product, id: 'older', name: 'Eski sonuç' }])));
    expect(container.textContent).toContain('İmplant'); expect(container.textContent).not.toContain('Eski sonuç');
  });

  it('resets offset for search changes and writes pagination to the URL', async () => {
    const load = vi.fn().mockImplementation(async (filters: { offset?: number; status?: string }) => {
      expect(filters.status).toBe('active');
      return page([product], filters.offset ?? 0, 80);
    });
    const router = await mount('/products?q=implant&offset=6', load); await act(async () => { await Promise.resolve(); });
    const search = container.querySelector('#product-search') as HTMLInputElement;
    await act(async () => change(search, 'vida')); await act(async () => { await Promise.resolve(); });
    await act(async () => { search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(router.state.location.search).toBe('?q=vida');
    await act(async () => (container.querySelector('.product-pagination [class*="pagination-next"] button') as HTMLButtonElement).click());
    expect(router.state.location.search).toBe('?q=vida&offset=6');
  });

  it('coalesces typing, submits once on Enter and cancels a pending read on clear', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/products?offset=6', load);
    const field = container.querySelector<HTMLInputElement>('#product-search')!;
    expect(field.parentElement?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    for (const value of ['İ', 'İm', 'İmplant']) {
      await act(async () => change(field, value));
      await act(async () => vi.advanceTimersByTimeAsync(180));
    }
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'İmplant' }));
    expect(router.state.location.search).not.toContain('offset');
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => change(field, 'Başka'));
    await act(async () => container.querySelector<HTMLButtonElement>('.list-search-field button')!.click());
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(document.activeElement).toBe(field);
    expect(router.state.location.search).toBe('');
    expect(load).toHaveBeenCalledTimes(3);
    expect(load.mock.lastCall?.[0].q).toBeUndefined();
  });

  it('waits for composed input before searching and never submits unfinished text', async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(page([]));
    await mount('/products', load);
    const field = container.querySelector<HTMLInputElement>('#product-search')!;
    await act(async () => { field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); });
    await act(async () => change(field, 'İ'));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'İ' })); });
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(load).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'İ' }));
  });

  it('retries a routed request and classifies empty response as initial-empty', async () => {
    const request = deferred<ReturnType<typeof page>>(); const load = vi.fn().mockReturnValueOnce(request.promise).mockResolvedValueOnce(page([]));
    await mount('/products', load);
    await act(async () => request.reject(new Error('Bağlantı kurulamadı.')));
    const retry = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Tekrar dene') as HTMLButtonElement;
    expect(retry).toBeTruthy(); await act(async () => retry.click()); await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledTimes(2); expect(container.textContent).toContain('Henüz ürün kaydı yok');
    expect(container.textContent).not.toContain('Filtrelere uygun ürün bulunamadı');
  });

  it('navigates from the whole row and keeps the title link as the keyboard target', async () => {
    const load = vi.fn().mockResolvedValue(page([product]));
    const router = createMemoryRouter([
      { path: '/products', element: <ProductListScreen user={manager} load={load} /> },
      { path: '/products/:productId', element: <div>Ürün detayı</div> },
    ], { initialEntries: ['/products'] });
    await act(async () => root.render(<RouterProvider router={router} />));
    await act(async () => { await Promise.resolve(); });
    const row = container.querySelector('.product-list-card') as HTMLElement;
    const title = container.querySelector('.product-title-link') as HTMLAnchorElement;
    expect(title.getAttribute('href')).toBe('/products/product-1');
    expect(row.getAttribute('tabindex')).toBeNull();
    expect(row.getAttribute('role')).toBeNull();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => row.click());
    expect(router.state.location.pathname).toBe('/products/product-1');
  });

  it('clears product search from toolbar clear button and empty-state action', async () => {
    const load = vi.fn().mockResolvedValue(page([]));
    const router = await mount('/products?q=implant', load);
    await act(async () => { await Promise.resolve(); });
    const emptyClear = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Aramayı temizle');
    expect(emptyClear).toBeTruthy();
    const toolbarClear = container.querySelector<HTMLButtonElement>('.list-search-field button[aria-label="Aramayı temizle"]');
    expect(toolbarClear).toBeTruthy();
    await act(async () => toolbarClear!.click());
    expect(router.state.location.search).toBe('');
  });
});
