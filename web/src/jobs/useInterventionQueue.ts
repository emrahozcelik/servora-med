import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { useRealtimeInvalidationWithReason } from '../realtime/RealtimeProvider';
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
  const appendAllowed = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  const consumedBoundary = useRef<string | null>(null);
  const pageReceivedAt = useRef<{ evaluatedAt: string; at: number } | null>(null);

  const refresh = useCallback(() => {
    generation.current += 1;
    const gen = generation.current;
    requestController.current?.abort();
    requestController.current = new AbortController();
    busyRefresh.current = true;
    busyAppend.current = false;
    appendAllowed.current = false;
    setState(previous => ({ ...previous, phase: previous.page ? 'stale' : 'loading', issue: null, refreshing: true, appending: false }));
    void getInterventionPage(filter, undefined, requestController.current.signal).then(page => {
      if (gen !== generation.current) return;
      pageRef.current = page;
      pageReceivedAt.current = { evaluatedAt: page.evaluatedAt, at: performance.now() };
      appendAllowed.current = true;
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
    if (!current?.nextCursor || !appendAllowed.current || busyAppend.current || busyRefresh.current) return;
    const cursor = current.nextCursor;
    const gen = generation.current;
    busyAppend.current = true;
    setState(previous => ({ ...previous, appending: true, issue: null }));
    void getInterventionPage(filter, cursor).then(next => {
      if (gen !== generation.current || pageRef.current !== current) return;
      if (next.evaluatedAt !== current.evaluatedAt) {
        appendAllowed.current = false;
        setState(previous => ({ ...previous, phase: 'stale', issue: 'Liste güncelliğini yitirdi. İlk sayfayı yenileyin.', appending: false }));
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
        appendAllowed.current = false;
        setState(previous => ({ ...previous, phase: 'stale', issue: 'Liste güncel değil. İlk sayfayı yenileyin.', appending: false }));
      } else {
        setState(previous => ({ ...previous, issue: error instanceof Error ? error.message : 'Sonraki sayfa yüklenemedi.', appending: false }));
      }
    }).finally(() => { if (gen === generation.current) busyAppend.current = false; });
  }, [filter, refresh]);

  useRealtimeInvalidationWithReason(['job-list', 'workspace'], (reason) => {
    if (reason === 'fallback' || reason === 'initial') return;
    if (reason === 'reconcile') {
      if (!busyRefresh.current) refresh();
      return;
    }
    generation.current += 1;
    busyAppend.current = false;
    appendAllowed.current = false;
    requestController.current?.abort();
    busyRefresh.current = false;
    if (!pageRef.current) {
      refresh();
      return;
    }
    setState(previous => previous.page
      ? { ...previous, phase: 'stale', issue: null, refreshing: false, appending: false }
      : previous);
  });

  useEffect(() => {
    pageRef.current = null;
    consumedBoundary.current = null;
    pageReceivedAt.current = null;
    appendAllowed.current = false;
    setState(initial());
    refresh();
    return () => { generation.current += 1; requestController.current?.abort(); };
  }, [filter, refresh]);

  useEffect(() => {
    const page = state.page;
    if (state.phase !== 'ready' || !page?.nextRefreshAt || consumedBoundary.current === page.nextRefreshAt) return;
    const boundaryKey = page.nextRefreshAt;
    const delay = Math.max(0, Date.parse(page.nextRefreshAt) - Date.parse(page.evaluatedAt));
    if (delay > 2_147_000_000) return;
    const receivedAt = pageReceivedAt.current?.evaluatedAt === page.evaluatedAt ? pageReceivedAt.current.at : performance.now();
    const targetAt = receivedAt + delay;
    const timer = window.setTimeout(() => {
      if (consumedBoundary.current === boundaryKey) return;
      consumedBoundary.current = boundaryKey;
      refresh();
    }, Math.max(0, targetAt - performance.now()));
    return () => window.clearTimeout(timer);
  }, [state.page, state.phase, refresh]);

  return { ...state, refresh, loadMore };
}
