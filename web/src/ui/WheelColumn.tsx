import { useEffect, useRef, type KeyboardEvent } from 'react';

import type { WheelOption } from './wheel-datetime';

const DEFAULT_ITEM_HEIGHT = 44;
const DEFAULT_VISIBLE_ROWS = 5;
const SETTLE_TIMEOUT_MS = 140;

/**
 * Rendered row height. Follows `--wheel-item-height` (44px at 100% text,
 * 88px at 200%) from the real row box first, then the resolved custom
 * property, then the 44px baseline used without layout (jsdom).
 */
function readItemHeight(scroller: HTMLElement | null): number {
  if (!scroller) return DEFAULT_ITEM_HEIGHT;
  const rendered = scroller
    .querySelector<HTMLElement>('.wheel-column-item')
    ?.getBoundingClientRect().height;
  if (rendered !== undefined && Number.isFinite(rendered) && rendered > 0) return rendered;
  const declared = Number.parseFloat(
    getComputedStyle(scroller).getPropertyValue('--wheel-item-height'),
  );
  if (Number.isFinite(declared) && declared > 0) return declared;
  return DEFAULT_ITEM_HEIGHT;
}

/**
 * Rows that fit the visible column: 5 at 100% text, 3 when enlarged text
 * grows the rows to 88px in a 264px column, 1 on short viewports.
 */
function readVisibleRows(scroller: HTMLElement | null, itemHeight: number): number {
  if (scroller && scroller.clientHeight > 0 && itemHeight > 0) {
    return Math.max(1, Math.round(scroller.clientHeight / itemHeight));
  }
  return DEFAULT_VISIBLE_ROWS;
}

export type WheelColumnProps = {
  /** Accessible column name, e.g. `Saat`. */
  label: string;
  options: readonly WheelOption[];
  /** Selected option value; the item is scrolled to center. */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /**
   * Registers a synchronous reader for the option currently centered by the
   * scroll position. The owning form calls it before committing so a tap on
   * "Tamam" cannot send the value from before a just-finished scroll.
   */
  resolveRef?: { current: (() => string | null) | null };
};

function clampIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(Math.max(index, 0), total - 1);
}

function nearestEnabledIndex(options: readonly WheelOption[], index: number): number {
  if (options.length === 0) return 0;
  const start = clampIndex(index, options.length);
  if (!options[start]?.disabled) return start;
  for (let distance = 1; distance < options.length; distance += 1) {
    const below = start - distance;
    if (below >= 0 && !options[below]?.disabled) return below;
    const above = start + distance;
    if (above < options.length && !options[above]?.disabled) return above;
  }
  return start;
}

function stepEnabledIndex(
  options: readonly WheelOption[],
  from: number,
  delta: number,
): number {
  let index = from;
  let remaining = Math.abs(delta);
  const direction = delta > 0 ? 1 : -1;
  while (remaining > 0) {
    let candidate = index + direction;
    while (candidate >= 0 && candidate < options.length && options[candidate]?.disabled) {
      candidate += direction;
    }
    if (candidate < 0 || candidate >= options.length) break;
    index = candidate;
    remaining -= 1;
  }
  return index;
}

function firstEnabledIndex(options: readonly WheelOption[]): number {
  return options.findIndex((option) => !option.disabled);
}

function lastEnabledIndex(options: readonly WheelOption[]): number {
  for (let index = options.length - 1; index >= 0; index -= 1) {
    if (!options[index]?.disabled) return index;
  }
  return 0;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollColumnTo(element: HTMLElement, top: number, smooth: boolean): void {
  if (typeof element.scrollTo === 'function') {
    element.scrollTo({ top, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
    return;
  }
  element.scrollTop = top;
}

/**
 * One vertical scroll-snap wheel. The column itself is the focusable
 * `spinbutton`; the visible rows are pointer targets that stay out of the
 * accessibility tree so a screen reader hears one value, not 24 buttons.
 *
 * Spinbutton keys follow the ARIA contract: ArrowUp/PageUp/End increase the
 * value, ArrowDown/PageDown/Home decrease it, disabled boundary values are
 * skipped.
 */
export function WheelColumn({
  label,
  options,
  value,
  onChange,
  disabled = false,
  resolveRef,
}: WheelColumnProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleRef = useRef<() => void>(() => {});
  const animatingToRef = useRef<number | null>(null);
  const animationRetriesRef = useRef(0);
  const animateNextRef = useRef(false);
  /** Value chosen by tap/keyboard while the smooth scroll is still moving. */
  const pendingValueRef = useRef<string | null>(null);

  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const selectedOption = options[selectedIndex];
  const allDisabled = options.length === 0 || options.every((option) => option.disabled);
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;

  function clearSettleTimer(): void {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }

  function scheduleSettle(): void {
    clearSettleTimer();
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null;
      settleRef.current();
    }, SETTLE_TIMEOUT_MS);
  }

  function settle(): void {
    const scroller = scrollerRef.current;
    if (!scroller || disabled || allDisabled) return;
    const target = animatingToRef.current;
    if (target !== null) {
      if (Math.abs(scroller.scrollTop - target) > 2 && animationRetriesRef.current < 12) {
        animationRetriesRef.current += 1;
        scheduleSettle();
        return;
      }
      // Reached the programmatic target, or the user interrupted the animation.
      animatingToRef.current = null;
      animationRetriesRef.current = 0;
    }
    const itemHeight = readItemHeight(scroller);
    const rawIndex = clampIndex(Math.round(scroller.scrollTop / itemHeight), options.length);
    const index = nearestEnabledIndex(options, rawIndex);
    const option = options[index];
    if (!option) return;
    // A settled scroll is authoritative from here on.
    pendingValueRef.current = null;
    if (option.value !== value) {
      onChange(option.value);
      return;
    }
    const alignedTop = index * itemHeight;
    if (Math.abs(scroller.scrollTop - alignedTop) > 2) {
      scrollColumnTo(scroller, alignedTop, true);
    }
  }

  useEffect(() => {
    settleRef.current = settle;
  });

  const readCenteredValue = (): string | null => {
    if (disabled || allDisabled) return null;
    if (pendingValueRef.current !== null) return pendingValueRef.current;
    const scroller = scrollerRef.current;
    if (!scroller) return null;
    const itemHeight = readItemHeight(scroller);
    const rawIndex = clampIndex(Math.round(scroller.scrollTop / itemHeight), options.length);
    const index = nearestEnabledIndex(options, rawIndex);
    return options[index]?.value ?? null;
  };

  useEffect(() => {
    if (!resolveRef) return;
    resolveRef.current = readCenteredValue;
    return () => {
      resolveRef.current = null;
    };
  });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    function onScrollEnd() {
      clearSettleTimer();
      settleRef.current();
    }
    scroller.addEventListener('scrollend', onScrollEnd);
    return () => scroller.removeEventListener('scrollend', onScrollEnd);
  }, []);

  useEffect(() => () => clearSettleTimer(), []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const target = selectedIndex * readItemHeight(scroller);
    if (Math.abs(scroller.scrollTop - target) <= 2) return;
    animatingToRef.current = target;
    animationRetriesRef.current = 0;
    scrollColumnTo(scroller, target, animateNextRef.current);
    animateNextRef.current = false;
  }, [selectedIndex]);

  // Row height can change while the wheel is open (text zoom, font load, short
  // viewport). Re-anchor the same selected row to the new offset without
  // changing the value or emitting a change.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let lastItemHeight = readItemHeight(scroller);
    const realign = () => {
      const nextItemHeight = readItemHeight(scroller);
      if (!Number.isFinite(nextItemHeight) || nextItemHeight <= 0) return;
      if (Math.abs(nextItemHeight - lastItemHeight) <= 0.5) return;
      lastItemHeight = nextItemHeight;
      animatingToRef.current = null;
      animationRetriesRef.current = 0;
      const target = selectedIndexRef.current * nextItemHeight;
      if (Math.abs(scroller.scrollTop - target) <= 2) return;
      scrollColumnTo(scroller, target, false);
    };
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(realign);
      observer.observe(scroller);
      const firstItem = scroller.querySelector<HTMLElement>('.wheel-column-item');
      if (firstItem) observer.observe(firstItem);
    }
    window.addEventListener('resize', realign);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', realign);
    };
  }, []);

  function releaseAnimation(): void {
    animatingToRef.current = null;
    animationRetriesRef.current = 0;
    pendingValueRef.current = null;
    clearSettleTimer();
  }

  function selectIndex(index: number): void {
    const option = options[index];
    if (!option || option.disabled) return;
    pendingValueRef.current = option.value;
    animateNextRef.current = true;
    onChange(option.value);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (disabled || allDisabled) return;
    let next = selectedIndex;
    const visibleRows = readVisibleRows(scrollerRef.current, readItemHeight(scrollerRef.current));
    switch (event.key) {
      case 'ArrowUp':
        next = stepEnabledIndex(options, selectedIndex, 1);
        break;
      case 'ArrowDown':
        next = stepEnabledIndex(options, selectedIndex, -1);
        break;
      case 'PageUp':
        next = stepEnabledIndex(options, selectedIndex, visibleRows);
        break;
      case 'PageDown':
        next = stepEnabledIndex(options, selectedIndex, -visibleRows);
        break;
      case 'Home':
        next = firstEnabledIndex(options);
        break;
      case 'End':
        next = lastEnabledIndex(options);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== selectedIndex) selectIndex(next);
  }

  return (
    <div
      ref={rootRef}
      className="wheel-column"
      data-wheel-column={label}
      role="spinbutton"
      tabIndex={disabled || allDisabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, options.length - 1)}
      aria-valuenow={selectedIndex}
      aria-valuetext={selectedOption?.label ?? ''}
      aria-disabled={disabled || allDisabled || undefined}
      onKeyDown={handleKeyDown}
    >
      <span className="wheel-column-highlight" aria-hidden="true" />
      <div
        ref={scrollerRef}
        className="wheel-column-scroller"
        tabIndex={-1}
        aria-hidden="true"
        onPointerDown={releaseAnimation}
        onTouchStart={releaseAnimation}
        onScroll={() => {
          // A scroll outside a programmatic animation is user-driven, so the
          // tapped/keyboard value is no longer the visible center.
          if (animatingToRef.current === null) pendingValueRef.current = null;
          scheduleSettle();
        }}
      >
        {options.map((option, index) => (
          <span
            key={`${option.value}-${index}`}
            className="wheel-column-item"
            data-wheel-selected={option.value === value ? 'true' : undefined}
            data-wheel-disabled={option.disabled ? 'true' : undefined}
            onClick={() => {
              if (disabled || option.disabled) return;
              rootRef.current?.focus({ preventScroll: true });
              selectIndex(index);
            }}
          >
            {option.label}
          </span>
        ))}
      </div>
      <span className="wheel-column-fade wheel-column-fade--top" aria-hidden="true" />
      <span className="wheel-column-fade wheel-column-fade--bottom" aria-hidden="true" />
    </div>
  );
}
