import {
  useEffect, useState, type MouseEvent,
} from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { paths } from './paths';
import { ApiError, type CurrentUser } from './services/api';
import {
  listProducts, type Paginated, type Product, type ProductFilters,
} from './services/products-api';
import { useListQuery } from './ui/live-search';
import { ListSearch } from './ui/ListFilters';
import { PageHeader } from './ui/PageHeader';
import { EmptyState } from './ui/antd/EmptyState';
import { ResultState } from './ui/antd/ResultState';
import { isInteractiveTarget } from './ui/clickable-card';
import { DEFAULT_LIST_PAGE_SIZE, normalizeListOffset } from './ui/pagination';
import { ServoraListPagination } from './ui/antd/ServoraPagination';
import { useRegisterPageCreateAction } from './shell/page-create-action';

const PAGE_SIZE = DEFAULT_LIST_PAGE_SIZE;

export type ProductFilterValues = Pick<ProductFilters, 'q' | 'offset'>;
export type ProductListState =
  | { kind: 'loading' }
  | { kind: 'ready'; page: Paginated<Product> }
  | { kind: 'error'; code: string; message: string; retryable: boolean };

export function productFiltersFromParams(params: URLSearchParams): ProductFilterValues {
  const offsetValue = params.get('offset');
  const offset = offsetValue === null ? NaN : Number(offsetValue);
  return {
    ...(params.get('q') ? { q: params.get('q')! } : {}),
    ...(Number.isSafeInteger(offset) && offset >= 0 ? { offset: normalizeListOffset(offset) } : {}),
  };
}

export function updateProductSearchParams(
  current: URLSearchParams,
  name: 'q' | 'offset',
  value: string | number,
) {
  const next = new URLSearchParams(current);
  if (value === '') next.delete(name); else next.set(name, String(value));
  if (name === 'q') next.delete('offset');
  return next;
}

function ProductFiltersView({ filters, onChange, onEnter, busy }: {
  onEnter: () => void;
  busy: boolean;
  filters: ProductFilterValues;
  onChange: (name: 'q', value: string) => void;
}) {
  return (
    <div className="filter-region">
      <form className="product-filters surface-flat" role="search" onSubmit={(event) => event.preventDefault()}>
        <div className="product-filter-controls">
          <div className="field-group">
            <label htmlFor="product-search">Ürün ara</label>
            <ListSearch id="product-search" value={filters.q ?? ''} busy={busy}
              onChange={value => onChange('q', value)} onClear={() => onChange('q', '')} onEnter={onEnter} />
          </div>
        </div>
      </form>
    </div>
  );
}

function openCardIfEmpty(
  event: MouseEvent<HTMLElement>,
  open: ((id: string) => void) | undefined,
  id: string,
) {
  if (!open || isInteractiveTarget(event.target)) return;
  open(id);
}

export function ProductListView({ state, user, filters = {}, hasFilters, onFilterChange, onSearchEnter, onRetry, onOffsetChange, onOpenProduct }: {
  state: ProductListState;
  user: CurrentUser;
  filters?: ProductFilterValues;
  hasFilters: boolean;
  onSearchEnter?: () => void;
  onFilterChange: (name: 'q', value: string) => void;
  onRetry: () => void;
  onOffsetChange?: (offset: number) => void;
  onOpenProduct?: (productId: string) => void;
}) {
  const canManage = user.role !== 'STAFF';
  const navigate = useNavigate();
  const forbidden = state.kind === 'error' && state.code === 'FORBIDDEN';
  useRegisterPageCreateAction(canManage && !forbidden
    ? { label: 'Yeni ürün', run: () => navigate(paths.newProduct) }
    : null);

  if (forbidden) return <main className="workspace product-workspace">
    <ResultState status="403" title="Bu alana erişim yetkiniz yok" description={state.message} headingLevel={1} />
  </main>;

  return <main className="workspace product-workspace">
    <PageHeader fallbackTitle="Ürünler"
      actions={canManage ? <Link className="primary-button compact-button product-create-link page-create-action" to={paths.newProduct}>Yeni ürün</Link> : undefined}
    />
    <ProductFiltersView filters={filters} onChange={onFilterChange}
      busy={state.kind === 'loading'} onEnter={onSearchEnter ?? (() => {})} />
    {state.kind === 'loading' ? <div className="product-results" aria-busy="true" aria-live="polite">
      <h2 className="sr-only">Ürünler yükleniyor</h2><div className="product-loading" aria-hidden="true"><span /><span /><span /></div>
    </div> : state.kind === 'error' ? <div className="product-results"><ResultState status="error" title="Ürünler yüklenemedi" description={state.message}
      action={state.retryable ? <button className="secondary-button" type="button" onClick={onRetry}>Tekrar dene</button> : undefined}
    /></div> : <ProductResults page={state.page} hasFilters={hasFilters}
      onClearFilters={() => onFilterChange('q', '')}
      onOffsetChange={onOffsetChange} onOpenProduct={onOpenProduct} />}
  </main>;
}

function ProductResults({ page, hasFilters, onClearFilters, onOffsetChange, onOpenProduct }: {
  page: Paginated<Product>;
  hasFilters: boolean;
  onClearFilters?: () => void;
  onOffsetChange?: (offset: number) => void;
  onOpenProduct?: (productId: string) => void;
}) {
  return <div className="product-results">
    {page.items.length === 0 ? <EmptyState
      title={hasFilters ? 'Filtrelere uygun ürün bulunamadı' : 'Henüz ürün kaydı yok'}
      description={hasFilters ? 'Arama metnini değiştirin.' : 'Ürünler eklendiğinde katalog burada görünecek.'}
      action={hasFilters && onClearFilters ? (
        <button type="button" className="secondary-button" onClick={onClearFilters}>
          Aramayı temizle
        </button>
      ) : undefined}
    />
      : <ul className="product-list">{page.items.map((product) => <li key={product.id}>
        <article className="product-row product-list-card" data-product-id={product.id}
          onClick={(event) => openCardIfEmpty(event, onOpenProduct, product.id)}>
          <div className="product-identity"><div className="product-signals"><span>{product.category ?? 'Kategori belirtilmedi'}</span></div>
            <h2><Link className="product-title-link" to={paths.product(product.id)}>{product.name}</Link></h2>
            <p>{product.brand ?? 'Marka belirtilmedi'}{product.model ? ` · ${product.model}` : ''}</p></div>
          <dl className="product-facts"><div><dt>SKU</dt><dd>{product.sku ?? 'Belirtilmedi'}</dd></div><div><dt>Birim</dt><dd>{product.unit ?? 'Belirtilmedi'}</dd></div></dl>
        </article></li>)}</ul>}
    {page.total > page.limit && <div className="product-pagination">
      <ServoraListPagination label="Ürün sayfaları" itemName="ürün"
        total={page.total} offset={page.offset} pageSize={page.limit}
        onOffsetChange={(nextOffset) => onOffsetChange?.(nextOffset)} />
    </div>}
  </div>;
}

export function ProductListScreen({ user, load = listProducts }: {
  user: CurrentUser;
  load?: typeof listProducts;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = productFiltersFromParams(params);
  const { query, flush } = useListQuery(filters.q);
  const [state, setState] = useState<ProductListState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const queryKey = params.toString();

  useEffect(() => {
    let active = true;
    setState({ kind: 'loading' });
    const rawOffset = params.get('offset');
    if (rawOffset !== null && rawOffset !== String(filters.offset ?? 0)) {
      setParams(updateProductSearchParams(params, 'offset', filters.offset ?? 0), { replace: true });
      return;
    }
    if (query !== (filters.q ?? '')) return;
    load({ ...filters, status: 'active', limit: PAGE_SIZE }).then((page) => {
        if (!active) return;
        if (page.total > 0 && page.items.length === 0 && page.offset >= page.total) {
          const validOffset = Math.floor((page.total - 1) / page.limit) * page.limit;
          setParams(updateProductSearchParams(params, 'offset', validOffset));
          return;
        }
        setState({ kind: 'ready', page });
      })
      .catch((caught) => {
        if (!active) return;
        const error = caught instanceof ApiError ? caught : new ApiError(0, 'UNKNOWN_ERROR', 'Ürünler yüklenemedi.', true);
        setState({ kind: 'error', code: error.code, message: error.message, retryable: error.retryable });
      });
    return () => { active = false; };
  // queryKey represents the URL-owned filters; filters is intentionally reconstructed from it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, queryKey, query, reload]);

  const hasFilters = Boolean(filters.q);
  return <ProductListView state={state} user={user} filters={filters} hasFilters={hasFilters}
    onSearchEnter={flush}
    onFilterChange={(name, value) => setParams(updateProductSearchParams(params, name, value), { replace: true })}
    onOffsetChange={(offset) => setParams(updateProductSearchParams(params, 'offset', offset))}
    onRetry={() => setReload((value) => value + 1)}
    onOpenProduct={(productId) => navigate(paths.product(productId))} />;
}
