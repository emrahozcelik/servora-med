import { OutcomeQueue } from './OutcomeQueue';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import type { CurrentUser } from '../services/api';
import { ApiError } from '../services/api';
import { createRequestGate } from '../services/request-gate';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { SessionReadError } from '../ui/SessionReadError';
import { LoadingSkeleton } from '../ui/antd/LoadingSkeleton';
import { ResultState } from '../ui/antd/ResultState';
import { JobAttentionPanel, type JobAttentionLoaders } from './JobAttentionPanel';
import { JobBoard } from './JobBoard';
import { viewerKey } from '../services/viewer-key';
import { JobFilters, countActiveJobFilters, type JobFilterActions } from './JobFilters';
import { JobList, type JobListState } from './JobList';
import { PageHeader } from '../ui/PageHeader';
import { ResolvedIdentityProvider, useOptionalResolvedIdentity } from '../shell/resolved-identity';
import { matchRouteIdentity } from '../shell/route-identity';
import type { JobCommandIntent } from './JobRow';
import { getJobCardBoard, listJobCards, type JobCardBoard } from './jobs-api';
import {
  applyJobFilterChanges, applyStatusFilter, boardLaneStatus, canonicalJobSearchParams,
  enterBoard, followUpJobsSearch, jobMembership, overdueJobsSearch, parseJobSearch,
  selectListMode, statusQuickSearch, supportsBoard,
  type JobFilterChanges, type JobMembership, type JobSearchState, type JobViewMode,
} from './job-search';
import { readJobViewPreference, writeJobViewPreference } from './job-view-preference';
import { activeWorkflowStatusOptions } from './job-status-presentation';

const PAGE_SIZE = 25;

const STATUS_LABELS: Record<string, string> = {
  openWork: 'Açık işler',
  completedThisMonth: 'Bu ay tamamlandı',
  closed: 'Biten işler',
  all: 'Tümü',
  COMPLETED: 'Tamamlandı',
  CANCELLED: 'İptal edildi',
  INVALIDATED: 'Geçersiz',
  ...Object.fromEntries(activeWorkflowStatusOptions.map(({ value, label }) => [value, label])),
};

/** Page-owned, non-blocking announcement for a user-triggered list-only coercion. */
function listOnlyNotice(state: JobSearchState): string {
  if (state.overdue) return 'Geciken işler yalnızca liste görünümünde gösterilir.';
  if (state.status === 'closed') return 'Biten işler yalnızca liste görünümünde gösterilir.';
  if (state.status && state.status !== 'active') {
    const label = STATUS_LABELS[state.status] ?? 'Seçilen görünüm';
    return `${label} yalnızca liste görünümünde gösterilir.`;
  }
  return 'Bu görünüm yalnızca liste olarak desteklenir.';
}

function filterHref(params: URLSearchParams, status: JobSearchState['status'], preferred: JobViewMode) {
  return `?${statusQuickSearch(params, status ?? 'active', preferred).toString()}`;
}

function closedFilterHref(params: URLSearchParams, preferred: JobViewMode) {
  return `?${statusQuickSearch(params, 'closed', preferred).toString()}`;
}

function overdueFilterHref(params: URLSearchParams) {
  return `?${overdueJobsSearch(params).toString()}`;
}

function followUpFilterHref(params: URLSearchParams, preferred: JobViewMode) {
  return `?${followUpJobsSearch(params, preferred).toString()}`;
}

type BoardState =
  | { kind: 'loading' }
  | { kind: 'ready'; board: JobCardBoard }
  | { kind: 'error'; message: string; forbidden: boolean; retryable: boolean };

export function JobWorkspace(props: {
  user: CurrentUser;
  notice?: string;
  onRevalidate?: () => void;
  onCommand?: (intent: JobCommandIntent) => void;
  load?: typeof listJobCards;
  loadBoard?: typeof getJobCardBoard;
  /** Fixture seam for the management intervention lists; production uses the API. */
  attentionLoaders?: JobAttentionLoaders;
}) {
  const location = useLocation();
  const resolved = useOptionalResolvedIdentity();
  if (!resolved) {
    const match = matchRouteIdentity(location.pathname);
    if (!match) return null;
    return <ResolvedIdentityProvider match={match} role={props.user.role}>
      <JobWorkspaceContent key={viewerKey(props.user)} {...props} />
    </ResolvedIdentityProvider>;
  }
  return <JobWorkspaceContent key={viewerKey(props.user)} {...props} />;
}

function JobWorkspaceContent({
  user, notice = '', onCommand, onRevalidate, load = listJobCards, loadBoard = getJobCardBoard,
  attentionLoaders,
}: {
  user: CurrentUser;
  notice?: string;
  onRevalidate?: () => void;
  onCommand?: (intent: JobCommandIntent) => void;
  load?: typeof listJobCards;
  loadBoard?: typeof getJobCardBoard;
  attentionLoaders?: JobAttentionLoaders;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const filters = parseJobSearch(params);
  const membership = jobMembership(filters);
  const boardSupported = supportsBoard(filters);
  const [preferredView, setPreferredView] = useState<JobViewMode>(() => readJobViewPreference());
  const [modeNotice, setModeNotice] = useState('');
  const modeNoticeSearch = useRef<string | null>(null);
  const [result, setResult] = useState<{
    queryKey: string;
    list?: JobListState;
    board?: BoardState;
    expired?: boolean;
  } | null>(null);
  const [reload, setReload] = useState(0);
  const requestGate = useRef(createRequestGate());
  const [isDesktop, setIsDesktop] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 64rem)').matches : false
  ));
  const queryKey = params.toString();
  const current = result?.queryKey === queryKey ? result : null;
  const state: JobListState = current?.list ?? { kind: 'loading' };
  const boardState: BoardState = current?.board ?? { kind: 'loading' };
  const canonicalParams = canonicalJobSearchParams(params);
  const canonicalKey = canonicalParams.toString();
  // Membership already canonicalizes the mode for list-only views (Biten,
  // Geciken and unsupported terminal/unscoped statuses), so board is only ever
  // effective when valid. Active status memberships may select one board lane.
  const showBoard = filters.view === 'board' && boardSupported;

  // Consume a one-shot list-only coercion announcement carried by the
  // transition that caused it (quick-view link / status change). Router state
  // is cleared immediately so re-renders and back/forward cannot replay it.
  const incomingViewNotice = (location.state as { jobsViewNotice?: unknown } | null)?.jobsViewNotice;
  useEffect(() => {
    if (typeof incomingViewNotice === 'string' && incomingViewNotice) {
      modeNoticeSearch.current = location.search;
      setModeNotice(incomingViewNotice);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
      return;
    }
    if (modeNoticeSearch.current !== null && modeNoticeSearch.current !== location.search) {
      modeNoticeSearch.current = null;
      setModeNotice('');
    }
  }, [incomingViewNotice, location.pathname, location.search, navigate]);

  /** Membership transition that announces a user-triggered board → list coercion. */
  function applyMembershipTransition(next: URLSearchParams) {
    const nextState = parseJobSearch(next);
    const changed = filters.view === 'board' && nextState.view === 'list';
    const nextSearch = next.toString();
    if (nextSearch === canonicalKey) return;
    // K-5: a text edit may reset pagination, but only explicit criteria
    // changes should create a Back destination.
    const searchOnly = filters.q !== nextState.q &&
      applyJobFilterChanges(params, { q: nextState.q }, preferredView).toString() === nextSearch;
    modeNoticeSearch.current = changed ? (nextSearch ? `?${nextSearch}` : '') : null;
    setModeNotice(changed ? listOnlyNotice(nextState) : '');
    setParams(next, { replace: searchOnly });
  }

  function clearFilters() {
    const next = applyJobFilterChanges(params, {
      q: undefined, type: undefined, assignedTo: undefined, customerId: undefined,
      priority: undefined, dueAfter: undefined, dueBefore: undefined, followUp: undefined,
      overdue: undefined, status: 'active',
    }, preferredView);
    const resetMembership = membership.kind !== 'active';
    const nextSearch = next.toString();
    modeNoticeSearch.current = resetMembership ? (nextSearch ? `?${nextSearch}` : '') : null;
    setModeNotice(resetMembership ? 'Filtreler temizlendi; Aktif işler görünümüne dönüldü.' : '');
    setParams(next);
  }

  // Keep the current membership visible inside the horizontally scrolling
  // quick-view strip without ever scrolling the page itself, and expose whether
  // more memberships sit beyond the right edge so the strip never clips without
  // an affordance (DECISIONS.md UI-005).
  const quickViewsRef = useRef<HTMLElement | null>(null);
  const [quickViewsOverflow, setQuickViewsOverflow] = useState(false);
  useEffect(() => {
    const strip = quickViewsRef.current;
    if (!strip) return;
    const updateOverflow = () => {
      setQuickViewsOverflow(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
    };
    const current = strip.querySelector<HTMLElement>('[data-state="current"]');
    if (current) {
      const target = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
      strip.scrollLeft = Math.max(0, target);
    }
    updateOverflow();
    strip.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow);
    return () => {
      strip.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
    };
  }, [canonicalKey]);

  useRealtimeInvalidation(['job-list', 'job-board'], () => {
    setReload((value) => value + 1);
  });

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(min-width: 64rem)');
    const handleChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    setResult(null);
    const setBoardState = (board: BoardState) => setResult({ queryKey, board });
    const setState = (list: JobListState) => setResult({ queryKey, list });
    if (queryKey !== canonicalKey) {
      requestGate.current.next();
      setParams(canonicalParams, { replace: true });
      return;
    }
    if (showBoard) {
      const generation = requestGate.current.next();
      const { view: _view, status: _status, offset: _offset, overdue: _overdue, ...requestFilters } = filters;
      if (user.role === 'STAFF') delete requestFilters.assignedTo;
      loadBoard(requestFilters).then((board) => {
        if (requestGate.current.isCurrent(generation)) setBoardState({ kind: 'ready', board });
      }).catch((caught) => {
        if (!requestGate.current.isCurrent(generation)) return;
        const error = caught instanceof ApiError ? caught : new ApiError(0, 'UNKNOWN_ERROR', 'İş panosu yüklenemedi.', true);
        if (error.status === 401) return setResult({ queryKey, expired: true });
        setBoardState({ kind: 'error', message: error.message, retryable: error.retryable,
          forbidden: error.status === 403 || error.code === 'FORBIDDEN' });
      });
      return () => { requestGate.current.next(); };
    }
    const generation = requestGate.current.next();
    const { view: _view, ...requestFilters } = filters;
    if (user.role === 'STAFF') delete requestFilters.assignedTo;
    load({ ...requestFilters, limit: PAGE_SIZE }).then((page) => {
      if (!requestGate.current.isCurrent(generation)) return;
      const emptyTotalPastStart = page.total === 0 && page.items.length === 0 && filters.offset > 0;
      const pastPositiveTotal = page.total > 0 && page.items.length === 0 && page.offset >= page.total;
      if (emptyTotalPastStart || pastPositiveTotal) {
        const lastOffset = page.total === 0 ? 0 : Math.floor((page.total - 1) / page.limit) * page.limit;
        const next = canonicalJobSearchParams(new URLSearchParams(queryKey));
        if (lastOffset > 0) next.set('offset', String(lastOffset));
        else next.delete('offset');
        setParams(next, { replace: true });
        return;
      }
      setState({ kind: 'ready', page });
    }).catch((caught) => {
      if (!requestGate.current.isCurrent(generation)) return;
      const error = caught instanceof ApiError ? caught : new ApiError(0, 'UNKNOWN_ERROR', 'İşler yüklenemedi.', true);
      if (error.status === 401) return setResult({ queryKey, expired: true });
      setState({ kind: 'error', code: error.status === 403 ? 'FORBIDDEN' : error.code, message: error.message, retryable: error.retryable });
    });
    return () => { requestGate.current.next(); };
  // queryKey owns filter identity; parsed filters are reconstructed from it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonicalKey, load, loadBoard, queryKey, reload, showBoard, user.id, user.role]);

  const filterActions = useRef<JobFilterActions>(null);
  const narrowed = countActiveJobFilters(filters, user.role) > 0;
  const hasFilters = Boolean(filters.q || narrowed);
  // The management intervention panel belongs to the active-work membership
  // only; other quick views keep their own meaning ("Düzeltme istenenler"
  // stays the manager-requested revision lane).
  const showAttentionPanel = membership.kind === 'active'
    && (user.role === 'MANAGER' || user.role === 'ADMIN');

  const quickViews: Array<{
    key: string;
    label: string;
    href: string;
    membership: JobMembership;
    current: boolean;
  }> = [
    {
      key: 'active',
      label: 'Aktif işler',
      href: filterHref(params, 'active', preferredView),
      membership: { kind: 'active' },
      current: membership.kind === 'active',
    },
    {
      key: 'followUp',
      label: 'Takip işleri',
      href: followUpFilterHref(params, preferredView),
      membership: { kind: 'followUp' },
      current: membership.kind === 'followUp',
    },
    ...(user.role !== 'STAFF'
      ? [{
          key: 'WAITING_APPROVAL',
          label: 'Onay kuyruğu',
          href: filterHref(params, 'WAITING_APPROVAL', preferredView),
          membership: { kind: 'approval' } as JobMembership,
          current: membership.kind === 'approval',
        }]
      : []),
    {
      key: 'REVISION_REQUESTED',
      label: 'Düzeltme istenenler',
      href: filterHref(params, 'REVISION_REQUESTED', preferredView),
      membership: { kind: 'revision' },
      current: membership.kind === 'revision',
    },
    {
      key: 'closed',
      label: 'Biten işler',
      href: closedFilterHref(params, preferredView),
      membership: { kind: 'closed' },
      current: membership.kind === 'closed',
    },
    {
      key: 'overdue',
      label: 'Geciken',
      href: overdueFilterHref(params),
      membership: { kind: 'overdue' },
      current: membership.kind === 'overdue',
    },
  ];

  if (current?.expired) return <main className="workspace job-workspace">
    <PageHeader />
    <SessionReadError onRevalidate={onRevalidate} onRetry={() => setReload(value => value + 1)} />
  </main>;
  const denied = showBoard ? boardState.kind === 'error' && boardState.forbidden
    : state.kind === 'error' && state.code === 'FORBIDDEN';
  if (denied) return <main className="workspace job-workspace">
    <PageHeader />
    <ResultState status="403" title="Bu alana erişim yetkiniz yok" />
  </main>;

  return <main className="workspace job-workspace">
    {notice && <div className="success-message" role="status">{notice}</div>}
    {/* Job creation lives in the shell: the desktop topbar and the mobile
        bottom-navigation action. The page header carries no second create. */}
    <PageHeader />
    <div
      className="job-quick-views-shell"
      data-quick-views-overflow={quickViewsOverflow ? 'true' : 'false'}
    >
      <nav ref={quickViewsRef} className="job-quick-views" aria-label="Hızlı iş görünümleri" data-job-quick-views="true">
        {quickViews.map((view) => {
          // Entering a list-only membership while the board was effective is a
          // user-triggered coercion: the destination announces it once.
          const target = parseJobSearch(new URLSearchParams(view.href));
          const coerces = filters.view === 'board' && !supportsBoard(target);
          return (
            <Link
              key={view.key}
              className="job-quick-view"
              to={{ search: view.href }}
              state={coerces ? { jobsViewNotice: listOnlyNotice(target) } : undefined}
              aria-current={view.current ? 'page' : undefined}
              data-state={view.current ? 'current' : 'idle'}
            >
              <span className="job-quick-view-label">{view.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
    {filters.status === 'WAITING_APPROVAL' && (
      <p className="job-order-note">En uzun süredir onay bekleyen işler önce gösterilir.</p>
    )}
    <JobFilters onRevalidate={onRevalidate} actions={filterActions} user={user} filters={filters}
      onApply={(changes: JobFilterChanges) => {
        applyMembershipTransition(applyJobFilterChanges(params, changes, preferredView));
      }}
      onClear={clearFilters}
      onChange={(_name, value) => {
        applyMembershipTransition(applyStatusFilter(params, value, preferredView));
      }}
      onViewChange={(view) => {
        setPreferredView(view);
        writeJobViewPreference(view);
        modeNoticeSearch.current = null;
        setModeNotice('');
        const next = view === 'board' ? enterBoard(params) : selectListMode(params);
        if (next.toString() !== canonicalKey) setParams(next);
      }}
      boardSupported={boardSupported} />
    {modeNotice && (
      <p className="sr-only" role="status" aria-live="polite" data-job-view-mode-notice="true">
        {modeNotice}
      </p>
    )}
    {(showBoard ? boardState.kind==='ready' && boardState.board.outcomeReader
      : state.kind==='ready' && state.page.outcomeReader) && <OutcomeQueue key={user.id} />}
    {showAttentionPanel && (
      <JobAttentionPanel
        user={user}
        loadChangeRequests={attentionLoaders?.loadChangeRequests}
        loadAssignmentOffers={attentionLoaders?.loadAssignmentOffers}
        loadUnacceptedPastStart={attentionLoaders?.loadUnacceptedPastStart}
      />
    )}
    {showBoard
      ? (boardState.kind === 'loading'
        ? (
            <div className="job-results" data-job-results-state="board-loading">
              <LoadingSkeleton title="İş panosu yükleniyor" headingLevel={2} rows={3} />
            </div>
          )
        : boardState.kind === 'error'
          ? (
              <div className="job-results" data-job-results-state="board-error">
                <ResultState
                  status="error"
                  title="İş panosu yüklenemedi"
                  description={boardState.message}
                  action={boardState.retryable ? <button type="button" className="secondary-button"
                    onClick={() => setReload(v => v + 1)}>Tekrar dene</button> : undefined}
                  headingLevel={2}
                />
              </div>
            )
          : <JobBoard board={boardState.board} user={user} params={params}
              visibleStatus={boardLaneStatus(filters)} compact={!isDesktop} />)
      : (
          <JobList
            state={state}
            user={user}
            hasFilters={hasFilters}
            query={filters.q}
            membership={membership.kind}
            onEdit={narrowed ? () => filterActions.current?.edit() : undefined}
            onClearQuery={() => filterActions.current?.clearAppliedSearch()}
            activeHref={filterHref(params, 'active', preferredView)}
            onRetry={() => setReload((value) => value + 1)}
            onOffsetChange={(offset) => {
              const next = applyJobFilterChanges(params, {}, preferredView);
              if (offset > 0) next.set('offset', String(offset));
              setParams(next);
            }}
            onCommand={(intent) => onCommand?.(intent)}
          />
        )}
  </main>;
}
