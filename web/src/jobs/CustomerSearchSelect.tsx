import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type MouseEvent as ReactMouseEvent, type UIEvent } from 'react';

import { ApiError } from '../services/api';
import { getCustomer, listCustomers, type CustomerSummary } from '../services/crm-api';
import { createRequestGate } from '../services/request-gate';
import { formatTrPhone } from '../ui/phone';
import { SEARCH_DEBOUNCE_MS } from '../ui/live-search';
import { SignalGlyph } from '../ui/signal-icons';
import { ServoraSelect } from '../ui/antd';

/** Bounded remote page: the selector never loads the full customer catalog. */
export const CUSTOMER_SEARCH_PAGE_SIZE = 20;

export const CUSTOMER_SEARCH_DEBOUNCE_MS = SEARCH_DEBOUNCE_MS;

export type CustomerSearchSelectProps = {
  id: string;
  /** Selected customer id; empty string means no selection. */
  value: string;
  onChange: (customerId: string) => void;
  /** Historical filters keep unresolved IDs and remove the picker on access loss. */
  filterContext?: { onAccessError: (status: 401 | 403) => void };
  /** Fires with the resolved summary on initial resolve, user select, clear and explicit pin. */
  onCustomerResolved?: (customer: CustomerSummary | null) => void;
  /** Newly created (or otherwise externally known) customer to pin without a catalog fetch. */
  pinnedCustomer?: CustomerSummary | null;
  /** Reports whether the selector finished its initial load (gates form submit). */
  onReadyChange?: (ready: boolean) => void;
  /**
   * When a directly-resolved id (initial value, never a user pick) no longer
   * exists on the server, clear the value instead of keeping a stale id.
   * Preserves the previous full-list flows that dropped unknown initials.
   */
  clearValueWhenMissing?: boolean;
  /**
   * Applies to direct resolution only; remote results always follow the
   * server contract. When the resolved customer is ineligible, the value is
   * cleared the same way as a missing one.
   */
  isEligible?: (customer: CustomerSummary) => boolean;
  disabled?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  allowClear?: boolean;
};

function optionMeta(customer: CustomerSummary) {
  return [customer.city, formatTrPhone(customer.phone)].filter((part) => part && part.trim()).join(' · ');
}

function renderLabel(customer: CustomerSummary, historical: boolean): ReactNode {
  const meta = optionMeta(customer);
  return (
    <span className="customer-option-label">
      <span>{customer.name}{historical && customer.status === 'inactive' && ' · Pasif'}</span>
      {meta && <span className="customer-option-meta">{meta}</span>}
    </span>
  );
}

function dedupeById(items: CustomerSummary[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function CustomerSearchSelect({
  id,
  value,
  onChange,
  filterContext,
  onCustomerResolved,
  pinnedCustomer,
  onReadyChange,
  clearValueWhenMissing,
  isEligible,
  disabled,
  placeholder = 'Müşteri ara',
  invalid,
  describedBy,
  allowClear,
}: CustomerSearchSelectProps) {
  const [searchText, setSearchText] = useState('');
  const [committedQuery, setCommittedQuery] = useState('');
  const [results, setResults] = useState<CustomerSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [pinned, setPinned] = useState<CustomerSummary | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [pageLoading, setPageLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initialState, setInitialState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [resolveAttempt, setResolveAttempt] = useState(0);
  const selectRef = useRef<ComponentRef<typeof ServoraSelect>>(null);
  const searchGate = useRef(createRequestGate());
  const resolveGate = useRef(createRequestGate());
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const waitingForQuery = searchText.trim() !== committedQuery;
  const matchesQuery = !waitingForQuery && loadedQuery === committedQuery;
  const currentResults = matchesQuery ? results : [];
  const hasMore = matchesQuery && results.length < total;
  const pinnedRef = useRef<CustomerSummary | null>(null);
  pinnedRef.current = pinned;
  // Snapshot for async continuations: render-scope state in a stale closure
  // must never downgrade a selection that arrived while a page was in flight.
  const statusRef = useRef({ hasPinned: false, resultCount: 0, value: '' });
  statusRef.current = { hasPinned: pinned !== null, resultCount: results.length, value };
  const onCustomerResolvedRef = useRef(onCustomerResolved);
  onCustomerResolvedRef.current = onCustomerResolved;
  const onReadyChangeRef = useRef(onReadyChange);
  onReadyChangeRef.current = onReadyChange;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const clearValueWhenMissingRef = useRef(clearValueWhenMissing);
  clearValueWhenMissingRef.current = clearValueWhenMissing;
  const isEligibleRef = useRef(isEligible);
  isEligibleRef.current = isEligible;

  useEffect(() => {
    const search = searchGate.current;
    const resolve = resolveGate.current;
    return () => { search.next(); resolve.next(); };
  }, []);

  useEffect(() => {
    onReadyChangeRef.current?.(initialState === 'ready');
  }, [initialState]);

  // Resolve the selected label directly: never fetch the catalog for it.
  useEffect(() => {
    if (!value) {
      resolveGate.current.next();
      setPinned((current) => {
        if (current !== null) onCustomerResolvedRef.current?.(null);
        return null;
      });
      setInitialState((current) => (current === 'loading' ? 'ready' : current));
      return;
    }
    // The id is already known locally (just picked from results or pinned):
    // resolving it again would waste a request and could clobber fresh state.
    if (pinnedRef.current?.id === value) {
      setInitialState('ready');
      return;
    }
    if (pinnedCustomer && pinnedCustomer.id === value) {
      resolveGate.current.next();
      setPinned(pinnedCustomer);
      onCustomerResolvedRef.current?.(pinnedCustomer);
      setInitialState('ready');
      return;
    }
    const generation = resolveGate.current.next();
    let cancelled = false;
    void getCustomer(value).then((detail) => {
      if (cancelled || !resolveGate.current.isCurrent(generation)) return;
      if (isEligibleRef.current && !isEligibleRef.current(detail)) {
        if (cancelled || !resolveGate.current.isCurrent(generation)) return;
        setPinned(null);
        onCustomerResolvedRef.current?.(null);
        if (clearValueWhenMissingRef.current) {
          onChangeRef.current('');
          setInitialState('ready');
        } else {
          setInitialState('error');
        }
        return;
      }
      setPinned(detail);
      onCustomerResolvedRef.current?.(detail);
      setInitialState('ready');
    }).catch((caught) => {
      if (cancelled || !resolveGate.current.isCurrent(generation)) return;
      if (filterContext && caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) {
        filterContext.onAccessError(caught.status);
        return;
      }
      if (clearValueWhenMissingRef.current && caught instanceof ApiError && caught.status === 404) {
        setPinned(null);
        onCustomerResolvedRef.current?.(null);
        onChangeRef.current('');
        setInitialState('ready');
        return;
      }
      setInitialState('error');
    });
    return () => { cancelled = true; };
    // Intentionally keyed on the identity only: option merges must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, pinnedCustomer?.id, resolveAttempt]);

  // Debounce typing; the input itself stays responsive.
  useEffect(() => {
    const timer = setTimeout(() => setCommittedQuery(searchText.trim()), CUSTOMER_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchText]);

  async function fetchPage(query: string, offset: number, mode: 'replace' | 'append') {
    const generation = searchGate.current.next();
    if (mode === 'replace') {
      setLoadedQuery(null);
      setPageLoading(true);
    } else setLoadingMore(true);
    setLoadError(null);
    try {
      const page = await listCustomers({
        q: query === '' ? undefined : query,
        limit: CUSTOMER_SEARCH_PAGE_SIZE,
        offset,
      });
      if (!searchGate.current.isCurrent(generation)) return;
      setResults((current) => (mode === 'append' ? dedupeById([...current, ...page.items]) : page.items));
      setTotal(page.total);
      setLoadedQuery(query);
      setInitialState('ready');
    } catch (caught) {
      if (!searchGate.current.isCurrent(generation)) return;
      if (filterContext && caught instanceof ApiError && (caught.status === 401 || caught.status === 403)) {
        filterContext.onAccessError(caught.status);
        return;
      }
      // A failed search never clears results or the valid selection.
      setLoadError(query === ''
        ? 'Müşteriler yüklenemedi.'
        : 'Arama sırasında bir sorun oluştu.');
      const status = statusRef.current;
      if (!status.hasPinned && status.resultCount === 0 && status.value === '') {
        setInitialState('error');
      }
    } finally {
      if (searchGate.current.isCurrent(generation)) {
        setPageLoading(false);
        setLoadingMore(false);
      }
    }
    // State reads above are intentionally snapshot-based; generations guard races.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }

  function ensurePage(query: string) {
    if (loadedQuery === query && !loadError) return;
    void fetchPage(query, 0, 'replace');
  }

  // Bounded first page on mount plus refetch on debounced query change.
  // The initial load also drives parent submit gating via onReadyChange.
  useEffect(() => {
    ensurePage(committedQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committedQuery]);

  function handleOpenChange(visible: boolean) {
    setPopupOpen(visible);
    if (visible) {
      ensurePage(committedQuery);
    } else {
      // Reset the ad-hoc query so reopening shows the default first page.
      if (searchText !== '') setSearchText('');
      if (committedQuery !== '') setCommittedQuery('');
      setLoadedQuery(null);
    }
  }

  function loadNextPage() {
    if (!hasMore || pageLoading || loadingMore) return;
    void fetchPage(committedQuery, results.length, 'append');
  }

  function handlePopupScroll(event: UIEvent<HTMLDivElement>) {
    const target = event.currentTarget;
    const nearBottom = target.scrollTop + target.clientHeight >= target.scrollHeight - 80;
    if (nearBottom) loadNextPage();
  }

  function handleChange(next: string) {
    const nextValue = next ?? '';
    const selected = currentResults.find(item => item.id === nextValue) ?? null;
    if (nextValue && !selected) return;
    setSearchText('');
    setCommittedQuery('');
    setLoadedQuery(null);
    if (nextValue === '') {
      setPinned(null);
    } else if (selected) {
      setPinned(selected);
    }
    // onChange first so parents reset derived state (e.g. Delivery's
    // manual-assignee flag) before the resolved summary is applied.
    onChange(nextValue);
    onCustomerResolvedRef.current?.(selected);
  }

  function handleRetry(event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (initialState === 'error' && !pinned && results.length === 0 && value) {
      setInitialState('loading');
      setResolveAttempt((attempt) => attempt + 1);
      return;
    }
    if (initialState === 'error') {
      setInitialState('loading');
    }
    void fetchPage(committedQuery, 0, 'replace');
  }

  // Preserve the selected label even if it is absent from the new page.
  // Only matches for the current text are actionable.
  const visibleOptions = currentResults.map(item => ({
    value: item.id, label: renderLabel(item, !!filterContext), disabled: false,
  }));
  if (pinned && !currentResults.some(item => item.id === pinned.id)) {
    visibleOptions.unshift({ value: pinned.id, label: renderLabel(pinned, !!filterContext), disabled: true });
  }

  // Keep retry inside the open menu so it cannot be covered by the popup.
  // A pinned option occupies Ant's empty slot even with zero actual matches.
  const searching = waitingForQuery || pageLoading;
  const popupError = popupOpen && !searching && loadError;
  const initialError = initialState === 'error' && !pinned ? 'Müşteriler yüklenemedi.' : null;
  const fieldError = searching || popupError ? null : loadError ?? initialError;
  const retry = popupError && (
    <span className="customer-search-empty" role="alert">
      {popupError}{' '}
      <button type="button" className="inline-action" onMouseDown={(event) => event.preventDefault()} onClick={handleRetry}>
        Tekrar dene
      </button>
    </span>
  );
  const emptyText = committedQuery !== '' ? 'Sonuç bulunamadı' : 'Müşteri bulunamadı';
  const notFoundContent = searching ? 'Aranıyor…' : retry || emptyText;
  const showEmptyStatus = currentResults.length === 0 && (searching || matchesQuery);
  const popupStatus = retry || (showEmptyStatus ? notFoundContent : null);

  return (
    <>
      <ServoraSelect
        ref={selectRef}
        className="customer-search-select"
        classNames={{ popup: { root: 'customer-search-popup' } }}
        id={id}
        prefix={<SignalGlyph name="search" size={16} />}
        showSearch
        filterOption={false}
        autoClearSearchValue={false}
        searchValue={searchText}
        onSearch={setSearchText}
        labelRender={filterContext ? ({ label }) => label ?? (initialState === 'loading'
          ? 'Müşteri yükleniyor…' : 'Seçili müşteri bulunamadı') : undefined}
        value={value === '' ? undefined : value}
        onChange={handleChange}
        options={visibleOptions}
        loading={waitingForQuery || pageLoading || loadingMore}
        disabled={disabled}
        placeholder={placeholder}
        allowClear={allowClear}
        status={invalid ? 'error' : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        notFoundContent={notFoundContent}
        onOpenChange={handleOpenChange}
        onPopupScroll={handlePopupScroll}
        popupRender={(menu) => (
          <>
            {menu}
            {visibleOptions.length > 0 && popupStatus && (
              <div className="customer-search-status" role={retry ? undefined : 'status'}>{popupStatus}</div>
            )}
            {hasMore && !pageLoading && (
              <div className="customer-search-more" role="status">
                {loadingMore ? 'Daha fazla müşteri yükleniyor…' : (
                  <button type="button" className="inline-action"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      // Loading replaces the button. Return its focus before it unmounts.
                      if (document.activeElement === event.currentTarget) {
                        selectRef.current?.focus({ preventScroll: true });
                      }
                      loadNextPage();
                    }}>
                    Daha fazla yükle ({total - results.length})
                  </button>
                )}
              </div>
            )}
          </>
        )}
      />
      {initialState === 'loading' && !pinned && (
        <span className="field-status" role="status">Müşteriler yükleniyor…</span>
      )}
      {fieldError && (
        <span className="field-error" role="alert">
          {fieldError}{' '}
          <button type="button" className="inline-action" onClick={handleRetry}>Tekrar dene</button>
        </span>
      )}
    </>
  );
}
