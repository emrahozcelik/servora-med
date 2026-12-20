import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Query keys an intervention screen no longer owns (DATA-001 slice B retired
 * `dataScope`). A link or bookmark saved before the retirement is accepted:
 * the key is dropped from the address bar with a replace navigation, so it
 * never reaches a request or a copied URL and no history entry is added.
 * Only these keys are removed; every other query parameter is left alone.
 */
const RETIRED_INTERVENTION_QUERY_KEYS = ['dataScope'] as const;

export function useInterventionUrlCleanup() {
  const { search, hash, state } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(search);
    let changed = false;
    for (const key of RETIRED_INTERVENTION_QUERY_KEYS) {
      if (!params.has(key)) continue;
      params.delete(key);
      changed = true;
    }
    if (!changed) return;
    const next = params.toString();
    navigate({ search: next ? `?${next}` : '', hash }, {
      replace: true, preventScrollReset: true, state,
    });
  }, [hash, navigate, search, state]);
}
