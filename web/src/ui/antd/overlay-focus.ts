import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';

const FOCUSABLE =
  'summary, button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isAvailable(element: HTMLElement): boolean {
  if (!element.isConnected || element.matches(':disabled, input[type="hidden"]')
    || element.closest('[hidden], [inert]')) return false;
  if (element.checkVisibility) return element.checkVisibility({ visibilityProperty: true });
  // Fall back to explicit hiding when layout information is unavailable.
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.style.display === 'none' || node.style.visibility === 'hidden') return false;
  }
  return true;
}

/**
 * UI-GUARD-001: focus moved into a modal dialog that sits above `own` (later in
 * document order, e.g. the shared unsaved-changes guard). A focus containment
 * must yield to it instead of pulling focus back, or two traps fight.
 */
export function focusMovedToUpperModal(own: Element | null | undefined, target: EventTarget | null): boolean {
  if (!own || !(target instanceof Element)) return false;
  const modal = target.closest('[role="dialog"][aria-modal="true"]');
  if (!modal || modal === own || own.contains(modal) || modal.contains(own)) return false;
  return (own.compareDocumentPosition(modal) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

export function focusableElements(root: HTMLElement | null): HTMLElement[] {
  return Array.from(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((element) =>
    (element.getAttribute('tabindex') === null || element.tabIndex >= 0)
    && isAvailable(element),
  );
}

export function trapTabKey(
  event: ReactKeyboardEvent<HTMLElement> | KeyboardEvent,
  root: HTMLElement | null,
): void {
  if (event.key !== 'Tab' || event.defaultPrevented || !root) return;
  const active = document.activeElement;
  const owner = active?.closest('[role="dialog"][aria-modal="true"]');
  if (owner && owner !== root && root.contains(owner)) return;

  const stops = focusableElements(root);
  const first = stops[0];
  const last = stops.at(-1);
  const atBoundary = active === (event.shiftKey ? first : last);
  if (stops.length > 1 && active !== root && root.contains(active) && !atBoundary) return;

  // Only redirected Tab navigation needs a keyboard indicator. Leave the
  // browser in charge of intermediate stops (including native date fields).
  event.preventDefault();
  const target = (event.shiftKey ? last : first) ?? root;
  target.focus({ focusVisible: true });
}

export function restoreFocus(
  returnFocusRef?: RefObject<HTMLElement | null>,
  fallback?: RefObject<HTMLElement | null> | HTMLElement | null,
): void {
  const preferred = returnFocusRef?.current ?? null;
  const fallbackEl = fallback instanceof HTMLElement
    ? fallback
    : fallback?.current ?? null;
  queueMicrotask(() => {
    const active = document.activeElement;
    const dialog = active?.closest('[role="dialog"][aria-modal="true"]');
    for (const target of [preferred, fallbackEl]) {
      if (!target || !isAvailable(target)) continue;
      // Preserve a dialog's chosen control. Its root can hold focus briefly
      // while a nested picker unmounts, before the picker restores its opener.
      if (dialog && (active !== dialog || !dialog.contains(target))) continue;
      target.focus();
      if (document.activeElement === target) return;
    }
  });
}

/** Focus preferred control when enabled; otherwise keep focus on the dialog root. */
export function focusOverlay(
  dialog: HTMLElement | null,
  preferred: HTMLButtonElement | null | undefined,
): void {
  if (preferred && !preferred.disabled) {
    preferred.focus();
    return;
  }
  dialog?.focus();
}

/** When pending disables controls, ensure active focus stays inside the dialog. */
export function ensureFocusInsideOverlay(
  dialog: HTMLElement | null,
  preferred?: HTMLButtonElement | null,
): void {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement
    && dialog?.contains(active)
    && isAvailable(active)
  ) {
    return;
  }
  focusOverlay(dialog, preferred ?? null);
}
