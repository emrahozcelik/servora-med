import { useCallback, useEffect, useState, type RefObject } from 'react';

import { INTERVENTION_FILTERS, type InterventionFilter } from './intervention-queue-api';

type ReturnView = 'active' | 'tracking' | 'history';
type PendingReturn = { view: ReturnView; scrollY: number; target: string; filter?: InterventionFilter; search?: string };

function storedReturn(key: string): PendingReturn | null {
  try {
    const stored = sessionStorage.getItem(key);
    if (!stored) return null;
    const saved = JSON.parse(stored) as Partial<PendingReturn> & { jobId?: string } | null;
    const target = saved?.target ?? saved?.jobId;
    if (typeof target !== 'string' || typeof saved?.scrollY !== 'number' || !Number.isFinite(saved.scrollY)) return null;
    if (saved.view === 'history' && typeof saved.search === 'string') {
      return { view: 'history', target, scrollY: saved.scrollY, search: saved.search };
    }
    if (saved.view === 'tracking') return { view: 'tracking', target, scrollY: saved.scrollY };
    if ((saved.view === 'active' || saved.view === undefined) && saved.filter && INTERVENTION_FILTERS.includes(saved.filter)) {
      return { view: 'active', target, scrollY: saved.scrollY, filter: saved.filter };
    }
  } catch {
    // Storage is optional; the browser can still handle navigation.
  }
  return null;
}

export function useInterventionReturn(key: string, view: ReturnView, search?: string) {
  const [pending, setPending] = useState(() => {
    const stored = storedReturn(key);
    return stored?.view === view && (view !== 'history' || stored.search === search) ? stored : null;
  });

  useEffect(() => {
    if (pending !== null) return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Storage is optional.
    }
  }, [key, pending]);

  const finish = useCallback(() => setPending(null), []);

  return {
    pending,
    finish,
    remember(target: string, filter?: InterventionFilter) {
      try {
        sessionStorage.setItem(key, JSON.stringify({ view, target, scrollY: window.scrollY, filter, search }));
      } catch {
        // The browser's own restoration remains available without storage.
      }
    },
  };
}

export function useRestoreInterventionReturn(
  state: ReturnType<typeof useInterventionReturn>,
  phase: string,
  panel: RefObject<HTMLElement | null>,
) {
  const { pending, finish } = state;
  useEffect(() => {
    if (!pending || !['ready', 'error', 'forbidden'].includes(phase)) return;
    const frame = requestAnimationFrame(() => {
      const target = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-return-target]') ?? [])
        .find((element) => element.dataset.returnTarget === pending.target);
      if (target) window.scrollTo({ top: Math.max(0, pending.scrollY), behavior: 'auto' });
      const fallback = panel.current?.querySelector<HTMLElement>('[data-intervention-return-fallback]');
      (target ?? fallback)?.focus({ preventScroll: Boolean(target) });
      finish();
    });
    return () => cancelAnimationFrame(frame);
  }, [finish, panel, pending, phase]);
}
