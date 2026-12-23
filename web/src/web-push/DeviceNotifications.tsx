import { useEffect, useRef, type MouseEvent } from 'react';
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
  const { enabled, error, checking, pending } = webPush;
  const loading = checking || (enabled === null && !error);

  // Keep keyboard focus inside the current surface while its action changes.
  function retainFocus(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLButtonElement && document.activeElement === event.target) {
      event.currentTarget.focus({ preventScroll: true });
    }
  }
  useEffect(() => {
    const current = group.current;
    if (!loading && !pending && current && document.activeElement === current) {
      current.querySelector('button')?.focus();
    }
  }, [loading, pending, webPush.status, error]);

  return (
    <div ref={group} tabIndex={-1} onClickCapture={retainFocus}>
      <DeviceState webPush={webPush} />
    </div>
  );
}

function DeviceState({ webPush }: { webPush: DeviceNotificationsState }) {
  const { enabled, status, permission, guidance, pending, error, checking, enable, disable, recover } = webPush;
  if (checking || (enabled === null && !error)) {
    return (
      <p role="status" className="notification-device-push-loading">
        Cihaz bildirimi durumu yükleniyor…
      </p>
    );
  }
  if (error) {
    const setup = webPush.canRetrySetup && permission === 'granted';
    return (
      <>
        <p className="form-error notification-device-push-error" role="alert">{error}</p>
        <button type="button" className="secondary-button notification-device-push-action"
          onClick={() => void (setup ? enable() : recover())}>
          {setup ? 'Cihaz bildirimlerini aç' : 'Tekrar dene'}
        </button>
      </>
    );
  }
  const renewing = guidance === 'renewal-required';
  const reason = guidance === 'none' ? null : guidanceCopy[guidance];
  // A blocked browser cannot receive pushes, but the user can still revoke
  // the current session's server record without requesting permission.
  const revokeOnly = Boolean(reason && !renewing && enabled && status?.subscription);
  if (reason && !renewing && !revokeOnly) return <p className={reason.className}>{reason.text}</p>;

  const active = !reason && permission === 'granted' && Boolean(status?.subscription);
  const label = revokeOnly ? 'Bu oturumdaki aboneliği kapat' : active ? 'Cihaz bildirimlerini kapat'
    : renewing ? 'Cihaz bildirimlerini yenile' : 'Cihaz bildirimlerini aç';
  const busyLabel = pending === 'disable' ? 'Kapatılıyor…' : renewing ? 'Yenileniyor…' : 'Açılıyor…';
  return (
    <>
      {reason ? <p className={reason.className}>{reason.text}</p> : (
        <dl className="profile-details notification-device-push-status">
          <div><dt>Bildirim durumu</dt><dd>{active ? 'Açık' : 'Kapalı'}</dd></div>
        </dl>
      )}
      {!revokeOnly && permission === 'default' && <p className="field-hint">Bu cihazda bildirim almak için tarayıcı izni gerekiyor.</p>}
      <button
        type="button"
        className={`${active || revokeOnly ? 'secondary' : 'primary'}-button notification-device-push-action`}
        disabled={pending !== null}
        aria-busy={pending !== null}
        onClick={() => void (active || revokeOnly ? disable() : enable())}
      >
        {pending ? busyLabel : label}
      </button>
    </>
  );
}
