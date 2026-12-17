/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDesktopMatchMedia } from './antd-match-media';

import { ProductSelect } from '../src/ProductSelect';
import type { Paginated, Product, ProductFilters } from '../src/services/products-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

stubDesktopMatchMedia();

const product = (id: string, name: string): Product => ({
  id, organizationId: 'org-1', name, sku: `${id}-sku`, brand: 'Dünya Dental',
  category: null, model: 'M1', unit: 'set', referencePrice: null, isActive: true,
  version: 1, createdAt: '2026-07-13T08:00:00.000Z', updatedAt: '2026-07-13T08:00:00.000Z',
});

const productOne = product('product-1', 'Dental İmplant');
const productTwo = product('product-2', 'Cerrahi Vida');
const productThree = product('product-3', 'Greft Seti');

function page(items: Product[], offset = 0, total = items.length, limit = 6): Paginated<Product> {
  return { items, total, limit, offset };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function input(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

function searchButton(container: HTMLElement) {
  return Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === 'Ürün ara') as HTMLButtonElement;
}

describe('ProductSelect', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('keeps labels and selected headings unique across snapshot and catalog instances', async () => {
    const snapshot = { id: 'historical', name: 'Historical bonding', sku: null, brand: 'Snapshot brand', model: null, unit: 'ml' };
    await act(async () => root.render(<>
      <ProductSelect selectedProducts={[snapshot]} onAdd={vi.fn()} onRemove={vi.fn()}
        renderQuantity={(item) => <span>{item.id} 5 ürün</span>} />
      <ProductSelect selected={productOne} onChange={vi.fn()} />
    </>));
    const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const label of container.querySelectorAll('label')) {
      expect(label.control?.closest('.product-select')).toBe(label.closest('.product-select'));
    }
    expect(container.textContent).toContain('Snapshot brand');
  });

  async function renderPicker(
    load: (filters: ProductFilters) => Promise<Paginated<Product>>,
    selectedProducts: Product[] = [],
    onAdd = vi.fn(),
    onRemove = vi.fn(),
  ) {
    await act(async () => root.render(
      <ProductSelect selectedProducts={selectedProducts} onAdd={onAdd} onRemove={onRemove} load={load} />,
    ));
    return { onAdd, onRemove };
  }

  async function search(value: string) {
    const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
    await act(async () => input(field, value));
    await act(async () => searchButton(container).click());
  }

  it('starts search-first without loading the catalogue', async () => {
    const load = vi.fn().mockResolvedValue(page([productOne]));
    await renderPicker(load);

    expect(load).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Arama yaparak ürün seçin.');
    expect(container.textContent).toContain('Ürünler');
    expect(container.querySelector('[data-product-id]')).toBeNull();
    expect(container.querySelector('.product-select-pagination')).toBeNull();
  });

  it('places search results directly below the search control and above selected products', async () => {
    await renderPicker(vi.fn().mockResolvedValue(page([productTwo])), [productOne]);
    await search('vida');

    const controls = container.querySelector('.product-select-search')!;
    const results = container.querySelector('.product-select-results')!;
    expect(controls.nextElementSibling).toBe(results);
    expect(results.compareDocumentPosition(container.querySelector('.product-select-selected')!))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(container.querySelector('[data-selected-product-id="product-1"]')).not.toBeNull();
  });

  it('shows idle guidance only when no product has been selected', async () => {
    const load = vi.fn();
    await renderPicker(load, [productOne]);
    expect(container.textContent).not.toContain('Arama yaparak ürün seçin.');
    await renderPicker(load);
    expect(container.textContent).toContain('Arama yaparak ürün seçin.');
  });

  it('returns focus to search after the compact accessible remove action without submitting', async () => {
    const onRemove = vi.fn();
    await renderPicker(vi.fn(), [productOne], vi.fn(), onRemove);
    const remove = container.querySelector(`[aria-label="Kaldır: ${productOne.name}"]`) as HTMLButtonElement;
    expect(remove.type).toBe('button');
    expect(remove.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    remove.focus();
    await act(async () => remove.click());
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(productOne.id);
    expect(document.activeElement).toBe(container.querySelector('.product-select input[type="search"]'));
  });

  it('preserves full long names, metadata and the actual product unit', async () => {
    const selected = { ...productOne, name: 'Uzun dental ürün adı '.repeat(10), model: 'LONGMODEL'.repeat(10), unit: 'ml' };
    await renderPicker(vi.fn(), [selected]);
    const row = container.querySelector('[data-selected-product-id]')!;
    expect(row.querySelector('strong')?.textContent).toBe(selected.name);
    expect(row.querySelector('small')?.textContent).toContain(selected.model);
    expect(row.querySelector('small')?.textContent).toContain('Birim ml');
    expect(row.textContent).not.toContain('adet');
    expect(row.querySelector('button')?.getAttribute('aria-label')).toBe(`Kaldır: ${selected.name}`);
  });

  it('keeps rendered quantities bound to product IDs when the selection order changes', async () => {
    const quantities = new Map([[productOne.id, 0.001], [productTwo.id, 0.5]]);
    async function render(selectedProducts: Product[]) {
      await act(async () => root.render(<ProductSelect selectedProducts={selectedProducts}
        onAdd={vi.fn()} onRemove={vi.fn()} renderQuantity={(selected) => <input
          type="number" aria-label={`Miktar: ${selected.name}`} value={quantities.get(selected.id)} readOnly />} />));
    }
    await render([productOne, productTwo]);
    await render([productTwo, productOne]);
    const rows = Array.from(container.querySelectorAll('[data-selected-product-id]'));
    expect(rows.map((row) => row.getAttribute('data-selected-product-id'))).toEqual([productTwo.id, productOne.id]);
    expect(rows.map((row) => (row.querySelector('input') as HTMLInputElement).value)).toEqual(['0.5', '0.001']);
  });

  it('searches with limit 6 and renders at most 6 results', async () => {
    const results = Array.from({ length: 6 }, (_, index) => product(`product-${index}`, `Ürün ${index}`));
    const load = vi.fn().mockResolvedValue(page(results, 0, 12));
    await renderPicker(load);
    await search('implant');

    expect(load).toHaveBeenCalledWith({ status: 'active', q: 'implant', limit: 6, offset: 0 });
    expect(container.querySelectorAll('[data-product-id]')).toHaveLength(6);
    expect(container.textContent).toContain('Sayfa 1 / 2');
  });

  it('pages server results at the bounded page size', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(page(Array.from({ length: 6 }, (_, index) => product(`first-${index}`, `İlk ${index}`)), 0, 17))
      .mockResolvedValueOnce(page([product('page-2', 'İkinci sayfa')], 6, 17));
    await renderPicker(load);
    await search('vida');
    await act(async () => (Array.from(container.querySelectorAll('button'))
      .find((button) => button.closest('[class*="pagination-next"]') !== null) as HTMLButtonElement).click());

    expect(load).toHaveBeenLastCalledWith({ status: 'active', q: 'vida', limit: 6, offset: 6 });
    expect(container.textContent).toContain('İkinci sayfa');
    expect(container.textContent).toContain('Sayfa 2 / 3');
  });

  it('commits selection, clears the query, and closes results', async () => {
    const load = vi.fn().mockResolvedValue(page([productOne]));
    const { onAdd } = await renderPicker(load);
    await search('implant');
    await act(async () => (container.querySelector('[data-product-id="product-1"]') as HTMLButtonElement).click());

    expect(onAdd).toHaveBeenCalledWith(productOne);
    expect((container.querySelector('.product-select input[type="search"]') as HTMLInputElement).value).toBe('');
    expect(container.querySelector('.product-select-list')).toBeNull();

    await act(async () => root.render(
      <ProductSelect selectedProducts={[productOne]} onAdd={onAdd} onRemove={vi.fn()} load={load} />,
    ));
    expect(container.textContent).toContain('Seçilen ürünler');
    expect(container.querySelector('[data-selected-product-id="product-1"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Kaldır: Dental İmplant"]')).toBeTruthy();
  });

  it('preserves the legacy single-selection consumer contract', async () => {
    const load = vi.fn().mockResolvedValue(page([productTwo]));
    const onChange = vi.fn();
    await act(async () => root.render(
      <ProductSelect selected={productOne} onChange={onChange} load={load} />,
    ));
    expect(container.querySelector('input[name="productId"]')?.getAttribute('value')).toBe('product-1');
    expect(container.querySelector('[data-selected-product-id="product-1"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Kaldır: Dental İmplant"]')).toBeNull();

    await search('vida');
    await act(async () => (container.querySelector('[data-product-id="product-2"]') as HTMLButtonElement).click());
    expect(onChange).toHaveBeenCalledWith(productTwo);
  });

  it('supports multiple distinct products and disables a duplicate', async () => {
    const load = vi.fn().mockImplementation(({ q }: ProductFilters) => {
      if (q === 'vida') return Promise.resolve(page([productTwo]));
      if (q === 'greft') return Promise.resolve(page([productThree]));
      return Promise.resolve(page([productOne]));
    });
    const { onAdd } = await renderPicker(load);

    await search('implant');
    await act(async () => (container.querySelector('[data-product-id="product-1"]') as HTMLButtonElement).click());
    await act(async () => root.render(
      <ProductSelect selectedProducts={[productOne]} onAdd={onAdd} onRemove={vi.fn()} load={load} />,
    ));
    await search('vida');
    await act(async () => (container.querySelector('[data-product-id="product-2"]') as HTMLButtonElement).click());
    await act(async () => root.render(
      <ProductSelect selectedProducts={[productOne, productTwo]} onAdd={onAdd} onRemove={vi.fn()} load={load} />,
    ));
    await search('greft');
    await act(async () => (container.querySelector('[data-product-id="product-3"]') as HTMLButtonElement).click());
    expect(onAdd).toHaveBeenCalledTimes(3);

    await act(async () => root.render(
      <ProductSelect selectedProducts={[productOne, productTwo, productThree]} onAdd={onAdd} onRemove={vi.fn()} load={load} />,
    ));
    await search('implant');
    const duplicate = container.querySelector('[data-product-id="product-1"]') as HTMLButtonElement;
    expect(duplicate.disabled).toBe(true);
    expect(duplicate.textContent).toContain('Eklendi');
    await act(async () => duplicate.click());
    expect(onAdd).toHaveBeenCalledTimes(3);
  });

  it('removes only the requested selected product', async () => {
    const onRemove = vi.fn();
    await renderPicker(vi.fn().mockResolvedValue(page([])), [productOne, productTwo], vi.fn(), onRemove);

    await act(async () => (container.querySelector('[aria-label="Kaldır: Dental İmplant"]') as HTMLButtonElement).click());
    expect(onRemove).toHaveBeenCalledWith('product-1');
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('keeps selected products visible while a new search and page are active', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(page([productThree], 0, 9))
      .mockResolvedValueOnce(page([productTwo], 6, 9));
    await renderPicker(load, [productOne]);
    await search('greft');
    expect(container.querySelector('[data-selected-product-id="product-1"]')).toBeTruthy();
    await act(async () => (Array.from(container.querySelectorAll('button'))
      .find((button) => button.closest('[class*="pagination-next"]') !== null) as HTMLButtonElement).click());
    expect(container.querySelector('[data-selected-product-id="product-1"]')).toBeTruthy();
    expect(container.textContent).toContain('Cerrahi Vida');
  });

  it('does not let a stale response replace newer results or reopen after selection', async () => {
    const first = deferred<Paginated<Product>>();
    const second = deferred<Paginated<Product>>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { onAdd } = await renderPicker(load);

    await search('matrix');
    await search('cycles');
    await act(async () => second.resolve(page([productTwo])));
    await act(async () => first.resolve(page([productOne])));

    expect(container.textContent).toContain('Cerrahi Vida');
    expect(container.textContent).not.toContain('Dental İmplant');
    await act(async () => (container.querySelector('[data-product-id="product-2"]') as HTMLButtonElement).click());
    expect(onAdd).toHaveBeenCalledWith(productTwo);
    expect(container.querySelector('.product-select-list')).toBeNull();
    expect((container.querySelector('.product-select input[type="search"]') as HTMLInputElement).value).toBe('');
  });

  it('keeps loading, error, retry, and no-results states operable', async () => {
    const pending = deferred<Paginated<Product>>();
    const load = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page([]));
    await renderPicker(load);
    await search('bulunmaz');
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    await act(async () => pending.reject(new Error('Bağlantı kurulamadı.')));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Bağlantı kurulamadı.');
    await act(async () => (Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Tekrar dene') as HTMLButtonElement).click());
    expect(container.textContent).toContain('Aramanıza uygun aktif ürün bulunamadı.');
  });

  it('submits the same search through the native Enter key', async () => {
    const load = vi.fn().mockResolvedValue(page([productOne]));
    await renderPicker(load);
    const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
    await act(async () => {
      input(field, 'implant');
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(load).toHaveBeenCalledWith({ status: 'active', q: 'implant', limit: 6, offset: 0 });
  });

  it('withdraws old products and paging as soon as the search text changes', async () => {
    vi.useFakeTimers();
    try {
      const pending = deferred<Paginated<Product>>();
      const load = vi.fn().mockResolvedValueOnce(page([productOne], 0, 12)).mockReturnValueOnce(pending.promise);
      const { onAdd } = await renderPicker(load, [productThree]);
      await search('implant');
      const field = container.querySelector<HTMLInputElement>('input[type="search"]')!;
      expect(container.querySelector('[data-product-id="product-1"]')).not.toBeNull();
      await act(async () => input(field, 'vida'));
      expect(container.querySelector('[data-product-id], .product-select-pagination')).toBeNull();
      expect(container.querySelector('[data-selected-product-id="product-3"]')).not.toBeNull();
      expect(field.getAttribute('aria-busy')).toBe('true');
      await act(async () => vi.advanceTimersByTimeAsync(300));
      expect(container.querySelector('[data-product-id]')).toBeNull();
      expect(onAdd).not.toHaveBeenCalled();
      await act(async () => pending.resolve(page([productTwo])));
      await act(async () => container.querySelector<HTMLButtonElement>('[data-product-id="product-2"]')!.click());
      expect(onAdd).toHaveBeenCalledExactlyOnceWith(productTwo);
    } finally {
      vi.useRealTimers();
    }
  });

  it('searches as the user types after a short pause, without pressing the button', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([productOne]));
      await renderPicker(load);
      const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
      await act(async () => input(field, 'imp'));
      expect(load).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(299);
        await Promise.resolve();
      });
      expect(load).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(1);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(load).toHaveBeenCalledWith({ status: 'active', q: 'imp', limit: 6, offset: 0 });
      expect(container.textContent).toContain(productOne.name);
    } finally {
      vi.useRealTimers();
    }
  });

  it('restarts the pause while typing and closes results when the field is cleared', async () => {
    vi.useFakeTimers();
    try {
      const load = vi.fn().mockResolvedValue(page([productTwo]));
      await renderPicker(load);
      const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
      await act(async () => input(field, 'vid'));
      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });
      await act(async () => input(field, 'vida'));
      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });
      expect(load).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(100);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(load).toHaveBeenCalledExactlyOnceWith({ status: 'active', q: 'vida', limit: 6, offset: 0 });

      await act(async () => input(field, ''));
      await act(async () => {
        vi.advanceTimersByTime(500);
        await Promise.resolve();
      });
      expect(container.querySelector('.product-select-list')).toBeNull();
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
