import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import type { WebPushController, WebPushSnapshot } from './WebPushController';

type DeviceNotificationsState = WebPushSnapshot
  & Pick<WebPushController, 'enable' | 'disable' | 'recover'>;

const guidanceCopy = {
  disabled: {
    className: 'notification-device-push-disabled',
    text: 'Cihaz bildirimleri şu anda kullanıma kapalıdır.',
  },
  'install-required': {
    className: 'notification-device-push-unsupported',
    text: 'Bu cihazda bildirimler için uygulamayı Ana Ekrana ekleyip yüklü uygulama olarak açın.',
  },
  unsupported: {
    className: 'notification-device-push-unsupported',
    text: 'Bu tarayıcı cihaz bildirimlerini desteklemiyor.',
  },
  denied: {
    className: 'notification-device-push-denied',
    text: 'Bildirim izni kapalı. Tarayıcı veya işletim sistemi ayarlarından izin verebilirsiniz.',
  },
  'renewal-required': {
    className: 'notification-device-push-renewal',
    text: 'Cihaz bildirimi aboneliği yenilenmeli. Yenilemek için bu cihazda tekrar izin vermeniz gerekebilir.',
  },
} as const;

export function DeviceNotifications({ webPush }: { webPush: DeviceNotificationsState }) {
  const group = useRef<HTMLDivElement>(null);
  const { enabled, status, permission, guidance, pending, error, checking, enable, disable, recover } = webPush;
  const loading = checking || (enabled === null && !error);
  const focusAction = useRef<string | undefined>(undefined);

  // A background check can remove the focused button without a click.
  // React detaches its ref before removing the node.
  const trackAction = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    // Strict Mode can reattach a newly focused button after the layout effect.
    if (document.activeElement === group.current && focusAction.current === node.dataset.action) {
      node.focus({ preventScroll: true });
    }
    return () => {
      if (document.activeElement === node) {
        focusAction.current = node.dataset.action;
        group.current?.focus({ preventScroll: true });
      }
    };
  }, []);

  function retainFocus(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLButtonElement && document.activeElement === event.target) {
      focusAction.current = event.target.dataset.action;
      event.currentTarget.focus({ preventScroll: true });
    }
  }
  useLayoutEffect(() => {
    const current = group.current;
    if (loading || pending || !current) return;
    if (document.activeElement === current) {
      const buttons = Array.from(current.querySelectorAll('button'));
      (buttons.find(button => button.dataset.action === focusAction.current) ?? buttons[0])?.focus();
    }
    focusAction.current = undefined;
  }, [loading, pending, status, error]);

  const renewing = guidance === 'renewal-required';
  const reason = guidance === 'none' ? null : guidanceCopy[guidance];
  const active = !error && !reason && permission === 'granted' && Boolean(status?.subscription);
  const canRevoke = enabled && status?.subscription && (!error || webPush.verifiedForRevocation);
  const setup = webPush.canRetrySetup && permission === 'granted';
  const retry = error && !setup;
  const label = retry ? 'Tekrar dene' : renewing ? 'Cihaz bildirimlerini yenile' : 'Cihaz bildirimlerini aç';
  const busyLabel = renewing ? 'Yenileniyor…' : 'Açılıyor…';

  return (
    <div ref={group} tabIndex={-1} onClickCapture={retainFocus}>
      {loading ? (
        <p role="status" className="notification-device-push-loading">Cihaz bildirimi durumu yükleniyor…</p>
      ) : (
        <>
          {error ? (
            <p className="form-error notification-device-push-error" role="alert">{error}</p>
          ) : reason ? <p className={reason.className}>{reason.text}</p> : (
            <dl className="profile-details notification-device-push-status">
              <div><dt>Bildirim durumu</dt><dd>{active ? 'Açık' : 'Kapalı'}</dd></div>
            </dl>
          )}
          {!error && permission === 'default' && (!reason || renewing) && (
            <p className="field-hint">Bu cihazda bildirim almak için tarayıcı izni gerekiyor.</p>
          )}
          {!active && (error || !reason || renewing) && (
            <button
              ref={trackAction}
              data-action={retry ? 'retry' : 'enable'}
              type="button"
              className={`${retry ? 'secondary' : 'primary'}-button notification-device-push-action`}
              disabled={pending !== null}
              aria-busy={pending === 'enable'}
              onClick={() => void (retry ? recover() : enable())}
            >
              {pending === 'enable' ? busyLabel : label}
            </button>
          )}
          {canRevoke && (
            <button
              ref={trackAction}
              data-action="disable"
              type="button"
              className="secondary-button notification-device-push-action"
              disabled={pending !== null}
              aria-busy={pending === 'disable'}
              onClick={() => void disable()}
            >
              {pending === 'disable' ? 'Kapatılıyor…' : active ? 'Cihaz bildirimlerini kapat' : 'Bu oturumdaki aboneliği kapat'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
