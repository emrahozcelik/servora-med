import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { getInterventionPage, type InterventionFilter, type InterventionPage } from './intervention-queue-api';

export type InterventionQueuePhase = 'loading' | 'ready' | 'stale' | 'error' | 'forbidden';
type State = { page: InterventionPage | null; phase: InterventionQueuePhase; issue: string | null; refreshing: boolean; appending: boolean };
const initial = (): State => ({ page: null, phase: 'loading', issue: null, refreshing: true, appending: false });

export function useInterventionQueue(filter: InterventionFilter) {
  const [state, setState] = useState<State>(initial);
  const generation = useRef(0);
  const pageRef = useRef<InterventionPage | null>(null);
  const busyAppend = useRef(false);
  const busyRefresh = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const consumedBoundary = useRef<string | null>(null);

  const refresh = useCallback(() => {
    generation.current += 1;
    const gen = generation.current;
    requestController.current?.abort();
    requestController.current = new AbortController();
    busyRefresh.current = true;
    busyAppend.current = false;
    setState(previous => ({ ...previous, phase: previous.page ? 'stale' : 'loading', issue: null, refreshing: true, appending: false }));
    void getInterventionPage(filter, undefined, requestController.current.signal).then(page => {
      if (gen !== generation.current) return;
      pageRef.current = page;
      setState({ page, phase: 'ready', issue: null, refreshing: false, appending: false });
    }).catch(error => {
      if (gen !== generation.current || (error instanceof DOMException && error.name === 'AbortError')) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        pageRef.current = null;
        setState({ page: null, phase: 'forbidden', issue: error.message, refreshing: false, appending: false });
        return;
      }
      setState(previous => ({ ...previous, phase: previous.page ? 'stale' : 'error', issue: error instanceof Error ? error.message : 'Müdahale listesi yenilenemedi.', refreshing: false, appending: false }));
    }).finally(() => { if (gen === generation.current) busyRefresh.current = false; });
  }, [filter]);

  const loadMore = useCallback(() => {
    const current = pageRef.current;
    if (!current?.nextCursor || busyAppend.current || busyRefresh.current) return;
    const cursor = current.nextCursor;
    const gen = generation.current;
    busyAppend.current = true;
    setState(previous => ({ ...previous, appending: true, issue: null }));
    void getInterventionPage(filter, cursor).then(next => {
      if (gen !== generation.current || pageRef.current !== current) return;
      const merged = { ...next, items: [...current.items, ...next.items] };
      pageRef.current = merged;
      setState({ page: merged, phase: 'ready', issue: null, refreshing: false, appending: false });
    }).catch(error => {
      if (gen !== generation.current) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        pageRef.current = null;
        setState({ page: null, phase: 'forbidden', issue: error.message, refreshing: false, appending: false });
      } else if (error instanceof ApiError && (
        (error.status === 409 && error.code === 'CURSOR_RESTART_REQUIRED')
        || (error.status === 400 && error.code === 'VALIDATION_ERROR' && Boolean(error.details?.fieldErrors
          && typeof error.details.fieldErrors === 'object' && 'cursor' in error.details.fieldErrors))
      )) {
        pageRef.current = null;
        setState(previous => ({ ...previous, phase: 'stale', issue: null, appending: false }));
        refresh();
      } else {
        setState(previous => ({ ...previous, issue: error instanceof Error ? error.message : 'Sonraki sayfa yüklenemedi.', appending: false }));
      }
    }).finally(() => { if (gen === generation.current) busyAppend.current = false; });
  }, [filter, refresh]);

  useRealtimeInvalidation(['job-card', 'workspace'], () => refresh());

  useEffect(() => {
    pageRef.current = null;
    consumedBoundary.current = null;
    setState(initial());
    refresh();
    return () => { generation.current += 1; requestController.current?.abort(); };
  }, [filter, refresh]);

  useEffect(() => {
    const page = state.page;
    if (state.phase !== 'ready' || !page?.nextRefreshAt || consumedBoundary.current === page.nextRefreshAt) return;
    const delay = Date.parse(page.nextRefreshAt) - Date.now();
    if (delay > 2_147_000_000) return;
    const timer = window.setTimeout(() => {
      if (consumedBoundary.current === page.nextRefreshAt) return;
      consumedBoundary.current = page.nextRefreshAt;
      refresh();
    }, Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [state.page, state.phase, refresh]);

  return { ...state, refresh, loadMore };
}
