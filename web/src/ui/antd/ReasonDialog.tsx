import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import {
  ensureFocusInsideOverlay,
  focusMovedToUpperModal,
  focusOverlay,
  restoreFocus,
  trapTabKey,
} from './overlay-focus';
import { counterState } from '../counter-policy';
import { ProgressiveCounter } from '../ProgressiveCounter';

export type ReasonDialogProps = {
  open: boolean;
  title: string;
  context?: ReactNode;
  description: ReactNode;
  /** Consequence list rendered under the description, like ConfirmationAction. */
  details?: readonly string[];
  reasonLabel: string;
  helperText?: ReactNode;
  requiredMessage?: string;
  confirmLabel: string;
  cancelLabel?: string;
  maxLength: number;
  required: boolean;
  pending: boolean;
  pendingLabel?: string;
  inputsDisabled?: boolean;
  lockedReason?: string;
  destructive?: boolean;
  prelude?: ReactNode;
  validatePrelude?: () => string | null;
  compactDecision?: boolean;
  hideConfirm?: boolean;
  beforeActions?: ReactNode;
  nextAction?: { id: string; label: string; onNavigate: () => void };
  confirmDisabled?: boolean;
  /** A background check blocks submission without dropping keyboard focus. */
  confirmSuspended?: boolean;
  /** Optional focus target for content that is loaded after the dialog opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  initialFocusReady?: boolean;
  /**
   * Server/feature-owned error for the reason textarea. Rendered with the
   * textarea's own error slot and focused when it appears.
   */
  externalError?: string | null;
  onReasonChange?: (reason: string) => void;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  restoreFocusEnabledRef?: RefObject<boolean>;
};

/**
 * Owned modal for required (or optional) free-text reason capture.
 * Never uses Popconfirm. Feature owns open/pending/commands; adapter owns draft/error/focus.
 */
export function ReasonDialog({
  open,
  title,
  context,
  description,
  details = [],
  reasonLabel,
  helperText,
  requiredMessage = 'Neden alanı zorunludur.',
  confirmLabel,
  cancelLabel = 'Vazgeç',
  maxLength,
  required,
  pending,
  pendingLabel = 'İşleniyor…',
  inputsDisabled = false,
  lockedReason,
  destructive = false,
  prelude,
  validatePrelude,
  compactDecision = false,
  hideConfirm = false,
  beforeActions,
  nextAction,
  confirmDisabled = false,
  confirmSuspended = false,
  initialFocusRef,
  initialFocusReady = false,
  externalError = null,
  onReasonChange,
  onConfirm,
  onCancel,
  returnFocusRef,
  restoreFocusEnabledRef,
}: ReasonDialogProps): ReactNode {
  const titleId = useId();
  const contextId = useId();
  const descriptionId = useId();
  const detailsId = useId();
  const errorId = useId();
  const helpId = useId();
  const counterId = useId();
  const reasonId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [draftReason, setReason] = useState('');
  const reason = lockedReason ?? draftReason;
  const [showNote, setShowNote] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setReason('');
      setError('');
      return;
    }
    setReason('');
    setShowNote(false);
    setError('');
    openerRef.current = returnFocusRef?.current
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    focusOverlay(dialogRef.current, dialogRef.current?.hasAttribute('data-compact-decision') ? null : cancelRef.current);

    function keepFocusInside(event: FocusEvent) {
      if (dialogRef.current?.contains(event.target as Node)) return;
      if (focusMovedToUpperModal(dialogRef.current, event.target)) return;
      focusOverlay(dialogRef.current, dialogRef.current?.hasAttribute('data-compact-decision') ? null : cancelRef.current);
    }
    document.addEventListener('focusin', keepFocusInside);
    return () => {
      document.removeEventListener('focusin', keepFocusInside);
      if (restoreFocusEnabledRef?.current !== false) {
        restoreFocus(returnFocusRef, openerRef.current);
      }
    };
  }, [open, restoreFocusEnabledRef, returnFocusRef]);

  useEffect(() => {
    if (!open || !initialFocusReady) return;
    const target = initialFocusRef?.current;
    if (!target || ('disabled' in target && Boolean((target as HTMLButtonElement).disabled))) return;
    const active = document.activeElement;
    if (active !== cancelRef.current && active !== dialogRef.current) return;
    target.focus();
  }, [initialFocusReady, initialFocusRef, open]);

  // RESCUE-002: a server/feature field error appears after the submit. Drive
  // the focus from the settled response (`pending` false) so a repeated
  // identical error still refocuses the textarea once it is enabled again.
  useEffect(() => {
    if (!open || pending || !externalError) return;
    reasonRef.current?.focus();
  }, [open, pending, externalError]);

  useEffect(() => {
    if (!open || !pending) return;
    ensureFocusInsideOverlay(dialogRef.current, cancelRef.current);
  }, [open, pending]);

  if (!open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !pending && !inputsDisabled) {
      event.preventDefault();
      onCancel();
      return;
    }
    trapTabKey(event, dialogRef.current);
  }

  function handleCancel() {
    if (pending || inputsDisabled) return;
    onCancel();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || confirmDisabled || confirmSuspended) return;
    const preludeError = validatePrelude?.();
    if (preludeError) {
      setError('');
      return;
    }
    if (required) {
      const normalized = reason.trim();
      if (!normalized) {
        setError(requiredMessage);
        requestAnimationFrame(() => reasonRef.current?.focus());
        return;
      }
      if (Array.from(normalized).length > maxLength) {
        setError(`${reasonLabel} en fazla ${maxLength.toLocaleString('tr-TR')} karakter olmalıdır.`);
        requestAnimationFrame(() => reasonRef.current?.focus());
        return;
      }
      onConfirm(normalized);
      return;
    }
    const normalized = reason.trim();
    if (Array.from(normalized).length > maxLength) {
      setError(`${reasonLabel} en fazla ${maxLength.toLocaleString('tr-TR')} karakter olmalıdır.`);
      requestAnimationFrame(() => reasonRef.current?.focus());
      return;
    }
    onConfirm(normalized);
  }

  const descriptionParagraphs = typeof description === 'string' && description.includes('\n')
    ? description.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
    : null;
  const shownError = error || externalError || '';

  const describedBy = [
    context ? contextId : null,
    descriptionId,
    details.length > 0 ? detailsId : null,
  ].filter(Boolean).join(' ');

  return (
    <div className="dialog-backdrop product-dialog-backdrop">
      <div
        ref={dialogRef}
        className="workflow-dialog reason-dialog product-dialog"
        data-compact-decision={compactDecision || undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        {compactDecision ? (
          <div className="approval-heading">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="secondary-button compact-button" disabled={pending || inputsDisabled}
              onClick={handleCancel} aria-label="Onay ekranını kapat">Kapat</button>
          </div>
        ) : <h2 id={titleId}>{title}</h2>}
        {context && <div id={contextId} className="workflow-dialog-context">{context}</div>}
        {descriptionParagraphs ? (
          <div id={descriptionId} className="reason-dialog-description">
            {descriptionParagraphs.map((line, i) => <p key={i}>{line}</p>)}
          </div>
        ) : typeof description === 'string' || typeof description === 'number' ? (
          <p id={descriptionId}>{description}</p>
        ) : (
          <div id={descriptionId} className="reason-dialog-description">{description}</div>
        )}
        {details.length > 0 && (
          <ul id={detailsId} className="workflow-dialog-details">
            {details.map((entry) => <li key={entry}>{entry}</li>)}
          </ul>
        )}
        {prelude}
        <form onSubmit={submit} noValidate>
          {compactDecision && !required && !showNote && (
            <button type="button" className="secondary-button approval-add-note" disabled={pending || inputsDisabled}
              onClick={() => { setShowNote(true); requestAnimationFrame(() => reasonRef.current?.focus()); }}>
              Onay notu ekle
            </button>
          )}
          <div className="field-group" hidden={compactDecision && !required && !showNote}>
            <label htmlFor={reasonId}>
              <span>{reasonLabel}{required && <span className="field-required-tag"> · Zorunlu</span>}</span>
            </label>
            {helperText && <p id={helpId} className="form-help">{helperText}</p>}
            <textarea
              ref={reasonRef}
              id={reasonId}
              rows={4}
              value={reason}
              readOnly={lockedReason !== undefined}
              disabled={pending || inputsDisabled}
              required={required}
              aria-invalid={shownError ? 'true' : undefined}
              aria-describedby={[
                helperText ? helpId : null,
                counterState(maxLength - Array.from(reason.trim()).length) !== 'hidden' ? counterId : null,
                shownError ? errorId : null,
              ].filter(Boolean).join(' ')}
              onChange={(event) => {
                setShowNote(true);
                setReason(event.target.value);
                onReasonChange?.(event.target.value);
                setError(Array.from(event.target.value.trim()).length > maxLength
                  ? `${reasonLabel} en fazla ${maxLength.toLocaleString('tr-TR')} karakter olmalıdır.`
                  : '');
              }}
            />
          </div>
          <ProgressiveCounter
            remaining={maxLength - Array.from(reason.trim()).length}
            dataCounter="reason"
          >{Math.max(0, maxLength - Array.from(reason.trim()).length).toLocaleString('tr-TR')} karakter kaldı
          </ProgressiveCounter>
          {shownError && (
            <p id={errorId} className="field-error" role="alert">{shownError}</p>
          )}
          {beforeActions}
          <div className="review-buttons product-dialog-actions review-buttons--dom-order">
            <button
              ref={cancelRef}
              className="secondary-button"
              type="button"
              disabled={pending || inputsDisabled}
              onClick={handleCancel}
            >
              {cancelLabel}
            </button>
            {nextAction ? (
              <button type="button" className="primary-button compact-button" onClick={() => {
                nextAction.onNavigate();
                const target = dialogRef.current?.querySelector<HTMLElement>('#' + nextAction.id);
                target?.focus();
                target?.scrollIntoView?.({ block: 'center' });
              }}>{nextAction.label}</button>
            ) : !hideConfirm && <button
              className={destructive ? 'destructive-button compact-button' : 'primary-button compact-button'}
              type="submit"
              disabled={pending || Boolean(confirmDisabled)}
              aria-disabled={confirmSuspended || undefined}
            >
              {pending ? pendingLabel : confirmLabel}
            </button>}
          </div>
        </form>
      </div>
    </div>
  );
}
