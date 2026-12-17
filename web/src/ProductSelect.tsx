import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { listProducts, type Paginated, type Product, type ProductFilters } from './services/products-api';
import { ListSearch } from './ui/ListFilters';
import { SEARCH_DEBOUNCE_MS } from './ui/live-search';
import { DEFAULT_LIST_PAGE_SIZE } from './ui/pagination';
import { ServoraListPagination } from './ui/antd/ServoraPagination';
import { createRequestGate } from './services/request-gate';

const PAGE_SIZE = DEFAULT_LIST_PAGE_SIZE;

type ProductSelectState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; page: Paginated<Product> }
  | { kind: 'error'; message: string };

type ProductSelectBaseProps = {
  load?: (filters: ProductFilters) => Promise<Paginated<Product>>;
  disabled?: boolean;
};

export type ProductSelectionIdentity = Pick<Product, 'id' | 'name' | 'sku' | 'brand' | 'model' | 'unit'>;

type MultiProductSelectProps = ProductSelectBaseProps & {
  selectedProducts: ProductSelectionIdentity[];
  onAdd: (product: Product) => void;
  onRemove: (productId: string) => void;
  renderQuantity?: (product: ProductSelectionIdentity) => ReactNode;
  selected?: never;
  onChange?: never;
};

type SingleProductSelectProps = ProductSelectBaseProps & {
  selected: Product | null;
  onChange: (product: Product) => void;
  selectedProducts?: never;
  onAdd?: never;
  onRemove?: never;
  renderQuantity?: never;
};

export type ProductSelectProps = MultiProductSelectProps | SingleProductSelectProps;

function productMetadata(product: ProductSelectionIdentity) {
  return [
    product.sku ? `SKU ${product.sku}` : null,
    product.brand ? `Marka ${product.brand}` : null,
    product.model ? `Model ${product.model}` : null,
    product.unit ? `Birim ${product.unit}` : null,
  ].filter((value): value is string => Boolean(value));
}

export function ProductSelect(props: ProductSelectProps) {
  const {
    load = listProducts,
    disabled = false,
  } = props;
  const instanceId = useId();
  const labelId = instanceId + '-product-label';
  const searchId = instanceId + '-product-search';
  const headingId = instanceId + '-selected-products';
  const isMulti = 'selectedProducts' in props;
  const selectedProducts: ProductSelectionIdentity[] = isMulti
    ? (props as MultiProductSelectProps).selectedProducts
    : props.selected ? [props.selected] : [];
  const addProduct = isMulti
    ? (props as MultiProductSelectProps).onAdd
    : (props as SingleProductSelectProps).onChange;
  const removeProduct = isMulti ? (props as MultiProductSelectProps).onRemove : undefined;
  const renderQuantity = isMulti ? (props as MultiProductSelectProps).renderQuantity : undefined;
  const [result, setState] = useState<ProductSelectState>({ kind: 'idle' });
  const [draftQuery, setDraftQuery] = useState('');
  const [query, setQuery] = useState('');
  // Invalidate visible choices immediately, before the next request starts.
  const state: ProductSelectState = draftQuery.trim() === query ? result : { kind: 'loading' };
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const requestGate = useRef(createRequestGate());

  useEffect(() => {
    if (!query || !searchOpen) {
      setState({ kind: 'idle' });
      return;
    }
    const generation = requestGate.current.next();
    setState({ kind: 'loading' });
    load({ status: 'active', q: query, limit: PAGE_SIZE, offset })
      .then((page) => {
        if (requestGate.current.isCurrent(generation)) setState({ kind: 'ready', page });
      })
      .catch((error) => {
        if (requestGate.current.isCurrent(generation)) {
          setState({ kind: 'error', message: error instanceof Error ? error.message : 'Ürünler yüklenemedi.' });
        }
      });
    return () => { requestGate.current.next(); };
  }, [load, offset, query, reload, searchOpen]);

  const submitSearch = useCallback(() => {
    const nextQuery = draftQuery.trim();
    requestGate.current.next();
    setOffset(0);
    if (!nextQuery) {
      setQuery('');
      setSearchOpen(false);
      setState({ kind: 'idle' });
      return;
    }
    setState({ kind: 'loading' });
    setSearchOpen(true);
    if (nextQuery === query && offset === 0) setReload((value) => value + 1);
    else setQuery(nextQuery);
  }, [draftQuery, offset, query]);

  // Search-as-you-type (UI audit F-09): the field no longer needs its own
  // submit step. The button and Enter stay as an immediate explicit search.
  useEffect(() => {
    const nextQuery = draftQuery.trim();
    if (nextQuery === query) return;
    if (!nextQuery) {
      requestGate.current.next();
      setOffset(0);
      setQuery('');
      setSearchOpen(false);
      setState({ kind: 'idle' });
      return;
    }
    const timer = window.setTimeout(() => {
      requestGate.current.next();
      setOffset(0);
      setState({ kind: 'loading' });
      setSearchOpen(true);
      setQuery(nextQuery);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draftQuery, query]);

  function selectProduct(product: Product) {
    if (disabled || state.kind !== 'ready') return;
    if (selectedProducts.some((selected) => selected.id === product.id)) return;
    addProduct(product);
    requestGate.current.next();
    setDraftQuery('');
    setQuery('');
    setOffset(0);
    setSearchOpen(false);
    setState({ kind: 'idle' });
    searchInputRef.current?.focus();
  }

  return <section className="product-select" aria-labelledby={labelId}>
    {!isMulti && <input type="hidden" name="productId" value={selectedProducts[0]?.id ?? ''} />}
    <div className="product-select-search" role="search">
      <label id={labelId} htmlFor={searchId}>Ürünler</label>
      <div className="product-select-search-controls">
        <ListSearch inputRef={searchInputRef} id={searchId} value={draftQuery} disabled={disabled}
          onChange={setDraftQuery} onClear={() => setDraftQuery('')} onEnter={submitSearch}
          busy={state.kind === 'loading'} placeholder="Ad, SKU, marka veya model" />
        <button className="secondary-button" type="button" disabled={disabled} onClick={submitSearch}>Ürün ara</button>
      </div>
    </div>
    <div className="product-select-results" aria-live="polite" aria-busy={state.kind === 'loading'}
      hidden={state.kind === 'idle' && selectedProducts.length > 0}>
      {state.kind === 'idle' && selectedProducts.length === 0 && <p>Arama yaparak ürün seçin.</p>}
      {state.kind === 'loading' && <p role="status">Aktif ürünler yükleniyor…</p>}
      {state.kind === 'error' && <div className="field-error" role="alert"><p>{state.message}</p>
        <button className="secondary-button" type="button" disabled={disabled} onClick={() => setReload((value) => value + 1)}>Tekrar dene</button></div>}
      {searchOpen && state.kind === 'ready' && state.page.items.length === 0 && <p>Aramanıza uygun aktif ürün bulunamadı.</p>}
      {searchOpen && state.kind === 'ready' && state.page.items.length > 0 && <ul className="product-select-list">
        {state.page.items.map((product) => {
          const metadata = productMetadata(product);
          const alreadySelected = selectedProducts.some((selected) => selected.id === product.id);
          return <li key={product.id}><button type="button" data-product-id={product.id}
            aria-pressed={alreadySelected} disabled={disabled || alreadySelected}
            onClick={() => selectProduct(product)}><strong>{product.name}</strong>
            {alreadySelected ? <span>Eklendi</span> : metadata.length > 0 && <span>{metadata.join(' · ')}</span>}
          </button></li>;
        })}
      </ul>}
      {searchOpen && state.kind === 'ready' && state.page.total > state.page.limit && <div className="product-select-pagination">
        <ServoraListPagination label="Ürün sonuçları sayfaları" itemName="ürün"
          total={state.page.total} offset={state.page.offset} pageSize={state.page.limit}
          disabled={disabled} onOffsetChange={setOffset} />
      </div>}
    </div>
    {selectedProducts.length > 0 && <div className="product-select-selected" aria-labelledby={headingId}>
      <h2 id={headingId}>Seçilen ürünler</h2>
      <ul className="product-select-selected-list">
        {selectedProducts.map((product) => {
          const metadata = productMetadata(product);
          return <li key={product.id} data-selected-product-id={product.id}
            className={renderQuantity ? 'product-select-with-quantity' : undefined}>
            {renderQuantity && <div className="product-select-quantity">{renderQuantity(product)}</div>}
            <div><strong>{product.name}</strong>{metadata.length > 0 && <small>{metadata.join(' · ')}</small>}</div>
            {removeProduct && <button className="ghost-button product-select-remove" type="button"
              aria-label={`Kaldır: ${product.name}`} title={`Kaldır: ${product.name}`} disabled={disabled}
              onClick={() => { removeProduct(product.id); searchInputRef.current?.focus(); }}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>}
          </li>;
        })}
      </ul>
    </div>}
  </section>;
}
