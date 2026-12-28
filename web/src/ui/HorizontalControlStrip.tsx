import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import './horizontal-control-strip.css';

const EDGE_TOLERANCE = 2;
const REVEAL_INSET = 3;
const MAX_REVEAL_PASSES = 3;
const SELECTED_CONTROL = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]';

type OverflowState = {
  start: boolean;
  end: boolean;
};

type PendingReveal = {
  target: HTMLElement;
  clientWidth: number;
  passes: number;
};

function getActiveControl(strip: HTMLElement): HTMLElement | null {
  const activeElement = strip.ownerDocument.activeElement;
  if (activeElement instanceof HTMLElement && strip.contains(activeElement)) {
    return activeElement;
  }
  return strip.querySelector<HTMLElement>(SELECTED_CONTROL);
}

function getInnerWidth(element: HTMLElement): number {
  if (typeof getComputedStyle !== 'function') return element.clientWidth;
  const style = getComputedStyle(element);
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0;
  const paddingRight = Number.parseFloat(style.paddingRight) || 0;
  return Math.max(0, element.clientWidth - paddingLeft - paddingRight);
}

function measureOverflow(strip: HTMLElement, outer: HTMLElement | null = strip.parentElement): OverflowState {
  const outerWidth = outer ? getInnerWidth(outer) : 0;
  const availableWidth = outerWidth > 0 ? outerWidth : strip.clientWidth;
  if (strip.scrollWidth <= availableWidth + EDGE_TOLERANCE) {
    return { start: false, end: false };
  }
  return {
    start: strip.scrollLeft > EDGE_TOLERANCE,
    end: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - EDGE_TOLERANCE,
  };
}

function revealControl(strip: HTMLElement, target: HTMLElement): boolean {
  const max = strip.scrollWidth - strip.clientWidth;
  if (max <= 0) return false;

  const viewport = strip.getBoundingClientRect();
  const control = target.getBoundingClientRect();
  const left = control.left - viewport.left - strip.clientLeft;
  const right = left + control.width;
  const currentScrollLeft = strip.scrollLeft;

  let nextScrollLeft = currentScrollLeft;
  if (left < 0) {
    nextScrollLeft = currentScrollLeft + left - REVEAL_INSET;
  } else if (right > strip.clientWidth) {
    const maxShiftForLeft = Math.max(0, left - REVEAL_INSET);
    const shift = Math.min(right - strip.clientWidth + REVEAL_INSET, maxShiftForLeft);
    nextScrollLeft = currentScrollLeft + shift;
  }

  nextScrollLeft = Math.max(0, Math.min(max, nextScrollLeft));
  if (nextScrollLeft === currentScrollLeft) return false;
  strip.scrollLeft = nextScrollLeft;
  return strip.scrollLeft !== currentScrollLeft;
}

export function HorizontalControlStrip({
  activeKey, label, role, className, containerClassName, moveFocusOnSelectionChange = true, revealOnResize = false, children,
}: {
  activeKey: string;
  label?: string;
  role?: 'tablist' | 'group';
  className: string;
  containerClassName?: string;
  moveFocusOnSelectionChange?: boolean;
  /** Keep a selected report link visible through font changes and viewport resizing. */
  revealOnResize?: boolean;
  children: ReactNode;
}) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<OverflowState>({ start: false, end: false });
  const overflowRef = useRef<OverflowState>(overflow);
  const previousKeyRef = useRef<string | null>(null);
  const pendingRevealRef = useRef<PendingReveal | null>(null);
  const programmaticScrollRef = useRef<number | null>(null);
  const userScrolledRef = useRef(false);
  const ignoringFocusRevealRef = useRef(false);
  const lastScrollWidthRef = useRef<number | null>(null);

  const syncOverflow = (strip: HTMLElement) => {
    lastScrollWidthRef.current = strip.scrollWidth;
    const next = measureOverflow(strip, outerRef.current ?? strip.parentElement);
    if (next.start === overflowRef.current.start && next.end === overflowRef.current.end) return;
    overflowRef.current = next;
    setOverflow(next);
  };

  const applyProgrammaticReveal = (strip: HTMLElement, target: HTMLElement) => {
    if (!revealControl(strip, target)) return false;
    programmaticScrollRef.current = strip.scrollLeft;
    userScrolledRef.current = false;
    return true;
  };

  const startReveal = (strip: HTMLElement, target: HTMLElement) => {
    const prevClientWidth = strip.clientWidth;
    lastScrollWidthRef.current = strip.scrollWidth;
    userScrolledRef.current = false;
    if (!applyProgrammaticReveal(strip, target)) {
      programmaticScrollRef.current = strip.scrollLeft;
    }
    const next = measureOverflow(strip, outerRef.current ?? strip.parentElement);
    const overflowChanged = next.start !== overflowRef.current.start || next.end !== overflowRef.current.end;

    if (overflowChanged) {
      pendingRevealRef.current = {
        target,
        clientWidth: prevClientWidth,
        passes: 0,
      };
      overflowRef.current = next;
      setOverflow(next);
    } else {
      pendingRevealRef.current = null;
    }
  };

  // Once manually scrolled, measuring must not snap back to the selection.
  useEffect(() => {
    const strip = scrollRef.current;
    if (!strip) return;
    const outer = outerRef.current ?? strip.parentElement;

    const handleMeasure = () => {
      const prevScrollWidth = lastScrollWidthRef.current;
      const currentScrollWidth = strip.scrollWidth;
      if (
        prevScrollWidth !== null
        && (revealOnResize || currentScrollWidth > prevScrollWidth)
        && !pendingRevealRef.current
        && !userScrolledRef.current
      ) {
        const target = getActiveControl(strip);
        if (target) {
          startReveal(strip, target);
          return;
        }
      }
      syncOverflow(strip);
    };

    const handleScroll = () => {
      const programmaticScrollLeft = programmaticScrollRef.current;
      if (programmaticScrollLeft !== null && Math.abs(strip.scrollLeft - programmaticScrollLeft) < 0.5) {
        programmaticScrollRef.current = null;
      } else {
        programmaticScrollRef.current = null;
        userScrolledRef.current = true;
        pendingRevealRef.current = null;
      }
      syncOverflow(strip);
    };

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(handleMeasure)
      : null;

    const observeChildren = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      if (outer) resizeObserver.observe(outer);
      resizeObserver.observe(strip);
      for (const child of strip.children) resizeObserver.observe(child);
    };

    observeChildren();
    const mutationObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          observeChildren();
          handleMeasure();
        })
      : null;
    mutationObserver?.observe(strip, { childList: true });

    strip.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleMeasure);

    return () => {
      strip.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleMeasure);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [revealOnResize]);

  // Initial mount and explicit selection changes reveal a hidden selected control.
  useLayoutEffect(() => {
    const isMount = previousKeyRef.current === null;
    const keyChanged = previousKeyRef.current !== activeKey;
    if (!isMount && !keyChanged) return;
    previousKeyRef.current = activeKey;

    const strip = scrollRef.current;
    if (!strip) return;
    const selected = strip.querySelector<HTMLElement>(SELECTED_CONTROL);
    const focusInside = strip.contains(strip.ownerDocument.activeElement);

    if (moveFocusOnSelectionChange && selected && !isMount && focusInside && strip.ownerDocument.activeElement !== selected) {
      // Browser Back can change selection while focus is still on the old item.
      // Keep ordinary arrow navigation free to move focus without selecting.
      ignoringFocusRevealRef.current = true;
      try {
        selected.focus({ preventScroll: true });
      } finally {
        ignoringFocusRevealRef.current = false;
      }
    }

    // Background selection changes (activeKey changes while focus is outside the strip)
    // must not override a user's manual scroll or move focus.
    if (!isMount && !focusInside && userScrolledRef.current) {
      pendingRevealRef.current = null;
      syncOverflow(strip);
      return;
    }

    const target = moveFocusOnSelectionChange ? selected : getActiveControl(strip);
    if (target) {
      startReveal(strip, target);
    } else {
      pendingRevealRef.current = null;
      syncOverflow(strip);
    }
  }, [activeKey, moveFocusOnSelectionChange]);

  useLayoutEffect(() => {
    const strip = scrollRef.current;
    if (!strip) return;
    if (!pendingRevealRef.current && !userScrolledRef.current) {
      const target = getActiveControl(strip);
      if (target) {
        startReveal(strip, target);
        return;
      }
    }
    syncOverflow(strip);
  }, [children]);

  // Re-check reveal visibility while overflow cues settle, bounded to prevent oscillation.
  useLayoutEffect(() => {
    const strip = scrollRef.current;
    if (!overflow.start && !overflow.end && strip && strip.scrollLeft > 0) {
      const prevScrollLeft = strip.scrollLeft;
      strip.scrollLeft = 0;
      if (strip.scrollLeft !== prevScrollLeft) {
        programmaticScrollRef.current = 0;
      }
    }

    const pending = pendingRevealRef.current;
    if (!pending) return;
    if (overflow.start !== overflowRef.current.start || overflow.end !== overflowRef.current.end) return;

    if (!strip || !strip.contains(pending.target)) {
      pendingRevealRef.current = null;
      return;
    }

    const currentClientWidth = strip.clientWidth;
    if (pendingRevealRef.current !== pending) return;
    if (currentClientWidth === pending.clientWidth) {
      pendingRevealRef.current = null;
      return;
    }

    applyProgrammaticReveal(strip, pending.target);
    if (pendingRevealRef.current !== pending) return;

    const next = measureOverflow(strip, outerRef.current ?? strip.parentElement);
    const overflowChanged = next.start !== overflowRef.current.start || next.end !== overflowRef.current.end;
    const nextPasses = pending.passes + 1;

    if (overflowChanged && nextPasses < MAX_REVEAL_PASSES) {
      pendingRevealRef.current = {
        target: pending.target,
        clientWidth: currentClientWidth,
        passes: nextPasses,
      };
    } else {
      pendingRevealRef.current = null;
    }

    if (overflowChanged) {
      overflowRef.current = next;
      setOverflow(next);
    }
  }, [overflow.start, overflow.end]);

  return (
    <div
      ref={outerRef}
      className={containerClassName ? `horizontal-control-strip ${containerClassName}` : 'horizontal-control-strip'}
      data-overflow-start={overflow.start ? 'true' : 'false'}
      data-overflow-end={overflow.end ? 'true' : 'false'}
    >
      <span
        className="horizontal-control-cue horizontal-control-cue--start"
        data-overflow-cue="start"
        aria-hidden="true"
        hidden={!overflow.start}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" focusable="false" aria-hidden="true">
          <path
            d="M7.5 2.5 4 6l3.5 3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <div
        ref={scrollRef}
        className={`horizontal-control-scroll ${className}`}
        role={role}
        aria-label={role ? label : undefined}
        onFocus={(event) => {
          if (ignoringFocusRevealRef.current) return;
          const strip = event.currentTarget;
          const target = event.target;
          if (!(target instanceof HTMLElement) || target === strip) return;
          startReveal(strip, target);
        }}
      >
        {children}
      </div>
      <span
        className="horizontal-control-cue horizontal-control-cue--end"
        data-overflow-cue="end"
        aria-hidden="true"
        hidden={!overflow.end}
      >
        <svg viewBox="0 0 12 12" width="12" height="12" focusable="false" aria-hidden="true">
          <path
            d="M4.5 2.5 8 6l-3.5 3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
}
