import { ApiError } from '../services/api';
import {
  createWebPushSubscription,
  disableWebPushSubscription,
  getWebPushStatus,
  reconcileMissingWebPushSubscription,
  recoverWebPushSubscription,
  type CreateWebPushSubscriptionRequest,
  type WebPushStatus,
} from '../services/web-push-api';
import {
  asCreateWebPushSubscription,
  isRecoverableSubscriptionReadError,
  type BrowserWebPushAdapter,
  type BrowserWebPushCapability,
  type BrowserWebPushPermission,
  type BrowserPushSubscription,
} from './BrowserWebPushAdapter';

export type WebPushGuidance = 'none' | 'disabled' | 'unsupported' | 'denied' | 'install-required' | 'renewal-required';
export type WebPushSnapshot = Readonly<{
  checking?: boolean;
  /** The current status read succeeded, but the local subscription could not be inspected. */
  browserReadFailed?: boolean;
  /** No server record and a browser read failure eligible for explicit setup only. */
  canRetrySetup?: boolean;
  enabled: boolean | null;
  status: WebPushStatus | null;
  capability: BrowserWebPushCapability;
  permission: BrowserWebPushPermission;
  guidance: WebPushGuidance;
  pending: 'enable' | 'disable' | null;
  error: string;
}>;

export type WebPushApi = Readonly<{
  getStatus: () => Promise<WebPushStatus>;
  createSubscription: (input: CreateWebPushSubscriptionRequest) => Promise<unknown>;
  recoverSubscription: (input: CreateWebPushSubscriptionRequest) => Promise<{ rebound: boolean }>;
  reconcileMissingSubscription: (subscriptionId: string) => Promise<void>;
  disableSubscription: (subscriptionId: string) => Promise<void>;
}>;

type RecoveryTarget = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
};

export type ServiceWorkerMessageTarget = Pick<
  ServiceWorkerContainer,
  'addEventListener' | 'removeEventListener'
>;

type PushSubscriptionChangedMessage = Readonly<{
  type: 'push-subscription-changed';
}>;

function isPushSubscriptionChangedMessage(
  value: unknown,
): value is PushSubscriptionChangedMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === 1 && record.type === 'push-subscription-changed';
}

const inertTarget: RecoveryTarget = {
  addEventListener: () => {},
  removeEventListener: () => {},
};

export type WebPushController = Readonly<{
  start: (identityKey: string) => Promise<void>;
  stop: () => void;
  setIdentity: (identityKey: string | null) => Promise<void>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => WebPushSnapshot;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  recover: () => Promise<void>;
}>;

const emptySnapshot: WebPushSnapshot = {
  enabled: null,
  status: null,
  capability: 'unsupported',
  permission: 'unsupported',
  guidance: 'none',
  pending: null,
  error: '',
};

function verificationError(error: unknown, action?: 'enable' | 'disable') {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return 'Oturum doğrulanamadı. Yeniden giriş yapın.';
    if (error.status === 404) return 'Bildirim kaydına ulaşılamadı. Cihazın durumunu tekrar kontrol edin.';
    if (error.status === 409) return 'Çakışma nedeniyle bildirim durumu doğrulanamadı. Tekrar kontrol edin.';
    if (action && (error.status === 0 || error.status >= 500)) {
      return action === 'enable'
        ? 'Bildirimlerin açıldığı doğrulanamadı. Cihazın durumunu tekrar kontrol edin.'
        : 'Bildirimlerin kapatıldığı doğrulanamadı. Cihazın durumunu tekrar kontrol edin.';
    }
    if (error.code === 'NETWORK_ERROR') return 'Bildirim durumu doğrulanamadı. İnternet bağlantınızı kontrol edin.';
  }
  if (action) return action === 'enable' ? 'Cihaz bildirimleri açılamadı.' : 'Cihaz bildirimleri kapatılamadı.';
  return 'Bu cihazın bildirim durumu doğrulanamadı.';
}

function guidanceFor(
  status: WebPushStatus | null,
  capability: BrowserWebPushCapability,
  permission: BrowserWebPushPermission,
  standalone: boolean,
): WebPushGuidance {
  if (status?.enabled === false) return 'disabled';
  if (capability === 'unsupported') return standalone ? 'unsupported' : 'install-required';
  if (permission === 'denied') return 'denied';
  if (status?.renewalRequired) return 'renewal-required';
  return 'none';
}

function currentBrowserState(browser: BrowserWebPushAdapter) {
  return {
    capability: browser.capability(),
    permission: browser.permission(),
    standalone: browser.isStandalone(),
  };
}

export function createWebPushController({
  api = {
    getStatus: getWebPushStatus,
    createSubscription: createWebPushSubscription,
    recoverSubscription: recoverWebPushSubscription,
    reconcileMissingSubscription: reconcileMissingWebPushSubscription,
    disableSubscription: disableWebPushSubscription,
  },
  browser,
  target = typeof window === 'undefined' ? inertTarget : window,
  serviceWorkerTarget = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker,
}: Readonly<{
  api?: WebPushApi;
  browser: BrowserWebPushAdapter;
  target?: RecoveryTarget;
  serviceWorkerTarget?: ServiceWorkerMessageTarget;
}>): WebPushController {
  const listeners = new Set<() => void>();
  let snapshot = emptySnapshot;
  let identityKey: string | null = null;
  let generation = 0;
  let started = false;
  let operation: Promise<void> | null = null;

  const publish = (next: WebPushSnapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  const browserState = () => currentBrowserState(browser);
  const settle = (status: WebPushStatus | null, error = '', pending: WebPushSnapshot['pending'] = null,
    flags: Pick<WebPushSnapshot, 'canRetrySetup' | 'browserReadFailed'> = {},
  ) => {
    const state = browserState();
    publish({
      enabled: status?.enabled ?? null,
      status,
      capability: state.capability,
      permission: state.permission,
      guidance: guidanceFor(status, state.capability, state.permission, state.standalone),
      pending,
      ...flags,
      error,
    });
  };

  // One in-flight check or command per signed-in identity. In particular a
  // focus event from the permission dialog must not race an explicit write.
  const run = (work: (epoch: number) => Promise<void>, action?: 'enable' | 'disable') => {
    if (!identityKey) return Promise.resolve();
    if (operation) return operation;
    const epoch = generation;
    const task = work(epoch).catch(error => {
      if (epoch !== generation) return;
      settle(null, verificationError(error, action));
    }).finally(() => {
      if (epoch === generation) operation = null;
    });
    operation = task;
    return task;
  };

  const confirm = async (epoch: number, expected: string | null) => {
    if (epoch !== generation) return;
    const current = await api.getStatus();
    if (epoch !== generation) return;
    if (current.enabled && !current.renewalRequired
      && (current.subscription?.fingerprint ?? null) !== expected) {
      settle(null, 'Son işlemden sonra cihazın bildirim durumu doğrulanamadı.');
      return;
    }
    settle(current);
  };

  const recover = () => run(async epoch => {
    publish({ ...emptySnapshot, checking: true });
    const status = await api.getStatus();
    if (epoch !== generation) return;
    const state = browserState();
    if (!status.enabled || status.renewalRequired || state.capability !== 'supported'
      || state.permission !== 'granted') return settle(status);

    let subscription: BrowserPushSubscription | null;
    try {
      subscription = await browser.currentSubscription();
    } catch (error) {
      if (epoch !== generation) return;
      if (status.subscription) {
        return settle(status, 'Tarayıcıdaki abonelik doğrulanamadı.', null, { browserReadFailed: true });
      }
      // Preserve the explicit browser setup fallback without assuming absence.
      if (isRecoverableSubscriptionReadError(error)) {
        return settle(status, 'Tarayıcıdaki abonelik doğrulanamadı. Bildirimleri yeniden açmayı deneyin.', null, { canRetrySetup: true });
      }
      throw error;
    }
    if (epoch !== generation) return;
    if (!subscription) {
      if (!status.subscription) return settle(status);
      await api.reconcileMissingSubscription(status.subscription.id);
      return confirm(epoch, null);
    }

    const fingerprint = await browser.fingerprint(subscription);
    if (epoch !== generation) return;
    if (!status.subscription) {
      const result = await api.recoverSubscription(asCreateWebPushSubscription(subscription));
      return confirm(epoch, result.rebound ? fingerprint : null);
    }
    if (fingerprint === status.subscription.fingerprint) return settle(status);
    // Existing opt-in: only a current-session record may refresh changed keys.
    await api.createSubscription(asCreateWebPushSubscription(subscription));
    return confirm(epoch, fingerprint);
  });

  const onRecoverySignal = () => { void recover(); };
  const onVisibility = () => {
    if (target.document?.visibilityState !== 'hidden') void recover();
  };
  const onServiceWorkerMessage = (event: Event) => {
    const messageEvent = event as MessageEvent<unknown>;
    if (!isPushSubscriptionChangedMessage(messageEvent.data)) return;
    void recover();
  };

  const enable = () => run(async expectedGeneration => {
    const status = snapshot.status ?? await api.getStatus();
    if (!status || expectedGeneration !== generation || !status.enabled) return;
    const state = browserState();
    if (state.capability !== 'supported') {
      settle(status);
      return;
    }
    settle(status, '', 'enable');
    let permission = state.permission;
    if (permission === 'default') permission = await browser.requestPermission();
    if (expectedGeneration !== generation) return;
    if (permission !== 'granted') {
      settle(status);
      return;
    }
    // Explicit enable only: recoverable getSubscription failures may fall
    // through to one subscribe(). Recovery paths must not use this fallback.
    let subscription: BrowserPushSubscription | null;
    try {
      subscription = await browser.currentSubscription();
    } catch (error) {
      if (!isRecoverableSubscriptionReadError(error)) throw error;
      subscription = null;
    }
    if (expectedGeneration !== generation) return;
    if (status.renewalRequired && subscription) {
      await browser.unsubscribe(subscription);
      if (expectedGeneration !== generation) return;
      subscription = null;
    }
    if (!subscription) subscription = await browser.subscribe(status.vapidPublicKey!);
    if (expectedGeneration !== generation) return;
    try {
      await api.createSubscription(asCreateWebPushSubscription(subscription));
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409 || error.code !== 'PUSH_SUBSCRIPTION_CONFLICT') throw error;
      if (expectedGeneration !== generation) return;
      await browser.unsubscribe(subscription);
      if (expectedGeneration !== generation) return;
      subscription = await browser.subscribe(status.vapidPublicKey!);
      if (expectedGeneration !== generation) return;
      await api.createSubscription(asCreateWebPushSubscription(subscription));
    }
    if (expectedGeneration !== generation) return;
    await confirm(expectedGeneration, await browser.fingerprint(subscription));
  }, 'enable');

  const disable = () => run(async expectedGeneration => {
    const status = snapshot.status;
    if (!status?.enabled || !status.subscription) return;
    publish({ ...snapshot, pending: 'disable' });
    await api.disableSubscription(status.subscription.id);
    if (expectedGeneration !== generation) return;
    try {
      const subscription = await browser.currentSubscription();
      if (expectedGeneration !== generation) return;
      if (subscription && await browser.fingerprint(subscription) === status.subscription.fingerprint
        && expectedGeneration === generation) await browser.unsubscribe(subscription);
    } catch {
      // Server disablement is authoritative; browser cleanup is best effort.
    }
    await confirm(expectedGeneration, null);
  }, 'disable');

  return {
    async start(nextIdentityKey) {
      if (started && identityKey === nextIdentityKey) return;
      if (!started) {
        started = true;
        target.addEventListener('focus', onRecoverySignal);
        target.addEventListener('online', onRecoverySignal);
        (target.document ?? target).addEventListener('visibilitychange', onVisibility);
        serviceWorkerTarget?.addEventListener('message', onServiceWorkerMessage);
      }
      await this.setIdentity(nextIdentityKey);
    },
    stop() {
      if (!started) return;
      target.removeEventListener('focus', onRecoverySignal);
      target.removeEventListener('online', onRecoverySignal);
      (target.document ?? target).removeEventListener('visibilitychange', onVisibility);
      serviceWorkerTarget?.removeEventListener('message', onServiceWorkerMessage);
      started = false;
      identityKey = null;
      generation += 1;
      operation = null;
      publish(emptySnapshot);
    },
    async setIdentity(nextIdentityKey) {
      if (identityKey === nextIdentityKey) return;
      identityKey = nextIdentityKey;
      generation += 1;
      operation = null;
      if (!nextIdentityKey) return publish(emptySnapshot);
      await recover();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    enable,
    disable,
    recover,
  };
}
