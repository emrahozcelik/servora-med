import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../services/api';
import {
  getInterventionReport,
  type InterventionReportPage, type InterventionReportSelection,
} from './intervention-report-api';

type ReportState = {
  page: InterventionReportPage | null;
  pending: 'first' | 'more' | null;
  error: 'forbidden' | 'first' | 'more' | null;
  restart: boolean;
};

const initial: ReportState = { page: null, pending: 'first', error: null, restart: false };

function cursorRestart(error: unknown) {
  return error instanceof ApiError && error.status === 409 && error.code === 'CURSOR_RESTART_REQUIRED';
}

export function useInterventionReport(selection: InterventionReportSelection) {
  const [result, setResult] = useState<{ selection: InterventionReportSelection; state: ReportState } | null>(null);
  const state = result?.selection === selection ? result.state : initial;
  const request = useRef<AbortController | null>(null);

  const load = useCallback(async (previous: InterventionReportPage | null = null) => {
    if (request.current) return;
    const cursor = previous?.detail?.nextCursor ?? null;
    if (previous && !cursor) return;

    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    const setState = (state: ReportState) => setResult({ selection, state });
    let restart = false;
    setState({ page: previous, pending: cursor ? 'more' : 'first', error: null, restart });
    const currentSelection = previous
      ? { ...selection, fromDate: previous.range.fromDate, toDate: previous.range.toDate }
      : selection;
    try {
      let page: InterventionReportPage;
      try {
        page = await getInterventionReport(currentSelection, cursor, signal);
      } catch (error) {
        if (!cursor || signal.aborted || !cursorRestart(error)) throw error;
        restart = true;
        previous = null;
        setState({ ...initial, restart });
        page = await getInterventionReport(currentSelection, null, signal);
      }
      if (signal.aborted) return;

      if (previous?.detail && page.detail) {
        if (previous.evaluatedAt !== page.evaluatedAt || previous.detail.total !== page.detail.total
            || previous.range.startAt !== page.range.startAt || previous.range.endExclusiveAt !== page.range.endExclusiveAt
            || previous.range.timeZone !== page.range.timeZone) {
          throw new ApiError(0, 'INVALID_RESPONSE', 'Rapor sayfaları aynı değerlendirmeye ait değil.');
        }
        page = { ...previous, detail: { ...page.detail, items: [...previous.detail.items, ...page.detail.items] } };
      }
      setState({ page, pending: null, error: null, restart });
    } catch (error) {
      if (signal.aborted) return;
      const forbidden = error instanceof ApiError && (error.status === 401 || error.status === 403);
      setState({
        page: forbidden ? null : previous,
        pending: null,
        error: forbidden ? 'forbidden' : previous ? 'more' : 'first',
        restart,
      });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [selection]);

  useEffect(() => {
    void load();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  return { ...state, refresh: () => void load(), loadMore: () => void load(state.page) };
}
