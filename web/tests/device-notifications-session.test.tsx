/** @vitest-environment jsdom */
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/services/api';
import { NotificationCenter } from '../src/notifications/NotificationCenter';
import { NotificationSettingsPage } from '../src/settings/SettingsPages';
import { createWebPushController } from '../src/web-push/WebPushController';
import { WebPushProvider } from '../src/web-push/WebPushProvider';

vi.mock('../src/services/notifications-api', () => ({
  getUnreadNotificationCount: async () => 0,
  listNotifications: async () => ({ items: [], nextCursor: null }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe.each(['settings', 'center'])('device subscription in %s', surface => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const button = (label: string) => Array.from(host.querySelectorAll('button'))
    .find(node => node.textContent === label);
  const revoke = 'Bu oturumdaki aboneliği kapat';

  async function open(mode: 'default' | 'renew' | 'read-error') {
    const status = {
      enabled: true, vapidPublicKey: 'AQID', renewalRequired: mode === 'renew',
      subscription: { id: 'current', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
    };
    const api = {
      getStatus: vi.fn().mockResolvedValue(status),
      disableSubscription: vi.fn(), createSubscription: vi.fn(),
      recoverSubscription: vi.fn(), reconcileMissingSubscription: vi.fn(),
    };
    const browser = {
      permission: () => mode === 'default' ? 'default' as const : 'granted' as const,
      capability: () => 'supported' as const, isStandalone: () => true,
      currentSubscription: vi.fn().mockRejectedValue(new Error('unavailable')),
      subscribe: vi.fn(), unsubscribe: vi.fn(), fingerprint: vi.fn(), requestPermission: vi.fn(),
    };
    const target = new EventTarget();
    const controller = createWebPushController({ api, browser, target });
    await act(async () => root.render(
      <StrictMode><MemoryRouter>
        <WebPushProvider identityKey="one" controller={controller}>
          {surface === 'settings' ? <NotificationSettingsPage /> :
            <NotificationCenter identityKey="one" mobile={false} />}
        </WebPushProvider>
      </MemoryRouter></StrictMode>,
    ));
    if (surface === 'center') {
      await act(async () => host.querySelector<HTMLButtonElement>('.shell-notification-trigger')!.click());
      await act(async () => host.querySelector<HTMLButtonElement>('.notification-settings-trigger')!.click());
    }
    return { api, browser, target, status, controller };
  }

  it.each([
    ['default', 'Cihaz bildirimlerini aç'],
    ['renew', 'Cihaz bildirimlerini yenile'],
    ['read-error', 'Tekrar dene'],
  ] as const)('revokes without consent or enrollment during %s', async (mode, alternative) => {
    const { api, browser, status } = await open(mode);
    expect(button(alternative)).toBeDefined();
    expect(button(revoke)).toBeDefined();
    expect(host.textContent).not.toContain('Açık');
    api.getStatus.mockResolvedValue({ ...status, subscription: null, renewalRequired: false });
    await act(async () => button(revoke)!.click());
    expect(api.disableSubscription).toHaveBeenCalledExactlyOnceWith('current');
    expect(button(revoke)).toBeUndefined();
    expect(browser.requestPermission).not.toHaveBeenCalled();
    expect(browser.subscribe).not.toHaveBeenCalled();
    expect(api.createSubscription).not.toHaveBeenCalled();
    expect(api.recoverSubscription).not.toHaveBeenCalled();
  });

  it('rechecks after a rotation conflict and retries without replaying the write', async () => {
    const { api, browser, controller, status } = await open('read-error');
    const local = { endpoint: 'https://fcm.googleapis.com/push/b', expirationTime: null,
      keys: { p256dh: 'AQID', auth: 'AQID' } };
    browser.currentSubscription.mockResolvedValue(local);
    browser.fingerprint.mockResolvedValue('b'.repeat(64));
    api.createSubscription.mockRejectedValue(new ApiError(409, 'PUSH_SUBSCRIPTION_CONFLICT', 'conflict'));
    api.getStatus.mockClear();
    await act(async () => controller.recover());
    expect(api.getStatus).toHaveBeenCalledTimes(2);
    expect(api.createSubscription).toHaveBeenCalledExactlyOnceWith(local, {
      id: 'current', fingerprint: status.subscription.fingerprint,
    });
    expect(button(revoke)).toBeDefined();
    expect(host.textContent).not.toContain('Açık');
    api.getStatus.mockRejectedValueOnce(new Error('offline'));
    await act(async () => button('Tekrar dene')!.click());
    expect(button(revoke)).toBeUndefined();
    api.getStatus.mockResolvedValueOnce({ ...status, subscription: { ...status.subscription, id: 'fresh' } });
    await act(async () => button('Tekrar dene')!.click());
    expect(api.getStatus).toHaveBeenCalledTimes(4);
    api.getStatus.mockResolvedValue({ ...status, subscription: null });
    await act(async () => button(revoke)!.click());
    expect(api.disableSubscription).toHaveBeenCalledExactlyOnceWith('fresh');
    expect(api.createSubscription).toHaveBeenCalledTimes(1);
    expect(api.recoverSubscription).not.toHaveBeenCalled();
    expect(browser.unsubscribe).not.toHaveBeenCalled();
    expect(browser.requestPermission).not.toHaveBeenCalled();
  });

  it('keeps manual retry read-only and allows a later online signal after a transient failure', async () => {
    const { api, browser, controller, target, status } = await open('read-error');
    browser.currentSubscription.mockResolvedValue({ endpoint: 'https://fcm.googleapis.com/push/b' });
    browser.fingerprint.mockResolvedValue('b'.repeat(64));
    api.createSubscription.mockRejectedValueOnce(new ApiError(503, 'TEMPORARY', 'offline'));
    await act(async () => controller.recover());
    await act(async () => button('Tekrar dene')!.click());
    expect(api.createSubscription).toHaveBeenCalledTimes(1);
    api.getStatus.mockResolvedValueOnce(status).mockResolvedValueOnce({
      ...status, subscription: { ...status.subscription, fingerprint: 'b'.repeat(64) },
    });
    await act(async () => { target.dispatchEvent(new Event('online')); });
    expect(api.createSubscription).toHaveBeenCalledTimes(2);
    expect(button('Cihaz bildirimlerini kapat')).toBeDefined();
  });

  it('does not reuse a stale record when the post-conflict read fails or finds a revoked session', async () => {
    const { api, browser, controller, status } = await open('read-error');
    browser.currentSubscription.mockResolvedValue({ endpoint: 'https://fcm.googleapis.com/push/b' });
    browser.fingerprint.mockResolvedValue('b'.repeat(64));
    api.createSubscription.mockRejectedValue(new ApiError(409, 'WEB_PUSH_SUBSCRIPTION_CHANGED', 'changed'));
    api.getStatus.mockResolvedValueOnce(status).mockRejectedValueOnce(new Error('offline'));
    await act(async () => controller.recover());
    expect(button(revoke)).toBeUndefined();
    api.getStatus.mockResolvedValue({ ...status, subscription: null });
    await act(async () => button('Tekrar dene')!.click());
    expect(button(revoke)).toBeUndefined();
    expect(button('Cihaz bildirimlerini aç')).toBeDefined();
    expect(api.createSubscription).toHaveBeenCalledTimes(1);
    expect(api.recoverSubscription).not.toHaveBeenCalled();
    expect(api.disableSubscription).not.toHaveBeenCalled();
  });

  it('leaves a different browser subscription alone after server revocation', async () => {
    const { api, browser, status } = await open('read-error');
    browser.currentSubscription.mockResolvedValueOnce({});
    browser.fingerprint.mockResolvedValueOnce('b'.repeat(64));
    api.getStatus.mockResolvedValueOnce({ ...status, subscription: null });
    await act(async () => button(revoke)!.click());
    expect(api.disableSubscription).toHaveBeenCalledExactlyOnceWith('current');
    expect(browser.fingerprint).toHaveBeenCalledOnce();
    expect(browser.unsubscribe).not.toHaveBeenCalled();
  });

  it('drops the previous record during account change and after a failed server read', async () => {
    const { api, controller } = await open('read-error');
    expect(button(revoke)).toBeDefined();
    api.getStatus.mockRejectedValue(new Error('offline'));
    await act(async () => controller.setIdentity('two'));
    expect(button(revoke)).toBeUndefined();
    expect(button('Tekrar dene')).toBeDefined();
    expect(api.disableSubscription).not.toHaveBeenCalled();
  });

  it('preserves the focused action on background checks unless the user moves away', async () => {
    const { api, target, status } = await open('renew');
    for (const [label, navigate] of [['Cihaz bildirimlerini yenile', false], [revoke, false], [revoke, true]] as const) {
      let finish!: (value: typeof status) => void;
      api.getStatus.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
      button(label)!.focus();
      await act(async () => { target.dispatchEvent(new Event('online')); });
      expect(button(revoke)).toBeUndefined();
      expect(host.querySelector('.notification-device-push')!.contains(document.activeElement)).toBe(true);
      const other = host.querySelector<HTMLElement>(surface === 'settings' ? 'a' : '.notification-settings-back')!;
      if (navigate) other.focus();
      await act(async () => finish(status));
      expect(document.activeElement).toBe(navigate ? other : button(label));
    }
  });
});
