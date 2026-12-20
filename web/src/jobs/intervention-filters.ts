import { buildContextState, type ContextReturnLocation } from '../shell/context-return';

export type InterventionDateRange = { fromDate?: string; toDate?: string };

export function interventionCalendarInstant(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime())
    && date.toISOString().slice(0, 10) === value ? date.getTime() : NaN;
}

export function interventionRangeError(from: string, to: string, maximum = '9999-12-30') {
  const start = interventionCalendarInstant(from);
  const end = interventionCalendarInstant(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || from < '0001-01-02') return 'Başlangıç ve bitiş tarihlerini seçin.';
  if (start > end) return 'Başlangıç tarihi bitiş tarihinden sonra olamaz.';
  if (to > maximum) return maximum === '9999-12-30'
    ? 'Geçerli bir bitiş tarihi seçin.' : 'Bitiş tarihi bugün veya daha önce olmalıdır.';
  if ((end - start) / 86_400_000 >= 31) return 'En fazla 31 günlük bir aralık seçin.';
  return '';
}

export const INTERVENTION_INVALID_RANGE_NOTICE = 'Bağlantıdaki tarih aralığı geçersiz. Varsayılan aralık gösteriliyor.';

export function readInterventionDateSelection(params: URLSearchParams): { range: InterventionDateRange; invalid: boolean } {
  const starts = params.getAll('fromDate');
  const ends = params.getAll('toDate');
  if (!starts.length && !ends.length) return { range: {}, invalid: false };
  const [fromDate] = starts;
  const [toDate] = ends;
  if (starts.length !== 1 || ends.length !== 1 || !fromDate || !toDate || interventionRangeError(fromDate, toDate)) {
    return { range: {}, invalid: true };
  }
  return { range: { fromDate, toDate }, invalid: false };
}

export function interventionFilterParams(range: InterventionDateRange) {
  const params = new URLSearchParams();
  if (range.fromDate && range.toDate) {
    params.set('fromDate', range.fromDate);
    params.set('toDate', range.toDate);
  }
  return params;
}

export function interventionFilterHref(path: string, params: URLSearchParams) {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function interventionReturnTarget(state: unknown, pathname: string): ContextReturnLocation | null {
  if (!state || typeof state !== 'object' || !('from' in state)) return null;
  const from = state.from;
  if (!from || typeof from !== 'object' || !('pathname' in from) || from.pathname !== pathname) return null;
  return buildContextState(from)?.from ?? null;
}

/** Filter keys that survive a return-target rewrite. */
const INTERVENTION_RETURN_KEYS = ['view', 'filter', 'metric'] as const;

export function syncInterventionReturn(state: unknown, pathname: string, range: InterventionDateRange) {
  const from = interventionReturnTarget(state, pathname);
  if (!from) return state;
  const current = new URLSearchParams(from.search);
  // Rebuild from the owned keys only, so a retired parameter stored in an old
  // return state is not copied into the target link.
  const params = new URLSearchParams();
  for (const key of INTERVENTION_RETURN_KEYS) {
    for (const value of current.getAll(key)) params.append(key, value);
  }
  for (const [field, value] of interventionFilterParams(range)) params.set(field, value);
  const search = params.toString();
  return { ...(state as object), from: { ...from, search: search ? `?${search}` : '' } };
}
