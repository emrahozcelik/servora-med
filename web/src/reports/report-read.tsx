import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { ResultState } from '../ui/antd/ResultState';
import { SessionReadError } from '../ui/SessionReadError';

export type ReportAccess = 401 | 403 | null;
export type ReportIdentity = { onRevalidate?: () => void };

export function reportAccess(reason: unknown): ReportAccess {
  return reason instanceof ApiError && (reason.status === 401 || reason.status === 403)
    ? reason.status : null;
}

export function ReportDenied({ status, onRevalidate, onRetry, resource }: ReportIdentity & {
  status: 401 | 403;
  resource?: string;
  onRetry: () => void;
}) {
  return status === 401
    ? <SessionReadError headingLevel={2} onRevalidate={onRevalidate} onRetry={onRetry} />
    : <ResultState status="403" headingLevel={2} title={resource ? resource + ' için erişim yetkiniz yok' : 'Bu rapora erişim yetkiniz yok'} />;
}

type Read<T> = {
  key: string;
  report: T | null;
  error: string;
  access: ReportAccess;
  refreshedAt: Date | null;
};

// Bind the first render to the applied query. Invalidate requests on commit,
// before passive effects start the next read, including back/forward navigation.
export function useReportRead<T>(key: string) {
  const [result, setResult] = useState<Read<T> | null>(null);
  const sequence = useRef(0);
  useLayoutEffect(() => () => { sequence.current += 1; }, [key]);
  const begin = useCallback((keepVisible = false) => {
    const id = ++sequence.current;
    const current = () => id === sequence.current;
    setResult(previous => keepVisible && previous?.key === key && previous.report
      ? previous : null);
    return {
      succeed(report: T) {
        if (!current()) return false;
        setResult({ key, report, error: '', access: null, refreshedAt: new Date() });
        return true;
      },
      fail(reason: unknown, fallback: string, retainOnOutage = false) {
        if (!current()) return;
        const error = reason instanceof Error && reason.message ? reason.message : fallback;
        const outage = reason instanceof ApiError &&
          (reason.status >= 500 || (reason.status === 0 && reason.code === 'NETWORK_ERROR'));
        setResult(previous => retainOnOutage && keepVisible && outage &&
          previous?.key === key && previous.report
          ? { ...previous, error }
          : { key, report: null, access: reportAccess(reason), refreshedAt: null, error });
      },
    };
  }, [key]);
  const visible = result?.key === key ? result : null;
  return {
    begin, loading: !visible, report: visible?.report ?? null, error: visible?.error ?? '',
    access: visible?.access ?? null, refreshedAt: visible?.refreshedAt ?? null,
  };
}
