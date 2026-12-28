import { useEffect, useEffectEvent, useRef, useState } from 'react';

export const SEARCH_DEBOUNCE_MS = 300;

/** Keep the latest filter context without restarting the clock on unrelated renders. */
export function useLiveSearch(value: string, applied: string, apply: (query: string) => void) {
  const commit = useEffectEvent(apply);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function cancel() {
    clearTimeout(timer.current);
    timer.current = undefined;
  }

  useEffect(() => {
    if (value === applied) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      commit(value);
    }, value ? SEARCH_DEBOUNCE_MS : 0);
    return cancel;
  }, [value, applied]);

  return function flush() {
    cancel();
    if (value !== applied) apply(value);
  };
}

/** URL-owned lists invalidate old results immediately and defer only the read. */
export function useListQuery(value = '') {
  const [query, setQuery] = useState(value);
  const flush = useLiveSearch(value, query, setQuery);
  return { query, flush };
}
