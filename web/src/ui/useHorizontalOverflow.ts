import { useEffect, useRef, useState } from 'react';

/**
 * Tracks whether a horizontally scrollable strip still has content beyond its
 * right edge, so a clipped strip can always show an overflow affordance
 * (DECISIONS.md UI-005). `resetKey` re-measures after content changes.
 */
export function useHorizontalOverflow<T extends HTMLElement>(resetKey: unknown, onLayout?: (element: T) => void) {
  const ref = useRef<T | null>(null);
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      setOverflow(element.scrollLeft + element.clientWidth < element.scrollWidth - 2);
    };
    const updateLayout = () => {
      onLayout?.(element);
      update();
    };
    updateLayout();
    const observer = onLayout && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateLayout) : null;
    observer?.observe(element);
    if (observer) for (const child of element.children) observer.observe(child);
    element.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', updateLayout);
    return () => {
      element.removeEventListener('scroll', update);
      window.removeEventListener('resize', updateLayout);
      observer?.disconnect();
    };
  }, [resetKey, onLayout]);

  return { ref, overflow };
}
