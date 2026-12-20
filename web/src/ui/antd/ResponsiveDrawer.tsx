import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';

import { restoreFocus, trapTabKey } from './overlay-focus';
import { lockBodyScroll } from '../scroll-lock';

export type ResponsiveDrawerProps = {
  open: boolean;
  title: string;
  onDismiss: () => void;
  onApply: () => void;
  onClear: () => void;
  clearLabel?: string;
  clearHint?: string;
  hideClear?: boolean;
  children: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * Mobile filter sheet parity drawer. AppShell navigation drawer is intentionally
 * not migrated. Callers keep the desktop vs sheet gate.
 */
export function ResponsiveDrawer({
  open,
  title,
  onDismiss,
  onApply,
  onClear,
  clearLabel = 'Temizle',
  clearHint,
  hideClear,
  children,
  returnFocusRef,
}: ResponsiveDrawerProps): ReactNode {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = returnFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const releaseScrollLock = lockBodyScroll();
    closeRef.current?.focus();
    return () => {
      releaseScrollLock();
      restoreFocus(returnFocusRef, openerRef.current);
    };
  }, [open, returnFocusRef]);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const panel = panelRef.current;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        // The open combobox consumes the first Escape before the sheet closes.
        if (event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"]')) return;
        event.preventDefault();
        onDismiss();
        return;
      }
      trapTabKey(event, panel);
    }
    panel.addEventListener('keydown', onKey);
    return () => panel.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);

  if (!open) return null;

  return (
    <div className="filter-sheet-root" data-servora-responsive-drawer="true">
      <button
        type="button"
        className="filter-sheet-backdrop"
        aria-label="Filtreleri kapat"
        onClick={onDismiss}
      />
      <div
        ref={panelRef}
        className="filter-sheet surface-raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="filter-sheet-header">
          <h2 id={titleId}>{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="secondary-button compact-button"
            onClick={onDismiss}
          >
            Vazgeç
          </button>
        </div>
        <div className="filter-sheet-body">{children}</div>
        <div className="filter-sheet-actions">
          {!!clearHint && <p id={titleId + '-reset'}>{clearHint}</p>}
          {!hideClear && <button type="button" className="secondary-button" onClick={onClear}
            aria-describedby={clearHint ? titleId + '-reset' : undefined}>{clearLabel}</button>}
          <button type="button" className="primary-button compact-button" onClick={onApply}>
            Uygula
          </button>
        </div>
      </div>
    </div>
  );
}
