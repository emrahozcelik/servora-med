import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { useRealtimeInvalidationWithReason } from '../realtime/RealtimeProvider';
import { RECOVERY_RISK_MAX_TIMER_DELAY_MS } from './recovery-risk-refresh';

type FeedPage = {
  evaluatedAt: string;
  items: Array<{ jobCardId: string }>;
  nextCursor: string | null;
  nextRefreshAt: string | null;
};

export type InterventionQueuePhase = 'loading' | 'ready' | 'stale' | 'error' | 'forbidden';
type State<Page> = {
  page: Page | null; phase: InterventionQueuePhase; issue: string | null;
  paginationIssue: boolean; refreshing: boolean; appending: boolean;
};
const initial = <Page,>(): State<Page> => ({
  page: null, phase: 'loading', issue: null, paginationIssue: false, refreshing: true, appending: false,
});

export function useInterventionFeed<Page extends FeedPage>(
  read: (cursor: string | undefined, signal: AbortSignal) => Promise<Page>,
  refreshError: string,
) {
  const [state, setState] = useState<State<Page>>(initial);
  const generation = useRef(0);
  const pageRef = useRef<Page | null>(null);
  const busyAppend = useRef(false);
  const busyRefresh = useRef(false);
  const appendAllowed = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const appendController = useRef<AbortController | null>(null);
  const consumedBoundary = useRef<string | null>(null);
  const pageReceivedAt = useRef<{ evaluatedAt: string; at: number } | null>(null);

  // A continuation belongs to the list generation that started it; invalidating
  // that generation cancels the request instead of only discarding its result.
  const abortAppend = useCallback(() => {
    appendController.current?.abort();
    appendController.current = null;
  }, []);

  const refresh = useCallback(() => {
    generation.current += 1;
    const gen = generation.current;
    requestController.current?.abort();
    abortAppend();
    requestController.current = new AbortController();
    busyRefresh.current = true;
    busyAppend.current = false;
    appendAllowed.current = false;
    setState(previous => ({
      ...previous, phase: previous.page ? 'stale' : 'loading', issue: null, paginationIssue: false,
      refreshing: true, appending: false,
    }));
    void read(undefined, requestController.current.signal).then(page => {
      if (gen !== generation.current) return;
      pageRef.current = page;
      pageReceivedAt.current = { evaluatedAt: page.evaluatedAt, at: performance.now() };
      appendAllowed.current = true;
      setState({ page, phase: 'ready', issue: null, paginationIssue: false, refreshing: false, appending: false });
    }).catch(error => {
      if (gen !== generation.current || (error instanceof DOMException && error.name === 'AbortError')) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        pageRef.current = null;
        setState({ page: null, phase: 'forbidden', issue: error.message, paginationIssue: false, refreshing: false, appending: false });
        return;
      }
      setState(previous => ({ ...previous, phase: previous.page ? 'stale' : 'error', issue: error instanceof Error ? error.message : refreshError, refreshing: false, appending: false }));
    }).finally(() => { if (gen === generation.current) busyRefresh.current = false; });
  }, [abortAppend, read, refreshError]);

  const loadMore = useCallback(() => {
    const current = pageRef.current;
    if (!current?.nextCursor || !appendAllowed.current || busyAppend.current || busyRefresh.current) return;
    const cursor = current.nextCursor;
    appendController.current?.abort();
    const gen = generation.current;
    const controller = new AbortController();
    appendController.current = controller;
    busyAppend.current = true;
    setState(previous => ({ ...previous, appending: true, issue: null, paginationIssue: false }));
    void read(cursor, controller.signal).then(next => {
      if (gen !== generation.current || pageRef.current !== current) return;
      if (next.evaluatedAt !== current.evaluatedAt) {
        appendAllowed.current = false;
        setState(previous => ({
          ...previous, phase: 'stale', issue: 'Liste güncelliğini yitirdi. İlk sayfayı yenileyin.',
          paginationIssue: true, appending: false,
        }));
        return;
      }
      const seen = new Set(current.items.map(item => item.jobCardId));
      const appended = next.items.filter(item => {
        if (seen.has(item.jobCardId)) return false;
        seen.add(item.jobCardId);
        return true;
      });
      const merged = { ...next, items: [...current.items, ...appended] };
      pageRef.current = merged;
      appendAllowed.current = true;
      setState({ page: merged, phase: 'ready', issue: null, paginationIssue: false, refreshing: false, appending: false });
    }).catch(error => {
      if (gen !== generation.current) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        pageRef.current = null;
        setState({ page: null, phase: 'forbidden', issue: error.message, paginationIssue: false, refreshing: false, appending: false });
      } else if (error instanceof ApiError && (
        (error.status === 409 && error.code === 'CURSOR_RESTART_REQUIRED')
        || (error.status === 400 && error.code === 'VALIDATION_ERROR' && Boolean(error.details?.fieldErrors
          && typeof error.details.fieldErrors === 'object' && 'cursor' in error.details.fieldErrors))
      )) {
        appendAllowed.current = false;
        setState(previous => ({
          ...previous, phase: 'stale', issue: 'Liste güncel değil. İlk sayfayı yenileyin.',
          paginationIssue: true, appending: false,
        }));
      } else {
        setState(previous => ({
          ...previous, issue: error instanceof Error ? error.message : 'Sonraki sayfa yüklenemedi.',
          paginationIssue: true, appending: false,
        }));
      }
    }).finally(() => {
      if (appendController.current === controller) appendController.current = null;
      if (gen === generation.current) busyAppend.current = false;
    });
  }, [read]);

  useRealtimeInvalidationWithReason(['job-list', 'workspace'], (reason) => {
    if (reason !== 'change') {
      // A connection or reconciliation can invalidate a snapshot already in flight.
      // A periodic fallback tick can use the canonical read already under way.
      if (reason !== 'fallback' || !busyRefresh.current) refresh();
      return;
    }
    generation.current += 1;
    busyAppend.current = false;
    appendAllowed.current = false;
    requestController.current?.abort();
    abortAppend();
    busyRefresh.current = false;
    if (!pageRef.current) {
      refresh();
      return;
    }
    setState(previous => previous.page
      ? { ...previous, phase: 'stale', issue: null, paginationIssue: false, refreshing: false, appending: false }
      : previous);
  });

  useEffect(() => {
    pageRef.current = null;
    consumedBoundary.current = null;
    pageReceivedAt.current = null;
    appendAllowed.current = false;
    setState(initial());
    refresh();
    return () => {
      generation.current += 1;
      requestController.current?.abort();
      abortAppend();
    };
  }, [abortAppend, refresh]);

  useEffect(() => {
    const page = state.page;
    if (state.phase !== 'ready' || !page?.nextRefreshAt || consumedBoundary.current === page.nextRefreshAt) return;
    const boundaryKey = page.nextRefreshAt;
    const delay = Math.max(0, Date.parse(page.nextRefreshAt) - Date.parse(page.evaluatedAt));
    const receivedAt = pageReceivedAt.current?.evaluatedAt === page.evaluatedAt ? pageReceivedAt.current.at : performance.now();
    const targetAt = receivedAt + delay;
    const nextDelay = () => Math.max(0, Math.min(Math.ceil(targetAt - performance.now()), RECOVERY_RISK_MAX_TIMER_DELAY_MS));
    const onTimer = () => {
      if (consumedBoundary.current === boundaryKey) return;
      const remaining = nextDelay();
      if (remaining > 0) {
        timer = window.setTimeout(onTimer, remaining);
        return;
      }
      consumedBoundary.current = boundaryKey;
      refresh();
    };
    let timer = window.setTimeout(onTimer, nextDelay());
    return () => window.clearTimeout(timer);
  }, [state.page, state.phase, refresh]);

  return { ...state, refresh, loadMore };
}
