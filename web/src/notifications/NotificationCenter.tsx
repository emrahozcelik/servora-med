import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';

import { useInstallOpportunity } from '../install/InstallOpportunity';
import { ApiError } from '../services/api';
import {
  clearAllNotifications,
  clearReadNotifications,
  dismissNotification,
  getUnreadNotificationCount,
  listNotifications,
  markNotificationRead,
  type InAppNotification,
} from '../services/notifications-api';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { DrawerCloseButton } from '../ui/DrawerCloseButton';
import { SessionReadError } from '../ui/SessionReadError';
import { CompactConfirmationAction, ResultState } from '../ui/antd';
import { restoreFocus, trapTabKey } from '../ui/antd/overlay-focus';
import { useWebPush } from '../web-push/WebPushProvider';

type NotificationCenterProps = Readonly<{
  identityKey: string;
  visibilityKey?: string;
  mobile: boolean;
  onRevalidate?: () => void;
}>;

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function mergeById(current: readonly InAppNotification[], later: readonly InAppNotification[]) {
  const ids = new Set(current.map((notification) => notification.id));
  return [...current, ...later.filter((notification) => !ids.has(notification.id))];
}

export function NotificationCenter(props: NotificationCenterProps) {
  return <NotificationSession key={props.identityKey} {...props} />;
}

function NotificationSession({ visibilityKey, mobile, onRevalidate }: NotificationCenterProps) {
  const navigate = useNavigate();
  const titleId = useId();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsBackRef = useRef<HTMLButtonElement>(null);
  const restoreSettingsFocus = useRef(false);
  const unreadRequest = useRef(0);
  const listRequest = useRef(0);
  const openRef = useRef(false);
  const activationRef = useRef(0);
  const pendingIdRef = useRef<string | null>(null);
  const dismissPendingIdRef = useRef<string | null>(null);
  const clearReadPendingRef = useRef(false);
  const clearAllPendingRef = useRef(false);
  const focusNotificationIdRef = useRef<string | null>(null);
  const restoreNotificationFocusRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [items, setItems] = useState<readonly InAppNotification[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [dismissPendingId, setDismissPendingId] = useState<string | null>(null);
  const [clearReadPending, setClearReadPending] = useState(false);
  const [clearAllPending, setClearAllPending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [view, setView] = useState<'notifications' | 'settings'>('notifications');
  const viewRef = useRef<'notifications' | 'settings'>('notifications');
  viewRef.current = view;
  const [installPending, setInstallPending] = useState(false);
  const [installError, setInstallError] = useState('');
  const install = useInstallOpportunity();
  const webPush = useWebPush();
  // A clear receipt survives a failed read. Only a current response for
  // that source can retire its part of the receipt, including realtime reads.
  const [cleared, setCleared] = useState<{ scope: 'read' | 'all'; list: boolean; count: boolean } | null>(null);
  const clearedRef = useRef<{ scope: 'read' | 'all'; list: boolean; count: boolean } | null>(null);
  clearedRef.current = cleared;
  const [countLoading, setCountLoading] = useState(false);
  const [accessState, setAccessState] = useState<'expired' | 'forbidden' | null>(null);
  const accessStateRef = useRef<'expired' | 'forbidden' | null>(null);
  accessStateRef.current = accessState;
  const live = useRef(true);
  const canClearRead = !accessState && !cleared && (items.some(notification => notification.readAt !== null) || nextCursor !== null);
  const canClearAll = !accessState && !cleared && (items.length > 0 || nextCursor !== null);

  function handleAccessFailure(caught: unknown): boolean {
    if (!(caught instanceof ApiError) || (caught.status !== 401 && caught.status !== 403)) return false;
    unreadRequest.current += 1;
    listRequest.current += 1;
    setItems([]);
    setNextCursor(null);
    setUnreadCount(null);
    setCleared(null);
    setLoadError('');
    setActionError('');
    const next = caught.status === 401 ? 'expired' : 'forbidden';
    accessStateRef.current = next;
    setAccessState(next);
    if (next === 'expired' && (!openRef.current || viewRef.current !== 'notifications')) onRevalidate?.();
    return true;
  }

  function reconciled(source: 'count' | 'list') {
    setCleared(current => {
      if (!current?.[source]) return current;
      const next = { ...current, [source]: false };
      return next.list || next.count ? next : null;
    });
  }

  async function loadUnread() {
    const request = ++unreadRequest.current;
    setCountLoading(true);
    try {
      const count = await getUnreadNotificationCount();
      if (request !== unreadRequest.current) return;
      if (accessStateRef.current !== null) {
        accessStateRef.current = null;
        setAccessState(null);
      }
      setUnreadCount(count);
      reconciled('count');
    } catch (caught) {
      if (request === unreadRequest.current) {
        handleAccessFailure(caught);
      }
      // An unavailable count is not zero.
    } finally {
      if (request === unreadRequest.current) setCountLoading(false);
    }
  }

  async function loadPage(cursor: string | null, append: boolean) {
    const request = ++listRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const page = await listNotifications({ limit: 20, cursor });
      if (request !== listRequest.current) return;
      if (accessStateRef.current !== null) {
        accessStateRef.current = null;
        setAccessState(null);
      }
      setItems((current) => append ? mergeById(current, page.items) : page.items);
      setNextCursor(page.nextCursor);
      if (!append) reconciled('list');
    } catch (caught) {
      if (request === listRequest.current && !handleAccessFailure(caught)) {
        setLoadError(message(caught, 'Bildirimler yüklenemedi.'));
      }
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    live.current = true;
    void loadUnread();
    return () => {
      live.current = false;
      unreadRequest.current += 1;
      listRequest.current += 1;
      activationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!open || accessStateRef.current !== null) return;
    void loadPage(null, false);
    if (clearedRef.current?.count) void loadUnread();
  }, [open]);

  useEffect(() => { openRef.current = open; }, [open]);

  useEffect(() => {
    if (!open) return;
    if (view === 'settings') {
      settingsBackRef.current?.focus();
      return;
    }
    if (restoreSettingsFocus.current) {
      restoreSettingsFocus.current = false;
      settingsTriggerRef.current?.focus();
    }
  }, [open, view]);

  useRealtimeInvalidation(['notifications'], () => {
    if (accessStateRef.current !== null) return;
    void loadUnread();
    if (openRef.current) void loadPage(null, false);
  });

  const previousVisibility = useRef(visibilityKey);
  useEffect(() => {
    if (previousVisibility.current === visibilityKey) return;
    previousVisibility.current = visibilityKey;
    listRequest.current += 1;
    accessStateRef.current = null;
    setAccessState(null);
    setItems([]);
    setNextCursor(null);
    setUnreadCount(null);
    setCleared(null);
    setLoadError('');
    setActionError('');
    void loadUnread();
    if (openRef.current) void loadPage(null, false);
  }, [visibilityKey]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const panel = panelRef.current;
    const containFocus = (event: FocusEvent) => {
      if (panel && event.target instanceof Node && !panel.contains(event.target)) {
        closeRef.current?.focus();
      }
    };
    document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('focusin', containFocus);
      document.body.style.overflow = previousOverflow;
      restoreFocus(triggerRef);
    };
  }, [open]);

  useEffect(() => {
    if (!restoreNotificationFocusRef.current || dismissPendingId !== null || clearReadPending || clearAllPending) return;
    const targetId = focusNotificationIdRef.current;
    const target = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>('[data-notification-id]') ?? [],
    ).find((button) => button.dataset.notificationId === targetId);
    if (target?.disabled) return;
    focusNotificationIdRef.current = null;
    restoreNotificationFocusRef.current = false;
    (target ?? closeRef.current)?.focus();
  }, [items, dismissPendingId, clearReadPending, clearAllPending]);

  function close() {
    activationRef.current += 1;
    setView('notifications');
    setOpen(false);
  }

  async function requestInstall() {
    if (installPending) return;
    setInstallPending(true);
    setInstallError('');
    try {
      await install.prompt();
    } catch (caught) {
      setInstallError(message(caught, 'Yükleme isteği tamamlanamadı.'));
    } finally {
      setInstallPending(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    trapTabKey(event, panelRef.current);
  }

  async function activate(notification: InAppNotification) {
    if (pendingIdRef.current || dismissPendingIdRef.current || clearReadPendingRef.current || clearAllPendingRef.current) return;
    const activation = activationRef.current;
    pendingIdRef.current = notification.id;
    setPendingId(notification.id);
    setActionError('');
    try {
      await markNotificationRead(notification.id);
      if (!live.current) return;
      await Promise.all([loadUnread(), loadPage(null, false)]);
      if (activation !== activationRef.current || accessStateRef.current !== null) return;
      close();
      navigate(notification.entity.type === 'job-card'
        ? `/jobs/${notification.entity.id}`
        : notification.entity.type === 'conversation'
          ? `/messages?conversation=${notification.entity.id}`
          : `/calendar?event=${notification.entity.id}`);
    } catch (caught) {
      if (live.current && !handleAccessFailure(caught)) {
        setActionError(message(caught, 'Bildirim açılamadı. Lütfen tekrar deneyin.'));
      }
    } finally {
      pendingIdRef.current = null;
      setPendingId(null);
    }
  }

  async function dismiss(notification: InAppNotification) {
    if (
      pendingIdRef.current
      || dismissPendingIdRef.current
      || clearReadPendingRef.current
      || clearAllPendingRef.current
    ) return;
    const index = items.findIndex((item) => item.id === notification.id);
    focusNotificationIdRef.current = items[index + 1]?.id ?? items[index - 1]?.id ?? null;
    restoreNotificationFocusRef.current = true;
    dismissPendingIdRef.current = notification.id;
    setDismissPendingId(notification.id);
    setActionError('');
    try {
      await dismissNotification(notification.id);
      if (!live.current) return;
      await Promise.all([loadUnread(), loadPage(null, false)]);
    } catch (caught) {
      focusNotificationIdRef.current = null;
      restoreNotificationFocusRef.current = false;
      if (live.current && !handleAccessFailure(caught)) {
        setActionError(message(caught, 'Bildirim temizlenemedi. Lütfen tekrar deneyin.'));
      }
    } finally {
      dismissPendingIdRef.current = null;
      setDismissPendingId(null);
    }
  }

  async function reconcileClear(scope: 'read' | 'all') {
    if (!live.current) return;
    setItems([]);
    setNextCursor(null);
    setUnreadCount(null);
    setCleared({ scope, list: true, count: true });
    await Promise.all([loadUnread(), loadPage(null, false)]);
  }

  async function clearRead() {
    if (
      clearReadPendingRef.current
      || clearAllPendingRef.current
      || pendingIdRef.current
      || dismissPendingIdRef.current
      || !canClearRead
    ) return;
    clearReadPendingRef.current = true;
    setClearReadPending(true);
    setActionError('');
    try {
      await clearReadNotifications();
      await reconcileClear('read');
      if (openRef.current) closeRef.current?.focus();
    } catch (caught) {
      if (live.current && !handleAccessFailure(caught)) {
        setActionError(message(caught, 'Okunan bildirimler temizlenemedi. Lütfen tekrar deneyin.'));
      }
    } finally {
      clearReadPendingRef.current = false;
      setClearReadPending(false);
      if (openRef.current && !panelRef.current?.contains(document.activeElement)) {
        closeRef.current?.focus();
      }
    }
  }

  async function clearAll() {
    if (
      clearAllPendingRef.current
      || clearReadPendingRef.current
      || pendingIdRef.current
      || dismissPendingIdRef.current
      || !canClearAll
    ) return;
    clearAllPendingRef.current = true;
    setClearAllPending(true);
    setActionError('');
    try {
      await clearAllNotifications();
      await reconcileClear('all');
      if (openRef.current) closeRef.current?.focus();
    } catch (caught) {
      if (live.current && !handleAccessFailure(caught)) {
        setActionError(message(caught, 'Bildirimler temizlenemedi. Lütfen tekrar deneyin.'));
      }
    } finally {
      clearAllPendingRef.current = false;
      setClearAllPending(false);
      if (openRef.current && !panelRef.current?.contains(document.activeElement)) {
        closeRef.current?.focus();
      }
    }
  }

  const panel = open ? (
    <div
      className={mobile ? 'notification-center-backdrop' : 'notification-center-desktop-layer'}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {mobile && <button type="button" className="notification-center-backdrop-button" aria-label="Bildirimleri kapat" onClick={close} />}
      <div
        ref={panelRef}
        id={panelId}
        className={`notification-center-panel${mobile ? ' notification-center-panel--mobile' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
      >
        <div className="notification-center-heading">
          <div className={`notification-center-heading-main${view === 'notifications' ? ' notification-center-heading-main--notifications' : ''}`}>
            <h2 id={titleId}>{view === 'settings' ? 'Kurulum ve cihaz bildirimleri' : 'Bildirimler'}</h2>
            <DrawerCloseButton ref={closeRef} label="Bildirimleri kapat" onClick={close} />
          </div>
          {view === 'notifications' && (
            <div className="notification-center-bulk-actions">
              <button
                type="button"
                data-clear-read
                className="secondary-button notification-center-clear-read"
                disabled={
                  clearReadPending
                  || clearAllPending
                  || pendingId !== null
                  || dismissPendingId !== null
                  || !canClearRead
                }
                aria-busy={clearReadPending}
                onClick={() => void clearRead()}
              >
                {clearReadPending ? 'Temizleniyor…' : 'Okunanları temizle'}
              </button>
              <CompactConfirmationAction
                title="Tüm bildirimler temizlensin mi?"
                description="Okunmamış bildirimler de listenizden kaldırılır. İlgili iş, müşteri ve diğer operasyon kayıtları korunur."
                triggerLabel="Tümünü temizle"
                confirmLabel="Tümünü temizle"
                popupParent={panelRef}
                placement="bottomRight"
                pending={clearAllPending}
                disabled={
                  pendingId !== null
                  || dismissPendingId !== null
                  || clearReadPending
                  || !canClearAll
                }
                onConfirm={() => void clearAll()}
              />
            </div>
          )}
        </div>
        {view === 'settings' ? (
          <div className="notification-settings notification-center-body">
            <button
              ref={settingsBackRef}
              type="button"
              className="ghost-button notification-settings-back"
              onClick={() => {
                restoreSettingsFocus.current = true;
                setView('notifications');
              }}
            >
              Bildirimlere dön
            </button>
            <section aria-labelledby={`${titleId}-install`}>
              <h3 id={`${titleId}-install`}>Uygulama kurulumu</h3>
              {install.installed ? (
                <p>Uygulama bu cihaza yüklendi.</p>
              ) : install.canPrompt ? (
                <>
                  <p>Dünya Dental’i bu cihazda ayrı bir uygulama penceresinde kullanabilirsiniz.</p>
                  <button type="button" className="primary-button" disabled={installPending} onClick={() => void requestInstall()}>
                    {installPending ? 'Yükleniyor…' : 'Uygulamayı yükle'}
                  </button>
                </>
              ) : (
                <p>
                  Tarayıcı menüsünden “Siteyi yükle”, “Dock’a Ekle” veya “Ana Ekrana Ekle” seçeneğini
                  kullanabilirsiniz. iPhone veya iPad’de Safari paylaş menüsünden “Ana Ekrana Ekle”yi
                  seçin.
                </p>
              )}
              {installError && <p className="form-error" role="alert">{installError}</p>}
            </section>
            <section
              aria-labelledby={`${titleId}-push`}
              className="notification-device-push"
              aria-busy={webPush.pending !== null || webPush.enabled === null}
            >
              <h3 id={`${titleId}-push`}>Cihaz bildirimleri</h3>
              <p className="notification-device-push-copy">
                Cihaz bildirimlerini açarsanız size atanan veya onayınızı bekleyen işler için uygulama
                kapalıyken de genel bir bildirim gösterilebilir. Bildirimlerde müşteri, not, teslimat veya
                konum bilgisi yer almaz.
              </p>
              {webPush.enabled === null && !webPush.error ? (
                <p role="status" aria-live="polite" className="notification-device-push-loading">
                  Cihaz bildirimi durumu yükleniyor…
                </p>
              ) : null}
              {webPush.guidance === 'disabled' ? (
                <p className="notification-device-push-disabled">Cihaz bildirimleri şu anda kullanıma kapalıdır.</p>
              ) : null}
              {webPush.guidance === 'unsupported' ? (
                <p className="notification-device-push-unsupported">Bu tarayıcı cihaz bildirimlerini desteklemiyor.</p>
              ) : null}
              {webPush.guidance === 'install-required' ? (
                <p className="notification-device-push-unsupported">
                  Bu cihazda bildirimler için uygulamayı Ana Ekrana ekleyip yüklü uygulama olarak açın.
                </p>
              ) : null}
              {webPush.guidance === 'denied' ? (
                <p className="notification-device-push-denied">
                  Bildirim izni kapalı. Tarayıcı veya işletim sistemi ayarlarından izin verebilirsiniz.
                </p>
              ) : null}
              {webPush.guidance === 'renewal-required' ? (
                <p className="notification-device-push-renewal">
                  Cihaz bildirimi aboneliği yenilenmeli. Yenileme yalnız aşağıdaki açık komutla yapılır.
                </p>
              ) : null}
              {webPush.error ? (
                <p className="form-error notification-device-push-error" role="alert">{webPush.error}</p>
              ) : null}
              {webPush.enabled === true && webPush.guidance === 'none' ? (
                webPush.status?.subscription ? (
                  <button
                    type="button"
                    className="secondary-button notification-device-push-action"
                    disabled={webPush.pending !== null}
                    aria-busy={webPush.pending === 'disable'}
                    onClick={() => void webPush.disable()}
                  >
                    {webPush.pending === 'disable' ? 'Kapatılıyor…' : 'Cihaz bildirimlerini kapat'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary-button notification-device-push-action"
                    disabled={webPush.pending !== null}
                    aria-busy={webPush.pending === 'enable'}
                    onClick={() => void webPush.enable()}
                  >
                    {webPush.pending === 'enable' ? 'Açılıyor…' : 'Cihaz bildirimlerini aç'}
                  </button>
                )
              ) : webPush.enabled === true && webPush.guidance === 'renewal-required' ? (
                <button
                  type="button"
                  className="primary-button notification-device-push-action"
                  disabled={webPush.pending !== null}
                  aria-busy={webPush.pending === 'enable'}
                  onClick={() => void webPush.enable()}
                >
                  {webPush.pending === 'enable' ? 'Yenileniyor…' : 'Cihaz bildirimlerini yenile'}
                </button>
              ) : null}
            </section>
          </div>
        ) : (
          <div className="notification-center-body">
            <button
              ref={settingsTriggerRef}
              type="button"
              className="secondary-button notification-settings-trigger notification-center-primary-action"
              onClick={() => setView('settings')}
            >
              Kurulum ve cihaz bildirimleri
            </button>
            {accessState === 'expired' ? (
              <SessionReadError
                headingLevel={3}
                onRevalidate={onRevalidate}
                onRetry={() => {
                  accessStateRef.current = null;
                  setAccessState(null);
                  void loadUnread();
                  void loadPage(null, false);
                }}
              />
            ) : accessState === 'forbidden' ? (
              <ResultState
                status="403"
                headingLevel={3}
                title="Bildirimlere erişim yetkiniz yok"
                description="Bu bildirim listesini görüntüleme yetkiniz bulunmuyor."
              />
            ) : (
              <>
                {actionError && (
                  <p className="form-error notification-center-state notification-center-state--error" role="alert">
                    {actionError}
                  </p>
                )}
                {cleared && (
                  <div className="notification-center-message notification-center-message--receipt notification-center-state">
                    <div role="status">
                      <strong>{cleared.scope === 'all' ? 'Bildirimler temizlendi.' : 'Okunan bildirimler temizlendi.'}</strong>{' '}
                      {cleared.list && loading || cleared.count && countLoading
                        ? 'Bildirim bilgileri yenileniyor…'
                        : 'Bildirim bilgileri yenilenemedi. Tekrar temizlemeniz gerekmiyor.'}
                    </div>
                    <button type="button" className="secondary-button"
                      disabled={cleared.list && loading || cleared.count && countLoading}
                      onClick={() => {
                        if (cleared.list) void loadPage(null, false);
                        if (cleared.count) void loadUnread();
                      }}>Bildirim bilgilerini yenile</button>
                  </div>
                )}
                {loadError && !cleared?.list && (
                  <div className="notification-center-message notification-center-message--error notification-center-state" role="alert">
                    <p>{loadError}</p>
                    <button type="button" className="secondary-button" onClick={() => void loadPage(null, false)} disabled={loading}>Tekrar dene</button>
                  </div>
                )}
                {loading && !cleared && items.length === 0 && (
                  <p className="notification-center-message notification-center-message--loading notification-center-state" role="status">
                    Bildirimler yükleniyor…
                  </p>
                )}
                {!loading && !loadError && !cleared && items.length === 0 && (
                  <p className="notification-center-message notification-center-message--empty notification-center-state">
                    Henüz bildiriminiz yok.
                  </p>
                )}
                {items.length > 0 && (
                  <ol className="notification-center-list">
                    {items.map((notification) => {
                      const pending = pendingId === notification.id
                        || dismissPendingId !== null
                        || clearReadPending
                        || clearAllPending;
                      const readState = notification.readAt
                        ? 'notification-center-item--read'
                        : 'notification-center-item--unread';
                      return (
                        <li key={notification.id} className="notification-center-item-shell">
                          <button
                            type="button"
                            data-notification-id={notification.id}
                            data-read-state={notification.readAt ? 'read' : 'unread'}
                            className={`notification-center-item ${readState}`}
                            disabled={pending}
                            aria-label={`${notification.title} bildirimini aç${notification.readAt ? '' : ' ve okundu olarak işaretle'}`}
                            onClick={() => void activate(notification)}
                          >
                            <span className="notification-center-item-title">{notification.title}</span>
                            <span className="notification-center-item-body">{notification.body}</span>
                            <span className="notification-center-item-meta">
                              <time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString('tr-TR')}</time>
                              <span>{notification.readAt ? 'Okundu' : 'Okunmadı'}</span>
                            </span>
                          </button>
                          <button
                            type="button"
                            data-dismiss-notification-id={notification.id}
                            className="notification-center-dismiss"
                            aria-label="Bildirimi temizle"
                            aria-busy={dismissPendingId === notification.id}
                            disabled={
                              dismissPendingId !== null
                              || pendingId !== null
                              || clearReadPending
                              || clearAllPending
                            }
                            onClick={(event) => {
                              event.stopPropagation();
                              void dismiss(notification);
                            }}
                          >
                            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                              <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {nextCursor && (
                  <button
                    type="button"
                    className="secondary-button notification-center-more notification-center-footer"
                    disabled={loading}
                    onClick={() => void loadPage(nextCursor, true)}
                  >
                    {loading ? 'Yükleniyor…' : 'Daha fazla yükle'}
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div className="notification-center">
      <button
        ref={triggerRef}
        type="button"
        className="shell-notification-trigger"
        aria-label="Bildirimler"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(true)}
      >
        <svg className="shell-notification-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></svg>
        {unreadCount && unreadCount > 0 ? <span className="notification-center-badge">{unreadCount}</span> : null}
      </button>
      {panel}
    </div>
  );
}
