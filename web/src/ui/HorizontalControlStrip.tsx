import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { useHorizontalOverflow } from './useHorizontalOverflow';
import './horizontal-control-strip.css';

const REVEAL_INSET = 3;
const EDGE_HINT_WIDTH = 18;

function revealControl(strip: HTMLElement, target: HTMLElement) {
  const viewport = strip.getBoundingClientRect();
  const control = target.getBoundingClientRect();
  const left = control.left - viewport.left - strip.clientLeft;
  const right = left + control.width;
  const max = strip.scrollWidth - strip.clientWidth;
  if (max <= 0) return;
  const rightInset = strip.scrollLeft < max - 2 ? EDGE_HINT_WIDTH : REVEAL_INSET;
  if (left < REVEAL_INSET) strip.scrollLeft += left - REVEAL_INSET;
  else if (right > strip.clientWidth - rightInset) strip.scrollLeft += right - strip.clientWidth + rightInset;
}

const SELECTED_CONTROL = '[aria-selected="true"], [aria-pressed="true"]';

function revealCurrent(strip: HTMLElement) {
  const focused = strip.ownerDocument.activeElement;
  const current = focused instanceof HTMLElement && strip.contains(focused)
    ? focused : strip.querySelector<HTMLElement>(SELECTED_CONTROL);
  if (current) revealControl(strip, current);
}

export function HorizontalControlStrip({ activeKey, label, role, className, children }: {
  activeKey: string;
  label?: string;
  role: 'tablist' | 'group';
  className: string;
  children: ReactNode;
}) {
  const { ref, overflow } = useHorizontalOverflow<HTMLDivElement>(activeKey, revealCurrent);
  const previousKey = useRef(activeKey);

  useLayoutEffect(() => {
    if (previousKey.current === activeKey) return;
    previousKey.current = activeKey;
    const strip = ref.current;
    const selected = strip?.querySelector<HTMLElement>(SELECTED_CONTROL);
    if (!strip || !selected) return;
    // Browser Back can change selection while focus is still on the old item.
    // Keep ordinary arrow navigation free to move focus without selecting.
    if (strip.contains(strip.ownerDocument.activeElement)) selected.focus({ preventScroll: true });
    revealControl(strip, selected);
  }, [activeKey, ref]);

  return (
    <div className="horizontal-control-strip" data-overflow-end={overflow ? 'true' : 'false'}>
      <div ref={ref} className={`horizontal-control-scroll ${className}`} role={role} aria-label={label}
        onFocus={event => revealControl(event.currentTarget, event.target)}>
        {children}
      </div>
    </div>
  );
}
