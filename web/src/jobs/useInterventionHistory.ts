import { useCallback, useEffect, useRef, useState } from 'react';

import { useRealtimeInvalidationWithReason } from '../realtime/RealtimeProvider';
import { ApiError } from '../services/api';
import { getInterventionHistory, historyKey, type HistoryPage, type HistorySelection } from './intervention-history-api';

type HistoryState = {
  page: HistoryPage | null;
  phase: 'loading' | 'ready' | 'stale' | 'error' | 'forbidden';
  appending: boolean;
  refreshing: boolean;
  issue: string | null;
  paginationIssue: boolean;
};

const initial: HistoryState = { page: null, phase: 'loading', appending: false, refreshing: true, issue: null, paginationIssue: false };

function cursorRejected(error: ApiError) {
  const fields = error.details?.fieldErrors;
  return error.code === 'CURSOR_RESTART_REQUIRED'
    || (error.code === 'VALIDATION_ERROR' && fields != null && typeof fields === 'object' && 'cursor' in fields);
}

export function useInterventionHistory(selection: HistorySelection) {
  const [state, setState] = useState(initial);
  const request = useRef<AbortController | null>(null);
  const current = useRef(initial);
  const readingSelection = useRef<HistorySelection | null>(null);

  const update = useCallback((next: HistoryState) => {
    current.current = next;
    setState(next);
  }, []);

  const read = useCallback((append: boolean) => {
    const previous = current.current;
    const cursor = append ? previous.page?.nextCursor ?? null : null;
    if (append && (!cursor || request.current || previous.phase !== 'ready')) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    update({
      ...previous, issue: null, appending: append, refreshing: !append,
      phase: append ? 'ready' : previous.page ? 'stale' : 'loading',
    });

    void getInterventionHistory(selection, cursor, controller.signal).then((page) => {
      if (controller.signal.aborted) return;
      if (append && previous.page) {
        const seen = new Set(previous.page.items.map(historyKey));
        page.items = [...previous.page.items, ...page.items.filter((item) => !seen.has(historyKey(item)))];
      }
      update({ ...initial, page, phase: 'ready', refreshing: false });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const stopped = { ...previous, refreshing: false, appending: false };
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        update({ ...initial, phase: 'forbidden', refreshing: false });
      } else if (append && error instanceof ApiError && cursorRejected(error)) {
        update({ ...stopped, phase: 'stale', paginationIssue: true, issue: 'Sayfalama oturumu sona erdi. İlk sayfayı yenileyin.' });
      } else {
        update({
          ...stopped, paginationIssue: append || previous.paginationIssue,
          phase: append ? 'ready' : previous.page ? 'stale' : 'error',
          issue: append ? 'Sonraki sayfa yüklenemedi.' : 'Geçmiş yüklenemedi.',
        });
      }
    }).finally(() => {
      if (request.current === controller) request.current = null;
    });
  }, [selection, update]);

  const refresh = useCallback(() => read(false), [read]);
  const loadMore = useCallback(() => read(true), [read]);

  useEffect(() => {
    readingSelection.current = selection;
    update(initial);
    refresh();
    return () => {
      readingSelection.current = null;
      request.current?.abort();
      request.current = null;
    };
  }, [refresh, selection, update]);

  useRealtimeInvalidationWithReason(['job-list', 'workspace'], (reason) => {
    if (readingSelection.current !== selection) return;
    if (reason !== 'change' || !current.current.page) {
      if (reason !== 'fallback' || !request.current || current.current.appending) refresh();
      return;
    }
    request.current?.abort();
    request.current = null;
    update({ ...current.current, phase: 'stale', issue: null, paginationIssue: false, appending: false, refreshing: false });
  });

  return { ...(readingSelection.current === selection ? state : initial), refresh, loadMore };
}
