import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';

import { HorizontalControlStrip } from './HorizontalControlStrip';
import './route-nav-strip.css';

export type RouteNavItem = {
  key: string;
  label: string;
  to: string;
  state?: unknown;
};

export type RouteNavStripProps = {
  items: RouteNavItem[];
  activeKey: string;
  ariaLabel: string;
  className?: string;
};

/**
 * Named `<nav>` strip of real route links inside `HorizontalControlStrip`.
 * Keeps single-row horizontal scroll and overflow cues on narrow viewports
 * while preserving normal link navigation and document Tab order (UI-009 P-05).
 */
export function RouteNavStrip({
  items,
  activeKey,
  ariaLabel,
  className,
}: RouteNavStripProps): ReactNode {
  const stripClassName = className
    ? `servora-route-nav__list ${className}`
    : 'servora-route-nav__list';

  return (
    <nav className="servora-route-nav" aria-label={ariaLabel}>
      <HorizontalControlStrip activeKey={activeKey} className={stripClassName}>
        {items.map((item) => (
          <Link
            key={item.key}
            to={item.to}
            state={item.state}
            aria-current={item.key === activeKey ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
      </HorizontalControlStrip>
    </nav>
  );
}
