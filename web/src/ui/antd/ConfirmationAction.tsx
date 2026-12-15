import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type RefObject,
  type KeyboardEvent,
} from 'react';

import {
  ensureFocusInsideOverlay,
  focusMovedToUpperModal,
  focusOverlay,
  restoreFocus,
  trapTabKey,
} from './overlay-focus';

export type ConfirmationActionProps = {
  open: boolean;
  title: string;
  context?: ReactNode;
  description?: ReactNode;
  details?: readonly string[];
  confirmLabel: string;
  cancelLabel?: string;
  pending: boolean;
  confirmDisabled?: boolean;
  pendingLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * Owned modal confirmation dialog. Popconfirm is intentionally out of PR D.
 * Feature owns open/pending/commands; this adapter owns focus trap and restoration.
 */
export function ConfirmationAction({
  open,
  title,
  context,
  description,
  details = [],
  confirmLabel,
  cancelLabel = 'Vazgeç',
  pending,
  confirmDisabled = false,
  pendingLabel = 'İşleniyor…',
  destructive = false,
  onConfirm,
  onCancel,
  returnFocusRef,
  fallbackFocusRef,
}: ConfirmationActionProps): ReactNode {
  const titleId = useId();
  const contextId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = returnFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    focusOverlay(dialogRef.current, cancelRef.current);

    function keepFocusInside(event: FocusEvent) {
      if (dialogRef.current?.contains(event.target as Node)) return;
      if (focusMovedToUpperModal(dialogRef.current, event.target)) return;
      focusOverlay(dialogRef.current, cancelRef.current);
    }
    document.addEventListener('focusin', keepFocusInside);
    return () => {
      document.removeEventListener('focusin', keepFocusInside);
      restoreFocus(returnFocusRef, fallbackFocusRef ?? openerRef.current);
    };
  }, [open, returnFocusRef, fallbackFocusRef]);

  useEffect(() => {
    if (!open || !pending) return;
    ensureFocusInsideOverlay(dialogRef.current, cancelRef.current);
  }, [open, pending]);

  if (!open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !pending) {
      event.preventDefault();
      onCancel();
      return;
    }
    trapTabKey(event, dialogRef.current);
  }

  function handleConfirm() {
    if (pending || confirmDisabled) return;
    onConfirm();
  }

  function handleCancel() {
    if (pending) return;
    onCancel();
  }

  const hasDescription = description != null && description !== '';
  const describedBy = [
    context ? contextId : null,
    hasDescription ? descriptionId : null,
  ].filter(Boolean).join(' ') || undefined;

  return (
    <div className="product-dialog-backdrop dialog-backdrop">
      <div
        ref={dialogRef}
        className="product-dialog workflow-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        aria-busy={pending}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId}>{title}</h2>
        {context && <div id={contextId} className="workflow-dialog-context">{context}</div>}
        {hasDescription && (
          typeof description === 'string' || typeof description === 'number'
            ? <p id={descriptionId}>{description}</p>
            : <div id={descriptionId} className="workflow-dialog-description">{description}</div>
        )}
        {details.length > 0 && (
          <ul className="workflow-dialog-details">
            {details.map((entry) => <li key={entry}>{entry}</li>)}
          </ul>
        )}
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {pending ? pendingLabel : ''}
        </p>
        <div className="product-dialog-actions review-buttons review-buttons--dom-order">
          <button
            ref={cancelRef}
            className="secondary-button"
            type="button"
            onClick={handleCancel}
            disabled={pending}
          >
            {cancelLabel}
          </button>
          <button
            className={destructive ? 'destructive-button' : 'primary-button compact-button'}
            type="button"
            onClick={handleConfirm}
            disabled={pending || confirmDisabled}
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
