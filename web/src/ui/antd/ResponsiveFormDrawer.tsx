import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';

import { DrawerCloseButton } from '../DrawerCloseButton';
import { lockBodyScroll } from '../scroll-lock';
import { ensureFocusInsideOverlay, restoreFocus, trapTabKey } from './overlay-focus';

export type ResponsiveFormDrawerProps = {
  open: boolean;
  title: string;
  onDismiss: () => void;
  children: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
  rootClassName?: string;
  /** Prevent every dismiss path while an owned form request is in flight. */
  dismissDisabled?: boolean;
};

/**
 * Form-owning drawer for create/edit tasks.
 * Unlike ResponsiveDrawer, this has no Apply/Clear footer.
 * The form child owns its own form-actions (Vazgeç / Kaydet).
 */
export function ResponsiveFormDrawer({
  open,
  title,
  onDismiss,
  children,
  returnFocusRef,
  rootClassName,
  dismissDisabled = false,
}: ResponsiveFormDrawerProps): ReactNode {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  // The latest `open` prop. The focus effect's cleanup closure always sees
  // `open === true`, so it reads this to tell a real close from a replay.
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    openerRef.current = returnFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const releaseScrollLock = lockBodyScroll();
    closeRef.current?.focus();
    return () => {
      releaseScrollLock();
      // StrictMode replays effects on mount (setup → cleanup → setup). Restoring
      // focus from that replay would pull it back out of an open drawer, so a
      // replay is skipped (still mounted and still open); a real close or an
      // unmount still returns focus.
      queueMicrotask(() => {
        if (openRef.current && mountedRef.current) return;
        restoreFocus(returnFocusRef, openerRef.current);
      });
    };
  }, [open, returnFocusRef]);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    const panel = panelRef.current;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!dismissDisabled) onDismiss();
        return;
      }
      trapTabKey(event, panel);
    }
    panel.addEventListener('keydown', onKey);
    return () => panel.removeEventListener('keydown', onKey);
  }, [dismissDisabled, open, onDismiss]);

  // Retry may disappear or become disabled while dismissDisabled stays
  // unchanged. Check after each commit, before the next Tab reaches the page.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const active = document.activeElement;
    if (active === document.body || panel.contains(active)) {
      ensureFocusInsideOverlay(panel);
    }
  });

  if (!open) return null;

  return (
    <div className={`form-drawer-root${rootClassName ? ` ${rootClassName}` : ''}`} data-servora-form-drawer="true">
      <button
        type="button"
        className="form-drawer-backdrop"
        aria-label="Formu kapat"
        disabled={dismissDisabled}
        aria-disabled={dismissDisabled}
        onClick={() => { if (!dismissDisabled) onDismiss(); }}
      />
      <div
        ref={panelRef}
        className="form-drawer surface-raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="form-drawer-header">
          <h2 id={titleId}>{title}</h2>
          <DrawerCloseButton
            ref={closeRef}
            label="Formu kapat"
            disabled={dismissDisabled}
            onClick={() => { if (!dismissDisabled) onDismiss(); }}
          />
        </div>
        <div className="form-drawer-body">{children}</div>
      </div>
    </div>
  );
}
