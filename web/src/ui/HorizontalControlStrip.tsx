import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import './horizontal-control-strip.css';

const EDGE_TOLERANCE = 2;
const REVEAL_INSET = 3;
const SELECTED_CONTROL = '[aria-selected="true"], [aria-pressed="true"]';

type OverflowState = {
  start: boolean;
  end: boolean;
};

type PendingReveal = {
  target: HTMLElement;
  clientWidth: number;
  expectedStart: boolean;
  expectedEnd: boolean;
};

function measureOverflow(strip: HTMLElement): OverflowState {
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
  return true;
}

export function HorizontalControlStrip({ activeKey, label, role, className, children }: {
  activeKey: string;
  label?: string;
  role: 'tablist' | 'group';
  className: string;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<OverflowState>({ start: false, end: false });
  const overflowRef = useRef<OverflowState>(overflow);
  const previousKeyRef = useRef<string | null>(null);
  const pendingRevealRef = useRef<PendingReveal | null>(null);

  const syncOverflow = (strip: HTMLElement) => {
    const next = measureOverflow(strip);
    if (next.start === overflowRef.current.start && next.end === overflowRef.current.end) return;
    overflowRef.current = next;
    setOverflow(next);
  };

  // Passive layout, content, and scroll changes only re-measure overflow state;
  // they never reveal, snap back, or move focus.
  useEffect(() => {
    const strip = scrollRef.current;
    if (!strip) return;

    const handleMeasure = () => {
      syncOverflow(strip);
    };

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(handleMeasure)
      : null;

    const observeChildren = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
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

    strip.addEventListener('scroll', handleMeasure, { passive: true });
    window.addEventListener('resize', handleMeasure);

    return () => {
      strip.removeEventListener('scroll', handleMeasure);
      window.removeEventListener('resize', handleMeasure);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, []);

  // Initial mount and explicit selection changes reveal a hidden selected control.
  useLayoutEffect(() => {
    const isMount = previousKeyRef.current === null;
    const keyChanged = previousKeyRef.current !== activeKey;
    if (!isMount && !keyChanged) return;
    previousKeyRef.current = activeKey;

    const strip = scrollRef.current;
    if (!strip) return;
    const selected = strip.querySelector<HTMLElement>(SELECTED_CONTROL);

    if (selected && !isMount && strip.contains(strip.ownerDocument.activeElement)
      && strip.ownerDocument.activeElement !== selected) {
      // Browser Back can change selection while focus is still on the old item.
      // Keep ordinary arrow navigation free to move focus without selecting.
      selected.focus({ preventScroll: true });
    }

    const prevClientWidth = strip.clientWidth;
    const scrolled = selected ? revealControl(strip, selected) : false;
    const next = measureOverflow(strip);
    const overflowChanged = next.start !== overflowRef.current.start || next.end !== overflowRef.current.end;

    if (selected && overflowChanged) {
      pendingRevealRef.current = {
        target: selected,
        clientWidth: prevClientWidth,
        expectedStart: next.start,
        expectedEnd: next.end,
      };
    } else {
      pendingRevealRef.current = null;
    }

    if (overflowChanged) {
      overflowRef.current = next;
      setOverflow(next);
    }
  }, [activeKey]);

  useLayoutEffect(() => {
    const strip = scrollRef.current;
    if (!strip) return;
    syncOverflow(strip);
  }, [children]);

  // Adjust once if showing/hiding an external cue changed the scroll viewport width.
  useLayoutEffect(() => {
    const pending = pendingRevealRef.current;
    if (!pending) return;
    if (overflow.start !== pending.expectedStart || overflow.end !== pending.expectedEnd) return;
    pendingRevealRef.current = null;

    const strip = scrollRef.current;
    if (!strip || !strip.contains(pending.target)) return;
    if (strip.clientWidth === pending.clientWidth) return;

    revealControl(strip, pending.target);
    syncOverflow(strip);
  }, [overflow.start, overflow.end]);

  return (
    <div
      className="horizontal-control-strip"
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
        aria-label={label}
        onFocus={(event) => {
          const strip = event.currentTarget;
          const target = event.target;
          if (!(target instanceof HTMLElement) || target === strip) return;
          const prevClientWidth = strip.clientWidth;
          revealControl(strip, target);
          const next = measureOverflow(strip);
          const overflowChanged = next.start !== overflowRef.current.start
            || next.end !== overflowRef.current.end;
          if (overflowChanged) {
            pendingRevealRef.current = {
              target,
              clientWidth: prevClientWidth,
              expectedStart: next.start,
              expectedEnd: next.end,
            };
          } else {
            pendingRevealRef.current = null;
          }
          if (overflowChanged) {
            overflowRef.current = next;
            setOverflow(next);
          }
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
