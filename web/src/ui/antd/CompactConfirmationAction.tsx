import { Popconfirm } from 'antd';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';

export type CompactConfirmationActionProps = Readonly<{
  title: ReactNode;
  description?: ReactNode;
  triggerLabel: string;
  popupParent?: RefObject<HTMLElement | null>;
  placement?: ComponentProps<typeof Popconfirm>['placement'];
  confirmLabel?: string;
  cancelLabel?: string;
  pending: boolean;
  disabled?: boolean;
  destructive?: boolean;
  onConfirm: (trigger: HTMLButtonElement) => void;
}>;

/** Owned compact confirmation for short, reversible commands. */
export function CompactConfirmationAction({
  title,
  description,
  triggerLabel,
  popupParent,
  placement,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  pending,
  disabled = false,
  destructive = false,
  onConfirm,
}: CompactConfirmationActionProps): ReactNode {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRequestedRef = useRef(false);
  const cancelId = useId();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!pending) confirmRequestedRef.current = false;
  }, [pending]);

  useEffect(() => {
    if (disabled && !pending && open) setOpen(false);
  }, [disabled, pending, open]);

  useEffect(() => {
    if (!open) return;
    const focusCancel = () => {
      const cancel = document.getElementById(cancelId);
      if (!(cancel instanceof HTMLElement)) return;
      const popup = cancel.closest('.servora-ant-popconfirm, .ant-popconfirm');
      if (popup?.contains(document.activeElement)) return;
      cancel.focus();
    };
    focusCancel();
    const frame = window.requestAnimationFrame(focusCancel);
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || pending) return;
      event.preventDefault();
      event.stopPropagation();
      confirmRequestedRef.current = false;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, pending, cancelId]);

  function handleConfirm() {
    const trigger = triggerRef.current;
    if (!trigger || pending || confirmRequestedRef.current) return;
    confirmRequestedRef.current = true;
    setOpen(false);
    onConfirm(trigger);
  }

  return (
    <Popconfirm
      open={open}
      placement={placement}
      getPopupContainer={popupParent ? trigger => popupParent.current ?? trigger.parentElement! : undefined}
      title={title}
      description={description}
      okText={confirmLabel}
      cancelText={cancelLabel}
      disabled={disabled || pending}
      okButtonProps={{ disabled: pending, loading: pending, danger: destructive }}
      cancelButtonProps={{ id: cancelId, disabled: pending }}
      onConfirm={handleConfirm}
      onCancel={() => {
        confirmRequestedRef.current = false;
        setOpen(false);
        triggerRef.current?.focus();
      }}
      onOpenChange={(nextOpen) => {
        if (nextOpen && (disabled || pending)) return;
        if (nextOpen && !pending) confirmRequestedRef.current = false;
        setOpen(nextOpen);
      }}
    >
      <button
        ref={triggerRef}
        className={destructive ? 'destructive-button' : 'secondary-button'}
        type="button"
        disabled={disabled || pending}
      >
        {triggerLabel}
      </button>
    </Popconfirm>
  );
}
