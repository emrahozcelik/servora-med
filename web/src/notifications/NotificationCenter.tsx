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
import { CompactConfirmationAction } from '../ui/antd/CompactConfirmationAction';
import { ResultState } from '../ui/antd/ResultState';
import { focusMovedToUpperModal, restoreFocus, trapTabKey } from '../ui/antd/overlay-focus';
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

type ClearReceipt = { scope: 'read' | 'all'; list: boolean; count: boolean };
type AccessState = 'expired' | 'forbidden' | null;

type ScopedNotificationState = {
  scopeGen: number;
  unreadCount: number | null;
  items: readonly InAppNotification[];
  nextCursor: string | null;
  loading: boolean;
  loadError: string;
  pendingId: string | null;
  dismissPendingId: string | null;
  clearReadPending: boolean;
  clearAllPending: boolean;
  actionError: string;
  cleared: ClearReceipt | null;
  countLoading: boolean;
  accessState: AccessState;
};

function emptyScopedState(scopeGen: number, open: boolean): ScopedNotificationState {
  return {
    scopeGen,
    unreadCount: null,
    items: [],
    nextCursor: null,
    loading: open,
    loadError: '',
    pendingId: null,
    dismissPendingId: null,
    clearReadPending: false,
    clearAllPending: false,
    actionError: '',
    cleared: null,
    countLoading: true,
    accessState: null,
  };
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
  const renderedScopeRef = useRef(visibilityKey);
  const scopeGenRef = useRef(0);
  const [open, setOpen] = useState(false);
  openRef.current = open;
  const [view, setView] = useState<'notifications' | 'settings'>('notifications');
  const viewRef = useRef<'notifications' | 'settings'>('notifications');
  viewRef.current = view;
  const [installPending, setInstallPending] = useState(false);
  const [installError, setInstallError] = useState('');
  const install = useInstallOpportunity();
  const webPush = useWebPush();
  // A clear receipt survives a failed read. Only a current response for
  // that source can retire its part of the receipt, including realtime reads.
  const clearedRef = useRef<ClearReceipt | null>(null);
  const accessStateRef = useRef<AccessState>(null);
  const live = useRef(true);
  const [scoped, setScoped] = useState<ScopedNotificationState>(() => emptyScopedState(0, false));

  // Synchronously invalidate in-flight reads, mutations, and rendered scope
  // data whenever visibilityKey changes so the first committed DOM never
  // exposes notifications, counts, receipts, or actions from the old scope.
  if (renderedScopeRef.current !== visibilityKey) {
    renderedScopeRef.current = visibilityKey;
    scopeGenRef.current += 1;
    unreadRequest.current += 1;
    listRequest.current += 1;
    activationRef.current += 1;
    pendingIdRef.current = null;
    dismissPendingIdRef.current = null;
    clearReadPendingRef.current = false;
    clearAllPendingRef.current = false;
    focusNotificationIdRef.current = null;
    restoreNotificationFocusRef.current = false;
    accessStateRef.current = null;
    clearedRef.current = null;
  }

  const currentScopeGen = scopeGenRef.current;
  const currentScope = scoped.scopeGen === currentScopeGen
    ? scoped
    : emptyScopedState(currentScopeGen, open);
  const {
    unreadCount,
    items,
    nextCursor,
    loading,
    loadError,
    pendingId,
    dismissPendingId,
    clearReadPending,
    clearAllPending,
    actionError,
    cleared,
    countLoading,
    accessState,
  } = currentScope;
  clearedRef.current = cleared;
  accessStateRef.current = accessState;

  const canClearRead = !accessState && !cleared && (items.some(notification => notification.readAt !== null) || nextCursor !== null);
  const canClearAll = !accessState && !cleared && (items.length > 0 || nextCursor !== null);

  function isCurrentScope(scopeGen: number): boolean {
    return live.current && scopeGen === scopeGenRef.current;
  }

  function updateScoped(
    scopeGen: number,
    updater: (current: ScopedNotificationState) => ScopedNotificationState,
  ) {
    if (!isCurrentScope(scopeGen)) return;
    setScoped((prev) => {
      const base = prev.scopeGen === scopeGen ? prev : emptyScopedState(scopeGen, openRef.current);
      return updater(base);
    });
  }

  function handleAccessFailure(caught: unknown, scopeGen: number): boolean {
    if (!isCurrentScope(scopeGen)) return false;
    if (!(caught instanceof ApiError) || (caught.status !== 401 && caught.status !== 403)) return false;
    unreadRequest.current += 1;
    listRequest.current += 1;
    activationRef.current += 1;
    const next: AccessState = caught.status === 401 ? 'expired' : 'forbidden';
    accessStateRef.current = next;
    clearedRef.current = null;
    updateScoped(scopeGen, (current) => ({
      ...current,
      items: [],
      nextCursor: null,
      unreadCount: null,
      cleared: null,
      loadError: '',
      actionError: '',
      accessState: next,
    }));
    if (next === 'expired' && (!openRef.current || viewRef.current !== 'notifications')) onRevalidate?.();
    return true;
  }

  function reconcileReceipt(current: ClearReceipt | null, source: 'count' | 'list'): ClearReceipt | null {
    if (!current?.[source]) return current;
    const next = { ...current, [source]: false };
    return next.list || next.count ? next : null;
  }

  async function loadUnread(scopeGen = scopeGenRef.current) {
    if (!isCurrentScope(scopeGen)) return;
    const request = ++unreadRequest.current;
    updateScoped(scopeGen, (current) => ({ ...current, countLoading: true }));
    try {
      const count = await getUnreadNotificationCount();
      if (!isCurrentScope(scopeGen) || request !== unreadRequest.current) return;
      if (accessStateRef.current !== null) accessStateRef.current = null;
      updateScoped(scopeGen, (current) => {
        const nextCleared = reconcileReceipt(current.cleared, 'count');
        clearedRef.current = nextCleared;
        return {
          ...current,
          accessState: null,
          unreadCount: count,
          cleared: nextCleared,
        };
      });
    } catch (caught) {
      if (isCurrentScope(scopeGen) && request === unreadRequest.current) {
        handleAccessFailure(caught, scopeGen);
      }
      // An unavailable count is not zero.
    } finally {
      if (isCurrentScope(scopeGen) && request === unreadRequest.current) {
        updateScoped(scopeGen, (current) => ({ ...current, countLoading: false }));
      }
    }
  }

  async function loadPage(cursor: string | null, append: boolean, scopeGen = scopeGenRef.current) {
    if (!isCurrentScope(scopeGen)) return;
    const request = ++listRequest.current;
    updateScoped(scopeGen, (current) => ({ ...current, loading: true, loadError: '' }));
    try {
      const page = await listNotifications({ limit: 20, cursor });
      if (!isCurrentScope(scopeGen) || request !== listRequest.current) return;
      if (accessStateRef.current !== null) accessStateRef.current = null;
      updateScoped(scopeGen, (current) => {
        const nextCleared = append ? current.cleared : reconcileReceipt(current.cleared, 'list');
        clearedRef.current = nextCleared;
        return {
          ...current,
          accessState: null,
          items: append ? mergeById(current.items, page.items) : page.items,
          nextCursor: page.nextCursor,
          cleared: nextCleared,
        };
      });
    } catch (caught) {
      if (isCurrentScope(scopeGen) && request === listRequest.current && !handleAccessFailure(caught, scopeGen)) {
        updateScoped(scopeGen, (current) => ({ ...current, loadError: message(caught, 'Bildirimler yüklenemedi.') }));
      }
    } finally {
      if (isCurrentScope(scopeGen) && request === listRequest.current) {
        updateScoped(scopeGen, (current) => ({ ...current, loading: false }));
      }
    }
  }

  useEffect(() => {
    live.current = true;
    void loadUnread(scopeGenRef.current);
    return () => {
      live.current = false;
      unreadRequest.current += 1;
      listRequest.current += 1;
      activationRef.current += 1;
    };
  }, []);

  // Scope-bound reload: runs on mount, when the visibility scope generation
  // changes, and when the panel opens for an already-loaded scope. The
  // render-phase invalidation above already guarantees that the first
  // committed DOM for a new scope never shows data from the previous scope.
  const loadedScopeRef = useRef(0);
  useEffect(() => {
    const scopeGen = scopeGenRef.current;
    if (loadedScopeRef.current !== scopeGen) {
      loadedScopeRef.current = scopeGen;
      setScoped(emptyScopedState(scopeGen, openRef.current));
      void loadUnread(scopeGen);
      if (openRef.current) {
        void loadPage(null, false, scopeGen);
        if (!panelRef.current?.contains(document.activeElement)) {
          closeRef.current?.focus();
        }
      }
      return;
    }
    if (!open || accessStateRef.current !== null) return;
    void loadPage(null, false, scopeGen);
    if (clearedRef.current?.count) void loadUnread(scopeGen);
  }, [open, visibilityKey, currentScopeGen]);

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
    const scopeGen = scopeGenRef.current;
    void loadUnread(scopeGen);
    if (openRef.current) void loadPage(null, false, scopeGen);
  });

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const panel = panelRef.current;
    const containFocus = (event: FocusEvent) => {
      if (focusMovedToUpperModal(panel, event.target)) return;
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
    const scopeGen = scopeGenRef.current;
    const activation = activationRef.current;
    pendingIdRef.current = notification.id;
    updateScoped(scopeGen, (current) => ({ ...current, pendingId: notification.id, actionError: '' }));
    try {
      await markNotificationRead(notification.id);
      if (!isCurrentScope(scopeGen)) return;
      await Promise.all([loadUnread(scopeGen), loadPage(null, false, scopeGen)]);
      if (!isCurrentScope(scopeGen) || activation !== activationRef.current || accessStateRef.current !== null) return;
      close();
      navigate(notification.entity.type === 'job-card'
        ? `/jobs/${notification.entity.id}`
        : notification.entity.type === 'conversation'
          ? `/messages?conversation=${notification.entity.id}`
          : `/calendar?event=${notification.entity.id}`);
    } catch (caught) {
      if (isCurrentScope(scopeGen) && !handleAccessFailure(caught, scopeGen)) {
        updateScoped(scopeGen, (current) => ({
          ...current,
          actionError: message(caught, 'Bildirim açılamadı. Lütfen tekrar deneyin.'),
        }));
      }
    } finally {
      if (scopeGen === scopeGenRef.current) {
        pendingIdRef.current = null;
        updateScoped(scopeGen, (current) => ({ ...current, pendingId: null }));
      }
    }
  }

  async function dismiss(notification: InAppNotification) {
    if (
      pendingIdRef.current
      || dismissPendingIdRef.current
      || clearReadPendingRef.current
      || clearAllPendingRef.current
    ) return;
    const scopeGen = scopeGenRef.current;
    const index = items.findIndex((item) => item.id === notification.id);
    focusNotificationIdRef.current = items[index + 1]?.id ?? items[index - 1]?.id ?? null;
    restoreNotificationFocusRef.current = true;
    dismissPendingIdRef.current = notification.id;
    updateScoped(scopeGen, (current) => ({ ...current, dismissPendingId: notification.id, actionError: '' }));
    try {
      await dismissNotification(notification.id);
      if (!isCurrentScope(scopeGen)) return;
      await Promise.all([loadUnread(scopeGen), loadPage(null, false, scopeGen)]);
    } catch (caught) {
      if (!isCurrentScope(scopeGen)) return;
      focusNotificationIdRef.current = null;
      restoreNotificationFocusRef.current = false;
      if (!handleAccessFailure(caught, scopeGen)) {
        updateScoped(scopeGen, (current) => ({
          ...current,
          actionError: message(caught, 'Bildirim temizlenemedi. Lütfen tekrar deneyin.'),
        }));
      }
    } finally {
      if (scopeGen === scopeGenRef.current) {
        dismissPendingIdRef.current = null;
        updateScoped(scopeGen, (current) => ({ ...current, dismissPendingId: null }));
      }
    }
  }

  async function reconcileClear(scope: 'read' | 'all', scopeGen: number) {
    if (!isCurrentScope(scopeGen)) return;
    const receipt: ClearReceipt = { scope, list: true, count: true };
    clearedRef.current = receipt;
    updateScoped(scopeGen, (current) => ({
      ...current,
      items: [],
      nextCursor: null,
      unreadCount: null,
      cleared: receipt,
    }));
    await Promise.all([loadUnread(scopeGen), loadPage(null, false, scopeGen)]);
  }

  async function clearRead() {
    if (
      clearReadPendingRef.current
      || clearAllPendingRef.current
      || pendingIdRef.current
      || dismissPendingIdRef.current
      || !canClearRead
    ) return;
    const scopeGen = scopeGenRef.current;
    clearReadPendingRef.current = true;
    updateScoped(scopeGen, (current) => ({ ...current, clearReadPending: true, actionError: '' }));
    try {
      await clearReadNotifications();
      if (!isCurrentScope(scopeGen)) return;
      await reconcileClear('read', scopeGen);
      if (isCurrentScope(scopeGen) && openRef.current) closeRef.current?.focus();
    } catch (caught) {
      if (isCurrentScope(scopeGen) && !handleAccessFailure(caught, scopeGen)) {
        updateScoped(scopeGen, (current) => ({
          ...current,
          actionError: message(caught, 'Okunan bildirimler temizlenemedi. Lütfen tekrar deneyin.'),
        }));
      }
    } finally {
      if (scopeGen === scopeGenRef.current) {
        clearReadPendingRef.current = false;
        updateScoped(scopeGen, (current) => ({ ...current, clearReadPending: false }));
        if (openRef.current && !panelRef.current?.contains(document.activeElement)) {
          closeRef.current?.focus();
        }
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
    const scopeGen = scopeGenRef.current;
    clearAllPendingRef.current = true;
    updateScoped(scopeGen, (current) => ({ ...current, clearAllPending: true, actionError: '' }));
    try {
      await clearAllNotifications();
      if (!isCurrentScope(scopeGen)) return;
      await reconcileClear('all', scopeGen);
      if (isCurrentScope(scopeGen) && openRef.current) closeRef.current?.focus();
    } catch (caught) {
      if (isCurrentScope(scopeGen) && !handleAccessFailure(caught, scopeGen)) {
        updateScoped(scopeGen, (current) => ({
          ...current,
          actionError: message(caught, 'Bildirimler temizlenemedi. Lütfen tekrar deneyin.'),
        }));
      }
    } finally {
      if (scopeGen === scopeGenRef.current) {
        clearAllPendingRef.current = false;
        updateScoped(scopeGen, (current) => ({ ...current, clearAllPending: false }));
        if (openRef.current && !panelRef.current?.contains(document.activeElement)) {
          closeRef.current?.focus();
        }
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
                key={currentScopeGen}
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
                  const scopeGen = scopeGenRef.current;
                  accessStateRef.current = null;
                  updateScoped(scopeGen, (current) => ({ ...current, accessState: null }));
                  void loadUnread(scopeGen);
                  void loadPage(null, false, scopeGen);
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
