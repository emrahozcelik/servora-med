/** @vitest-environment jsdom */
import { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationCenter } from '../src/notifications/NotificationCenter';
import { ApiError } from '../src/services/api';
import {
  createInstallOpportunityController,
  InstallOpportunityProvider,
} from '../src/install/InstallOpportunity';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import { WebPushProvider } from '../src/web-push/WebPushProvider';
import type { WebPushController } from '../src/web-push/WebPushController';

const api = vi.hoisted(() => ({
  getUnreadNotificationCount: vi.fn(),
  listNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  dismissNotification: vi.fn(),
  clearReadNotifications: vi.fn(),
  clearAllNotifications: vi.fn(),
}));
vi.mock('../src/services/notifications-api', () => api);
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const notification = {
  id: '11111111-1111-4111-8111-111111111111', kind: 'job.assigned' as const,
  title: 'Yeni iş atandı', body: 'Size yeni bir iş atandı.',
  entity: { type: 'job-card' as const, id: '22222222-2222-4222-8222-222222222222' },
  createdAt: '2026-07-21T10:00:00.000Z', readAt: null,
};

function LocationProbe() {
  const location = useLocation();
  return <output data-location>{`${location.pathname}${location.search}`}</output>;
}

class FakeEventSource implements RealtimeEventSource {
  readonly listeners = new Map<string, Set<EventListener>>();
  addEventListener(type: string, listener: EventListener) {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener); this.listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: EventListener) { this.listeners.get(type)?.delete(listener); }
  close() {}
  emit(type: string, data?: string) {
    const event = data === undefined ? new Event(type) : new MessageEvent(type, { data });
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }
}

describe('NotificationCenter', () => {
  let container: HTMLDivElement; let root: Root;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    api.getUnreadNotificationCount.mockResolvedValue(2);
    api.listNotifications.mockResolvedValue({ items: [notification], nextCursor: null });
    api.markNotificationRead.mockResolvedValue({ ...notification, readAt: '2026-07-21T11:00:00.000Z' });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function render(identityKey = 'org-1:staff-1', mobile = false) {
    await act(async () => root.render(
      <MemoryRouter><NotificationCenter identityKey={identityKey} mobile={mobile} /></MemoryRouter>,
    ));
  }

  it('loads the badge and opens a labelled notification panel with semantic content', async () => {
    await render();
    await act(async () => {});
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    expect(trigger.textContent).toContain('2');
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('Yeni iş atandı');
    expect(dialog.textContent).toContain('Size yeni bir iş atandı.');
    expect(dialog.textContent).toContain('Okunmadı');
    expect(document.activeElement).toBe(dialog.querySelector('button'));
  });

  it('opens calendar notifications on the exact authorized calendar selection', async () => {
    const calendarNotification = {
      ...notification,
      kind: 'calendar.reminder' as const,
      title: 'Yaklaşan plan',
      body: 'Yaklaşan planınız bulunuyor.',
      entity: { type: 'calendar-event' as const, id: '33333333-3333-4333-8333-333333333333' },
    };
    api.listNotifications.mockResolvedValue({
      items: [calendarNotification],
      nextCursor: null,
    });
    api.markNotificationRead.mockResolvedValue({
      ...calendarNotification,
      readAt: '2026-07-21T11:00:00.000Z',
    });
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        <LocationProbe />
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const action = container.querySelector<HTMLButtonElement>('[data-notification-id]')!;
    await act(async () => action.click());
    expect(container.querySelector('[data-location]')?.textContent).toBe(
      '/calendar?event=33333333-3333-4333-8333-333333333333',
    );
  });

  it('renders and marks read a job.invalidated notification without parser errors (PD-001)', async () => {
    const invalidatedNotification = {
      ...notification,
      id: 'notification-invalidated',
      kind: 'job.invalidated' as const,
      title: 'İş geçersiz kılındı',
      body: 'Bu iş kaydı geçersiz kılındı.',
      entity: { type: 'job-card' as const, id: 'job-invalidated' },
    };
    api.listNotifications.mockResolvedValue({
      items: [notification, invalidatedNotification],
      nextCursor: null,
    });
    api.markNotificationRead.mockResolvedValue({
      ...invalidatedNotification,
      readAt: '2026-07-21T11:00:00.000Z',
    });
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        <LocationProbe />
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    // The list page containing both a canonical kind and job.invalidated loads.
    expect(dialog.textContent).toContain('Yeni iş atandı');
    expect(dialog.textContent).toContain('İş geçersiz kılındı');
    const action = dialog.querySelector<HTMLButtonElement>(
      `[data-notification-id="${invalidatedNotification.id}"]`,
    )!;
    await act(async () => action.click());
    expect(api.markNotificationRead).toHaveBeenCalledWith(invalidatedNotification.id);
    expect(container.querySelector('[data-location]')?.textContent).toBe(
      `/jobs/${invalidatedNotification.entity.id}`,
    );
  });

  it('closes the desktop panel on outside pointer down and keeps it open for panel clicks', async () => {
    await render('org-1:staff-1', false);
    await act(async () => {});
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    trigger.focus();
    await act(async () => trigger.click());
    const layer = container.querySelector('.notification-center-desktop-layer')!;
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();

    await act(async () => {
      dialog.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const settings = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kurulum ve cihaz bildirimleri')!;
    await act(async () => settings.click());
    expect(container.textContent).toContain('Kurulum ve cihaz bildirimleri');

    await act(async () => {
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => {});
    expect(document.activeElement).toBe(trigger);

    await act(async () => trigger.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('closes the mobile panel from the backdrop control without double-close issues', async () => {
    await render('org-1:staff-1', true);
    await act(async () => {});
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    const backdrop = container.querySelector<HTMLButtonElement>(
      '.notification-center-backdrop-button',
    )!;
    await act(async () => backdrop.click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('offers a retained install prompt only from the explicit settings action', async () => {
    const controller = createInstallOpportunityController(window);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted', platform: '' }),
    });
    controller.start();
    window.dispatchEvent(event);

    await act(async () => root.render(
      <MemoryRouter>
        <InstallOpportunityProvider controller={controller}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </InstallOpportunityProvider>
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const settings = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kurulum ve cihaz bildirimleri')!;
    await act(async () => settings.click());
    const install = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Uygulamayı yükle')!;

    expect(prompt).not.toHaveBeenCalled();
    await act(async () => install.click());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Uygulama bu cihaza yüklendi.');
    controller.stop();
  });

  it('shows manual install guidance and returns focus without touching notification APIs', async () => {
    const requestPermission = vi.fn();
    const register = vi.fn();
    vi.stubGlobal('Notification', { requestPermission });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register },
    });
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const settings = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kurulum ve cihaz bildirimleri')!;
    settings.focus();
    await act(async () => settings.click());

    expect(container.textContent).toContain('Siteyi yükle');
    expect(container.textContent).toContain('Dock’a Ekle');
    expect(container.textContent).toContain('Ana Ekrana Ekle');
    expect(container.textContent).toContain('iPhone veya iPad');
    expect(container.textContent).toContain('Cihaz bildirimleri şu anda kullanıma kapalıdır.');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
    const back = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Bildirimlere dön')!;
    expect(document.activeElement).toBe(back);
    await act(async () => back.click());
    const restoredSettings = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kurulum ve cihaz bildirimleri')!;
    expect(document.activeElement).toBe(restoredSettings);
    delete (navigator as Navigator & { serviceWorker?: unknown }).serviceWorker;
  });

  function fakeWebPush(
    snapshot: ReturnType<WebPushController['getSnapshot']>,
    handlers: {
      enable?: () => Promise<void>;
      disable?: () => Promise<void>;
      recover?: () => Promise<void>;
    } = {},
  ): WebPushController {
    return {
      start: async () => {},
      stop: () => {},
      setIdentity: async () => {},
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
      enable: handlers.enable ?? (async () => {}),
      disable: handlers.disable ?? (async () => {}),
      recover: handlers.recover ?? (async () => {}),
    };
  }

  async function openSettingsWithWebPush(webPush: WebPushController) {
    await act(async () => root.render(
      <MemoryRouter>
        <WebPushProvider identityKey="org-1:staff-1" controller={webPush}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </WebPushProvider>
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const settings = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kurulum ve cihaz bildirimleri')!;
    await act(async () => settings.click());
  }

  it('renders the enabled device-notification action from the owned controller state', async () => {
    const enable = vi.fn().mockResolvedValue(undefined);
    const webPush = fakeWebPush({
      enabled: true,
      status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
      capability: 'supported', permission: 'default', guidance: 'none', pending: null, error: '',
    }, { enable });
    await openSettingsWithWebPush(webPush);
    const action = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cihaz bildirimlerini aç')!;

    expect(container.textContent).toContain('müşteri, not, teslimat veya konum bilgisi yer almaz');
    await act(async () => action.click());
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it('shows an accessible loading status while device notification state is unknown', async () => {
    await openSettingsWithWebPush(fakeWebPush({
      enabled: null, status: null, capability: 'supported', permission: 'default',
      guidance: 'none', pending: null, error: '',
    }));
    const loading = container.querySelector('.notification-device-push [role="status"]');
    expect(loading?.textContent).toContain('Cihaz bildirimi durumu yükleniyor…');
    const actionButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) =>
        button.textContent === 'Cihaz bildirimlerini aç'
        || button.textContent === 'Cihaz bildirimlerini kapat',
      );
    expect(actionButton).toBeUndefined();
  });

  it('shows loading while checking with a stale verified subscription and hides actions', async () => {
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true, checking: true,
      status: {
        enabled: true, vapidPublicKey: 'AQID', renewalRequired: false,
        subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
      },
      capability: 'supported', permission: 'granted', guidance: 'none', pending: null, error: '',
    }));
    expect(container.querySelector('.notification-device-push [role="status"]')?.textContent)
      .toContain('Cihaz bildirimi durumu yükleniyor…');
    expect(container.textContent).not.toContain('Açık');
    expect(container.textContent).not.toContain('Kapalı');
    expect(container.querySelectorAll('.notification-device-push-action')).toHaveLength(0);
  });

  it('shows only recover retry when error overrides a stale subscription', async () => {
    const recover = vi.fn().mockResolvedValue(undefined);
    const enable = vi.fn().mockResolvedValue(undefined);
    const disable = vi.fn().mockResolvedValue(undefined);
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true,
      status: {
        enabled: true, vapidPublicKey: 'AQID', renewalRequired: false,
        subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
      },
      capability: 'supported', permission: 'granted', guidance: 'none', pending: null,
      error: 'Cihaz bildirimi durumu şu anda doğrulanamadı.',
    }, { enable, disable, recover }));
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .filter((button) => button.classList.contains('notification-device-push-action'));
    expect(buttons.map((button) => button.textContent)).toEqual(['Tekrar dene']);
    expect(container.textContent).not.toContain('Açık');
    expect(container.textContent).not.toContain('Kapalı');
    expect(container.querySelector('.notification-device-push-error[role="alert"]')?.textContent)
      .toContain('Cihaz bildirimi durumu şu anda doğrulanamadı.');
    await act(async () => buttons[0]!.click());
    expect(recover).toHaveBeenCalledTimes(1);
    expect(enable).not.toHaveBeenCalled();
    expect(disable).not.toHaveBeenCalled();
  });

  it('returns keyboard focus to the verified action after retry without taking focus back from navigation', async () => {
    let snapshot: ReturnType<WebPushController['getSnapshot']> = {
      enabled: null, status: null, capability: 'supported', permission: 'granted',
      guidance: 'none', pending: null, error: 'Durum doğrulanamadı.',
    };
    const listeners = new Set<() => void>();
    function update(next: Partial<typeof snapshot>) {
      snapshot = { ...snapshot, ...next };
      listeners.forEach(listener => listener());
    }
    await openSettingsWithWebPush({
      ...fakeWebPush(snapshot),
      getSnapshot: () => snapshot,
      subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
      recover: async () => update({ checking: true, error: '' }),
    });
    const action = () => container.querySelector<HTMLButtonElement>('.notification-device-push-action')!;
    for (const navigate of [false, true]) {
      await act(async () => update({ error: 'Durum doğrulanamadı.' }));
      action().focus();
      await act(async () => action().click());
      const back = container.querySelector<HTMLButtonElement>('.notification-settings-back')!;
      if (navigate) back.focus();
      await act(async () => update({
        checking: false, enabled: true,
        status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
      }));
      expect(document.activeElement).toBe(navigate ? back : action());
    }
  });

  it('requires permission granted and supported before showing a verified subscription', async () => {
    const disable = vi.fn().mockResolvedValue(undefined);
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true,
      status: {
        enabled: true, vapidPublicKey: 'AQID', renewalRequired: false,
        subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
      },
      capability: 'supported', permission: 'default', guidance: 'none', pending: null, error: '',
    }, { disable }));
    expect(container.textContent).toContain('Kapalı');
    expect(container.textContent).not.toContain('Açık');
    expect(container.textContent).not.toContain('Cihaz bildirimlerini kapat');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cihaz bildirimlerini aç')).not.toBeUndefined();
    expect(disable).not.toHaveBeenCalled();
  });

  it('shows status, reason and a single pending disable action for a verified subscription', async () => {
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true,
      status: {
        enabled: true, vapidPublicKey: 'AQID', renewalRequired: false,
        subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
      },
      capability: 'supported', permission: 'granted', guidance: 'none', pending: 'disable', error: '',
    }));
    expect(container.textContent).toContain('Bildirim durumu');
    expect(container.textContent).toContain('Açık');
    const action = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kapatılıyor…')!;
    expect(action.disabled).toBe(true);
    expect(action.getAttribute('aria-busy')).toBe('true');
  });

  it('renews only through the explicit enable action', async () => {
    const enable = vi.fn().mockResolvedValue(undefined);
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true,
      status: {
        enabled: true, vapidPublicKey: 'AQID', renewalRequired: true,
        subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
      },
      capability: 'supported', permission: 'granted', guidance: 'renewal-required', pending: null, error: '',
    }, { enable }));
    expect(container.textContent).toContain('aboneliği yenilenmeli');
    expect(container.textContent).not.toContain('Cihaz bildirimlerini kapat');
    const action = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cihaz bildirimlerini yenile')!;
    await act(async () => action.click());
    expect(enable).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: 'disabled',
      snapshot: {
        enabled: false as boolean | null,
        status: { enabled: false, vapidPublicKey: null, renewalRequired: false, subscription: null },
        capability: 'supported' as const, permission: 'default' as const,
        guidance: 'disabled' as const, pending: null, error: '',
      },
      text: 'Cihaz bildirimleri şu anda kullanıma kapalıdır.',
      action: null as string | null,
    },
    {
      name: 'denied',
      snapshot: {
        enabled: true as boolean | null,
        status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
        capability: 'supported' as const, permission: 'denied' as const,
        guidance: 'denied' as const, pending: null, error: '',
      },
      text: 'Bildirim izni kapalı',
      action: null,
    },
    {
      name: 'install-required',
      snapshot: {
        enabled: true as boolean | null,
        status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
        capability: 'unsupported' as const, permission: 'unsupported' as const,
        guidance: 'install-required' as const, pending: null, error: '',
      },
      text: 'Ana Ekrana ekleyip',
      action: null,
    },
    {
      name: 'renewal-required',
      snapshot: {
        enabled: true as boolean | null,
        status: {
          enabled: true, vapidPublicKey: 'AQID', renewalRequired: true,
          subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
        },
        capability: 'supported' as const, permission: 'granted' as const,
        guidance: 'renewal-required' as const, pending: null, error: '',
      },
      text: 'aboneliği yenilenmeli',
      action: 'Cihaz bildirimlerini yenile',
    },
    {
      name: 'long-error',
      snapshot: {
        enabled: true as boolean | null,
        status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
        capability: 'supported' as const, permission: 'default' as const,
        guidance: 'none' as const, pending: null,
        error: 'Cihaz bildirimi durumu şu anda doğrulanamadı. İnternet bağlantınızı kontrol edip bu ekranı kapatmadan yeniden deneyin.',
      },
      text: 'Cihaz bildirimi durumu şu anda doğrulanamadı',
      action: 'Tekrar dene',
    },
  ])('renders device notification $name guidance without inventing push SSE events', async ({ snapshot, text, action }) => {
    await openSettingsWithWebPush(fakeWebPush(snapshot));
    expect(container.textContent).toContain(text);
    const actionButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) =>
        button.textContent === 'Cihaz bildirimlerini aç'
        || button.textContent === 'Cihaz bildirimlerini kapat'
        || button.textContent === 'Cihaz bildirimlerini yenile'
        || button.textContent === 'Açılıyor…'
        || button.textContent === 'Kapatılıyor…'
        || button.textContent === 'Yenileniyor…'
        || button.textContent === 'Tekrar dene',
      );
    if (action) {
      expect(actionButton?.textContent).toBe(action);
    } else {
      expect(actionButton).toBeUndefined();
    }
    const alert = container.querySelector('[role="alert"]');
    if (snapshot.error) expect(alert?.textContent).toContain(snapshot.error.slice(0, 20));
  });

  it('disables pending enable action and marks the section busy', async () => {
    await openSettingsWithWebPush(fakeWebPush({
      enabled: true,
      status: { enabled: true, vapidPublicKey: 'AQID', renewalRequired: false, subscription: null },
      capability: 'supported', permission: 'default', guidance: 'none', pending: 'enable', error: '',
    }));
    const action = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Açılıyor…')!;
    expect(action.disabled).toBe(true);
    expect(action.getAttribute('aria-busy')).toBe('true');
    expect(container.querySelector('.notification-device-push')?.getAttribute('aria-busy')).toBe('true');
  });

  it('shows an empty state and supports retry after a list failure', async () => {
    api.listNotifications.mockRejectedValueOnce(new Error('Bağlantı koptu')).mockResolvedValueOnce({ items: [], nextCursor: null });
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    expect(container.textContent).toContain('Bağlantı koptu');
    const retry = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Tekrar dene')!;
    await act(async () => retry.click());
    expect(container.textContent).toContain('Henüz bildiriminiz yok.');
  });

  it('marks before navigating and locks only the pending notification action', async () => {
    let resolveMark: ((value: typeof notification & { readAt: string }) => void) | undefined;
    api.markNotificationRead.mockImplementationOnce(() => new Promise((resolve) => { resolveMark = resolve; }));
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const action = container.querySelector<HTMLButtonElement>('[data-notification-id]')!;
    await act(async () => action.click());
    await act(async () => action.click());
    expect(action.disabled).toBe(true);
    expect(api.markNotificationRead).toHaveBeenCalledTimes(1);
    expect(api.markNotificationRead).toHaveBeenCalledWith(notification.id);
    await act(async () => resolveMark!({ ...notification, readAt: '2026-07-21T11:00:00.000Z' }));
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
  });

  it('does not navigate a stale activation closed mid-flight', async () => {
    let resolveMark: ((value: typeof notification & { readAt: string }) => void) | undefined;
    api.markNotificationRead.mockImplementationOnce(() => new Promise((resolve) => { resolveMark = resolve; }));
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/jobs']}>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        <LocationProbe />
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const action = container.querySelector<HTMLButtonElement>('[data-notification-id]')!;
    await act(async () => action.click());
    expect(api.markNotificationRead).toHaveBeenCalledWith(notification.id);
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => resolveMark!({ ...notification, readAt: '2026-07-21T11:00:00.000Z' }));
    await act(async () => {});
    expect(container.querySelector('[data-location]')?.textContent).toBe('/jobs');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('offers dismissal for read and unread notifications and refreshes after dismiss', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İş tamamlandı',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    let listCall = 0;
    api.listNotifications.mockImplementation(() => {
      listCall += 1;
      return Promise.resolve(listCall === 1
        ? { items: [notification, readNotification], nextCursor: null }
        : { items: [notification], nextCursor: null });
    });
    api.dismissNotification.mockResolvedValue(undefined);

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${readNotification.id}"]`,
    )!;

    expect(dismiss).not.toBeNull();
    expect(container.querySelector(`[data-dismiss-notification-id="${notification.id}"]`)).not.toBeNull();
    await act(async () => dismiss.click());

    expect(api.dismissNotification).toHaveBeenCalledTimes(1);
    expect(api.dismissNotification).toHaveBeenCalledWith(readNotification.id);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
  });

  it('clears all visible read notifications through the server-authoritative bulk action', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İş tamamlandı',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    let listCall = 0;
    api.listNotifications.mockImplementation(() => {
      listCall += 1;
      return Promise.resolve(listCall === 1
        ? { items: [notification, readNotification], nextCursor: null }
        : { items: [notification], nextCursor: null });
    });
    api.clearReadNotifications.mockResolvedValue(undefined);

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const clear = container.querySelector<HTMLButtonElement>('[data-clear-read]')!;

    expect(clear.textContent).toBe('Okunanları temizle');
    expect(clear.disabled).toBe(false);
    await act(async () => clear.click());

    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);
    expect(api.clearReadNotifications).toHaveBeenCalledWith();
    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
    expect(container.querySelector('[data-clear-read]')?.textContent).toBe('Okunanları temizle');
  });

  it('keeps bulk clear available when older pages may contain read notifications', async () => {
    let listCall = 0;
    api.listNotifications.mockImplementation(() => {
      listCall += 1;
      return Promise.resolve(listCall === 1
        ? { items: [notification], nextCursor: 'older-read' }
        : { items: [notification], nextCursor: null });
    });
    api.clearReadNotifications.mockResolvedValue(undefined);

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const clear = container.querySelector<HTMLButtonElement>('[data-clear-read]')!;

    expect(clear.disabled).toBe(false);
    await act(async () => clear.click());

    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);
    expect(api.clearReadNotifications).toHaveBeenCalledWith();
  });

  it('disables the bulk action when no read notification is visible or known', async () => {
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const clear = container.querySelector<HTMLButtonElement>('[data-clear-read]')!;

    expect(clear.disabled).toBe(true);
    await act(async () => clear.click());
    expect(api.clearReadNotifications).not.toHaveBeenCalled();
  });

  it('keeps a read notification visible and reports the error when dismissal fails', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İş tamamlandı',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    api.listNotifications.mockResolvedValue({ items: [readNotification], nextCursor: null });
    api.dismissNotification.mockRejectedValueOnce(new Error('Temizleme başarısız'));

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${readNotification.id}"]`,
    )!;
    await act(async () => dismiss.click());

    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Temizleme başarısız');
  });

  it('locks a pending dismissal against duplicate requests and restores focus to a remaining item', async () => {
    const firstRead = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İlk okunan bildirim',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    const secondRead = {
      ...notification,
      id: '44444444-4444-4444-8444-444444444444',
      title: 'İkinci okunan bildirim',
      readAt: '2026-07-21T12:00:00.000Z',
    };
    let resolveDismiss: (() => void) | undefined;
    let listCall = 0;
    api.listNotifications.mockImplementation(() => {
      listCall += 1;
      return Promise.resolve(listCall === 1
        ? { items: [firstRead, secondRead], nextCursor: null }
        : { items: [secondRead], nextCursor: null });
    });
    api.dismissNotification.mockImplementationOnce(() => new Promise<void>((resolve) => {
      resolveDismiss = resolve;
    }));

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${firstRead.id}"]`,
    )!;
    await act(async () => dismiss.click());
    await act(async () => dismiss.click());

    expect(api.dismissNotification).toHaveBeenCalledTimes(1);
    expect(dismiss.disabled).toBe(true);
    await act(async () => resolveDismiss!());

    expect(document.activeElement?.getAttribute('data-notification-id')).toBe(secondRead.id);
  });

  it('restores focus to the close control after dismissing the last notification', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'Son okunan bildirim',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    let listCall = 0;
    api.listNotifications.mockImplementation(() => {
      listCall += 1;
      return Promise.resolve(listCall === 1
        ? { items: [readNotification], nextCursor: null }
        : { items: [], nextCursor: null });
    });
    api.dismissNotification.mockResolvedValue(undefined);

    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${readNotification.id}"]`,
    )!;
    const close = container.querySelector<HTMLButtonElement>('.drawer-close')!;
    dismiss.focus();
    await act(async () => dismiss.click());

    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).toBeNull();
    expect(document.activeElement).toBe(close);
  });

  it('deduplicates later pages and keeps the panel open when mark-read fails', async () => {
    const later = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İş onaylandı', kind: 'job.approved' as const, body: 'İşiniz onaylandı.',
    };
    api.listNotifications
      .mockResolvedValueOnce({ items: [notification], nextCursor: 'more' })
      .mockResolvedValueOnce({ items: [notification, later], nextCursor: null });
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const more = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Daha fazla yükle')!;
    await act(async () => more.click());
    expect(container.querySelectorAll('[data-notification-id]')).toHaveLength(2);

    api.markNotificationRead.mockRejectedValueOnce(new Error('Okunamadı'));
    const action = container.querySelector<HTMLButtonElement>('[data-notification-id]')!;
    await act(async () => action.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.textContent).toContain('Okunamadı');
  });

  it('closes with Escape and restores focus to the trigger', async () => {
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it.each([false, true])('keeps keyboard focus within the %s panel and cleans up after close', async (mobile) => {
    await render('org-1:staff-1', mobile);
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    trigger.focus();
    await act(async () => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(dialog.id);
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    const focusable = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
    const first = focusable[0]!; const last = focusable.at(-1)!;
    last.focus();
    await act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })));
    expect(document.activeElement).toBe(first);
    first.focus();
    await act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })));
    expect(document.activeElement).toBe(last);
    const outside = document.createElement('button'); document.body.append(outside); outside.focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
    outside.remove();
    await act(async () => first.click());
    expect(document.body.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
  });

  it('clears recipient-scoped panel state before loading a different identity', async () => {
    await render();
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    api.getUnreadNotificationCount.mockResolvedValue(0);
    await render('org-2:staff-2');
    await act(async () => {});
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('[data-notification-id]')).toBeNull();
    expect(container.querySelector('[aria-label="Bildirimler"]')?.textContent).not.toContain('2');
  });

  it('reloads unread count when visibilityKey changes without remounting or refetching on unchanged renders', async () => {
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="true" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});

    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    expect(trigger.querySelector('.notification-center-badge')?.textContent).toBe('2');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(1);

    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="true" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('2');

    api.getUnreadNotificationCount.mockResolvedValue(0);
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="false" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});

    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Bildirimler"]')).toBe(trigger);
    expect(container.querySelector('.notification-center-badge')).toBeNull();
  });

  it('reloads the first page without closing when visibilityKey changes while the panel is open', async () => {
    const messageNotification = {
      ...notification,
      id: '99999999-9999-4999-8999-999999999999',
      kind: 'message.received' as const,
      title: 'Yeni mesaj',
      body: 'Ayşe yeni bir mesaj gönderdi.',
      entity: { type: 'conversation' as const, id: 'conv-1' },
    };
    api.listNotifications
      .mockResolvedValueOnce({ items: [notification, messageNotification], nextCursor: null })
      .mockResolvedValueOnce({ items: [notification], nextCursor: null });

    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="true" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});

    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).not.toBeNull();
    expect(api.listNotifications).toHaveBeenCalledTimes(1);

    api.getUnreadNotificationCount.mockResolvedValue(1);
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="false" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
  });

  it('does not trigger a duplicate unread fetch when identityKey and visibilityKey change together', async () => {
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="true" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(1);

    api.getUnreadNotificationCount.mockResolvedValue(0);
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-2:staff-2" visibilityKey="false" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => {});
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
  });

  it('reloads canonical data after a notifications realtime invalidation', async () => {
    const listeners = new Map<string, EventListener>();
    const eventSource: RealtimeEventSource = {
      addEventListener: (type, listener) => { listeners.set(type, listener); },
      removeEventListener: (type) => { listeners.delete(type); },
      close: () => {},
    };
    await act(async () => root.render(
      <MemoryRouter>
        <RealtimeProvider eventSourceFactory={() => eventSource}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </RealtimeProvider>
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    await act(async () => listeners.get('servora.change')!(new MessageEvent('servora.change', {
      data: JSON.stringify({
        id: '1', type: 'job.approved', entity: { type: 'job-card', id: 'job-1' },
        resourceKeys: ['notifications'], occurredAt: '2026-07-21T12:00:00.000Z',
      }),
    })));
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('does not mark-read or refresh notification APIs for push-subscription-changed recovery', async () => {
    const { createWebPushController } = await import('../src/web-push/WebPushController');
    const swListeners = new Set<(event: Event) => void>();
    const serviceWorkerTarget = {
      addEventListener: vi.fn((type: string, listener: EventListener) => {
        if (type === 'message') swListeners.add(listener as (event: Event) => void);
      }),
      removeEventListener: vi.fn((type: string, listener: EventListener) => {
        if (type === 'message') swListeners.delete(listener as (event: Event) => void);
      }),
    };
    const getStatus = vi.fn().mockResolvedValue({
      enabled: true,
      vapidPublicKey: 'AQID',
      renewalRequired: false,
      subscription: {
        id: 'sub-1',
        createdAt: '2026-07-22T10:00:00.000Z',
        fingerprint: 'a'.repeat(64),
      },
    });
    const controller = createWebPushController({
      api: {
        getStatus,
        createSubscription: vi.fn(),
        recoverSubscription: vi.fn().mockResolvedValue({ rebound: false }),
        reconcileMissingSubscription: vi.fn(),
        disableSubscription: vi.fn(),
      },
      browser: {
        capability: () => 'supported' as const,
        permission: () => 'granted' as const,
        isStandalone: () => true,
        requestPermission: vi.fn(),
        currentSubscription: vi.fn().mockResolvedValue({
          endpoint: 'https://fcm.googleapis.com/push/example',
          expirationTime: null,
          keys: { p256dh: 'p', auth: 'a' },
          unsubscribe: vi.fn().mockResolvedValue(true),
        }),
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
        fingerprint: vi.fn().mockResolvedValue('a'.repeat(64)),
      },
      target: window,
      serviceWorkerTarget,
    });

    await act(async () => root.render(
      <MemoryRouter>
        <WebPushProvider identityKey="org-1:staff-1" controller={controller}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </WebPushProvider>
      </MemoryRouter>,
    ));

    const listCallsBefore = api.listNotifications.mock.calls.length;
    const unreadBefore = api.getUnreadNotificationCount.mock.calls.length;
    const markBefore = api.markNotificationRead.mock.calls.length;
    const statusBefore = getStatus.mock.calls.length;

    await act(async () => {
      for (const listener of swListeners) {
        listener(new MessageEvent('message', { data: { type: 'push-subscription-changed' } }));
      }
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getStatus.mock.calls.length).toBeGreaterThan(statusBefore);
    expect(api.markNotificationRead).toHaveBeenCalledTimes(markBefore);
    expect(api.listNotifications).toHaveBeenCalledTimes(listCallsBefore);
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(unreadBefore);
  });

  it('uses the same guarded loaders for recovery, and loads the list only while open', async () => {
    vi.useFakeTimers();
    const source = new FakeEventSource();
    await act(async () => root.render(
      <MemoryRouter>
        <RealtimeProvider eventSourceFactory={() => source}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </RealtimeProvider>
      </MemoryRouter>,
    ));
    await act(async () => {
      source.emit('open');
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).not.toHaveBeenCalled();

    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    await act(async () => { source.emit('error'); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(3);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);

    await act(async () => { source.emit('open'); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(4);
    expect(api.listNotifications).toHaveBeenCalledTimes(3);
  });

  it('does not let an older list response overwrite a newer invalidation reload', async () => {
    let resolveFirst: ((page: { items: typeof notification[]; nextCursor: null }) => void) | undefined;
    let resolveSecond: ((page: { items: typeof notification[]; nextCursor: null }) => void) | undefined;
    api.listNotifications.mockReset()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    const source = new FakeEventSource();
    await act(async () => root.render(
      <MemoryRouter><RealtimeProvider eventSourceFactory={() => source}>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
      </RealtimeProvider></MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    await act(async () => source.emit('servora.change', JSON.stringify({
      id: '1', type: 'job.approved', entity: { type: 'job-card', id: 'job-1' },
      resourceKeys: ['notifications'], occurredAt: '2026-07-21T12:00:00.000Z',
    })));
    const newer = { ...notification, title: 'Yeni canonical kayıt' };
    await act(async () => resolveSecond!({ items: [newer], nextCursor: null }));
    await act(async () => resolveFirst!({ items: [notification], nextCursor: null }));
    expect(container.textContent).toContain('Yeni canonical kayıt');
    expect(container.textContent).not.toContain('Yeni iş atandı');
  });
});

describe('NotificationCenter N2 dismiss / clear', () => {
  let container: HTMLDivElement; let root: Root;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValue({ items: [notification], nextCursor: null });
    api.dismissNotification.mockResolvedValue(undefined);
    api.clearAllNotifications.mockResolvedValue(undefined);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  async function open() {
    await act(async () => root.render(
      <MemoryRouter><NotificationCenter identityKey="org-1:staff-1" mobile={false} /></MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
  }

  it('unread rows expose dismiss without marking read', async () => {
    await open();
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${notification.id}"]`,
    );
    expect(dismiss).not.toBeNull();
    await act(async () => dismiss!.click());
    expect(api.dismissNotification).toHaveBeenCalledTimes(1);
    expect(api.dismissNotification).toHaveBeenCalledWith(notification.id);
    expect(api.markNotificationRead).not.toHaveBeenCalled();
  });

  it('clear-all requires confirmation and cancel issues no request', async () => {
    await open();
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle');
    expect(trigger).not.toBeUndefined();
    await act(async () => trigger!.click());
    const cancel = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Vazgeç');
    expect(cancel).not.toBeUndefined();
    await act(async () => cancel!.click());
    expect(api.clearAllNotifications).not.toHaveBeenCalled();
  });

  it('confirmed clear-all calls the API and refreshes canonical state', async () => {
    api.listNotifications
      .mockResolvedValueOnce({ items: [notification], nextCursor: null })
      .mockResolvedValue({ items: [], nextCursor: null });
    await open();
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle');
    await act(async () => trigger!.click());
    const confirm = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((button) => button.textContent === 'Tümünü temizle');
    expect(confirm).not.toBeUndefined();
    await act(async () => confirm!.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Henüz bildiriminiz yok.');
  });

  it.each(['list', 'count', 'both'])('after clear retries only missing reads (%s) and preserves new notifications', async missing => {
    await open();
    const fresh = { ...notification, id: 'fresh' };
    api.listNotifications.mockResolvedValue({ items: [fresh], nextCursor: null });
    api.getUnreadNotificationCount.mockResolvedValue(3);
    if (missing !== 'count') api.listNotifications.mockRejectedValueOnce(new Error('offline'));
    if (missing !== 'list') api.getUnreadNotificationCount.mockRejectedValueOnce(new Error('offline'));
    const trigger = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Tümünü temizle')!;
    await act(async () => trigger.click());
    expect(container.textContent).toContain('operasyon kayıtları korunur');
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find(b => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());
    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');
    expect(trigger.disabled).toBe(true);
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).toBeNull();
    expect(!!container.querySelector('[data-notification-id="fresh"]')).toBe(missing === 'count');
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe(missing === 'list' ? '3' : undefined);
    const retry = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Bildirim bilgilerini yenile')!;
    await act(async () => retry.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(api.listNotifications).toHaveBeenCalledTimes(missing === 'count' ? 2 : 3);
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(missing === 'list' ? 2 : 3);
    expect(container.querySelector('[data-notification-id="fresh"]')).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('3');
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
  });

  it('header close is an X control without visible Kapat text', async () => {
    await open();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain('Kapat');
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Bildirimleri kapat"].drawer-close');
    expect(close).not.toBeNull();
    expect(close!.getAttribute('type')).toBe('button');
    expect(close!.querySelector('svg')).not.toBeNull();
  });

  it('keeps an unread row usable and surfaces the error when dismissal fails', async () => {
    api.dismissNotification.mockRejectedValueOnce(new Error('Ağ hatası'));
    await open();
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${notification.id}"]`,
    )!;
    await act(async () => dismiss.click());
    expect(api.dismissNotification).toHaveBeenCalledTimes(1);
    expect(api.markNotificationRead).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
    expect(container.textContent).toContain('Ağ hatası');
  });

  it('keeps rows usable and surfaces the error when clear-all fails', async () => {
    api.clearAllNotifications.mockRejectedValueOnce(new Error('Sunucu hatası'));
    await open();
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => trigger.click());
    const confirm = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
    expect(container.textContent).toContain('Sunucu hatası');
  });

  it('keeps clear-read working independently alongside clear-all', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'İş tamamlandı',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    api.listNotifications.mockResolvedValue({ items: [notification, readNotification], nextCursor: null });
    api.clearReadNotifications.mockResolvedValue(undefined);
    await open();
    const clear = container.querySelector<HTMLButtonElement>('[data-clear-read]')!;
    expect(clear.textContent).toBe('Okunanları temizle');
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle');
    expect(trigger).not.toBeUndefined();
    await act(async () => clear.click());
    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);
    expect(api.clearAllNotifications).not.toHaveBeenCalled();
  });

  it('closes with Escape and restores trigger focus after the X control change', async () => {
    await open();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    trigger.focus();
    await act(async () => trigger.click());
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Bildirimleri kapat');
    await act(async () => dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps the clear receipt across a failed retry and reconciles once retry succeeds without a second clear', async () => {
    await open();
    const fresh = { ...notification, id: 'fresh-after-retry', title: 'Yeni gelen bildirim' };
    api.listNotifications
      .mockRejectedValueOnce(new Error('503 geçici'))
      .mockRejectedValueOnce(new Error('503 hala devam'))
      .mockResolvedValue({ items: [fresh], nextCursor: null });
    api.getUnreadNotificationCount
      .mockRejectedValueOnce(new Error('503 geçici'))
      .mockRejectedValueOnce(new Error('503 hala devam'))
      .mockResolvedValue(2);

    const trigger = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => trigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());

    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');
    expect(container.querySelector('.notification-center-badge')).toBeNull();
    expect(trigger.disabled).toBe(true);

    const retryFirst = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Bildirim bilgilerini yenile')!;
    await act(async () => retryFirst.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');
    expect(container.querySelector('.notification-center-badge')).toBeNull();
    expect(trigger.disabled).toBe(true);

    const retrySecond = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Bildirim bilgilerini yenile')!;
    await act(async () => retrySecond.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
    expect(container.querySelector('[data-notification-id="fresh-after-retry"]')).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('2');
  });

  it('preserves unread notifications through clear-read including a post-clear read failure and retry', async () => {
    const readNotification = {
      ...notification,
      id: '33333333-3333-4333-8333-333333333333',
      title: 'Okunmuş bildirim',
      readAt: '2026-07-21T11:00:00.000Z',
    };
    api.getUnreadNotificationCount.mockResolvedValueOnce(1);
    api.listNotifications.mockResolvedValueOnce({ items: [notification, readNotification], nextCursor: null });
    api.clearReadNotifications.mockResolvedValue(undefined);
    await open();

    api.listNotifications
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ items: [notification], nextCursor: null });
    api.getUnreadNotificationCount.mockResolvedValue(1);

    const clearReadBtn = container.querySelector<HTMLButtonElement>('[data-clear-read]')!;
    await act(async () => clearReadBtn.click());
    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);
    expect(api.clearAllNotifications).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Okunan bildirimler temizlendi.');
    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');
    expect(clearReadBtn.disabled).toBe(true);
    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).toBeNull();

    const retry = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Bildirim bilgilerini yenile')!;
    await act(async () => retry.click());
    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${readNotification.id}"]`)).toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
  });

  it('ignores late clear and read responses after identityKey or visibilityKey changes', async () => {
    let resolveClear: (() => void) | undefined;
    let resolveOldList: ((page: { items: typeof notification[]; nextCursor: null }) => void) | undefined;
    api.clearAllNotifications.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveClear = resolve; }));
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:user-a" visibilityKey="messaging:true" mobile={false} />
      </MemoryRouter>,
    ));
    const triggerA = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => triggerA.click());
    const clearTrigger = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => { confirm.click(); });

    const userBItem = { ...notification, id: 'user-b-item', title: 'B kullanıcısı bildirimi' };
    api.getUnreadNotificationCount.mockResolvedValue(4);
    api.listNotifications
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldList = resolve; }))
      .mockResolvedValue({ items: [userBItem], nextCursor: null });

    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-2:user-b" visibilityKey="messaging:true" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => resolveClear!());
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('4');

    const triggerB = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => triggerB.click());
    // Change visibility scope before the first user-b list response resolves.
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-2:user-b" visibilityKey="messaging:false" mobile={false} />
      </MemoryRouter>,
    ));
    await act(async () => resolveOldList!({ items: [notification], nextCursor: null }));
    expect(container.querySelector('[data-notification-id="user-b-item"]')).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).toBeNull();
  });

  it('reconciles a post-clear failed read on panel reopen and on realtime invalidation without a second clear', async () => {
    const source = new FakeEventSource();
    await act(async () => root.render(
      <MemoryRouter>
        <RealtimeProvider eventSourceFactory={() => source}>
          <NotificationCenter identityKey="org-1:staff-1" mobile={false} />
        </RealtimeProvider>
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());

    api.listNotifications.mockRejectedValueOnce(new Error('offline'));
    api.getUnreadNotificationCount.mockRejectedValueOnce(new Error('offline'));

    const clearTrigger = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());
    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');

    // Close and reopen while list succeeds and count still fails: reopen recovers list and keeps count receipt.
    const closeBtn = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimleri kapat"]')!;
    await act(async () => closeBtn.click());
    const fresh = { ...notification, id: 'after-reopen', title: 'Panel yeniden açılınca geldi' };
    api.listNotifications.mockResolvedValue({ items: [fresh], nextCursor: null });
    api.getUnreadNotificationCount.mockRejectedValueOnce(new Error('count still offline')).mockResolvedValue(2);
    await act(async () => trigger.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-notification-id="after-reopen"]')).not.toBeNull();
    expect(container.textContent).toContain('Tekrar temizlemeniz gerekmiyor');

    // Realtime invalidation reconciles the remaining count without a second clear.
    await act(async () => source.emit('servora.change', JSON.stringify({
      id: '1', type: 'job.approved', entity: { type: 'job-card', id: 'job-1' },
      resourceKeys: ['notifications'], occurredAt: '2026-07-21T12:05:00.000Z',
    })));
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('2');
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
  });

  it('follows P-07 session revalidation on 401 after clear without repeating clearAll', async () => {
    const revalidate = vi.fn();
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} onRevalidate={revalidate} />
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());

    api.listNotifications.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Oturum sona erdi.'));
    api.getUnreadNotificationCount.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Oturum sona erdi.'));

    const clearTrigger = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());

    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Oturum doğrulanamadı');
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).toBeNull();
    expect(container.querySelector('.notification-center-badge')).toBeNull();
    expect(clearTrigger.disabled).toBe(true);

    // Retry from SessionReadError performs reads only, never a second clearAll.
    api.listNotifications.mockResolvedValue({ items: [], nextCursor: null });
    api.getUnreadNotificationCount.mockResolvedValue(0);
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tekrar dene')!;
    await act(async () => retryBtn.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Henüz bildiriminiz yok.');
  });

  it('clears protected items and badge on 403 and renders P-07 forbidden state', async () => {
    await open();
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');

    api.listNotifications.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Yetki yok.'));
    api.getUnreadNotificationCount.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Yetki yok.'));

    const clearTrigger = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());

    expect(container.textContent).toContain('Bildirimlere erişim yetkiniz yok');
    expect(container.querySelector(`[data-notification-id="${notification.id}"]`)).toBeNull();
    expect(container.querySelector('.notification-center-badge')).toBeNull();
    expect(clearTrigger.disabled).toBe(true);
    expect(Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Tekrar dene')).toBeUndefined();
  });

  it('mounts Popconfirm inside the panel, focuses cancel safely, and Escape closes only the Popconfirm before the panel', async () => {
    await open();
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const clearTrigger = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());

    const popconfirm = dialog.querySelector<HTMLElement>('.ant-popconfirm');
    expect(popconfirm).not.toBeNull();
    const cancelBtn = Array.from(popconfirm!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Vazgeç')!;
    expect(document.activeElement).toBe(cancelBtn);

    // First Escape closes only the Popconfirm and restores focus to the trigger; panel remains open.
    await act(async () => {
      cancelBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(clearTrigger);
    expect(api.clearAllNotifications).not.toHaveBeenCalled();

    // Second Escape closes the notification panel and restores focus to the bell trigger.
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps focus inside the panel when clear-all fails and triggers onRevalidate on 401 while in settings view', async () => {
    const revalidate = vi.fn();
    api.clearAllNotifications.mockRejectedValueOnce(new Error('503 geçici'));
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" mobile={false} onRevalidate={revalidate} />
      </MemoryRouter>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const clearTrigger = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((b) => b.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Switch to settings view and simulate a background 401 via realtime invalidation.
    const settingsBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Kurulum ve cihaz bildirimleri')!;
    await act(async () => settingsBtn.click());
    api.getUnreadNotificationCount.mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Oturum sona erdi.'));
    await act(async () => root.render(
      <MemoryRouter>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey="messaging:false" mobile={false} onRevalidate={revalidate} />
      </MemoryRouter>,
    ));
    expect(revalidate).toHaveBeenCalledTimes(1);
  });
});

describe('NotificationCenter visibility scope invalidation (P2-1 / P2-2)', () => {
  let container: HTMLDivElement; let root: Root;
  const messageNotification = {
    ...notification,
    id: '99999999-9999-4999-8999-999999999999',
    kind: 'message.received' as const,
    title: 'Yeni mesaj',
    body: 'Ayşe yeni bir mesaj gönderdi.',
    entity: { type: 'conversation' as const, id: 'conv-1' },
  };
  const jobNotification = {
    ...notification,
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Yeni iş atandı',
  };

  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    api.getUnreadNotificationCount.mockResolvedValue(2);
    api.listNotifications.mockResolvedValue({ items: [jobNotification, messageNotification], nextCursor: null });
    api.markNotificationRead.mockResolvedValue({ ...messageNotification, readAt: '2026-07-21T11:00:00.000Z' });
    api.dismissNotification.mockResolvedValue(undefined);
    api.clearAllNotifications.mockResolvedValue(undefined);
    api.clearReadNotifications.mockResolvedValue(undefined);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    document.body.innerHTML = '';
  });

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }

  async function renderTree(visibilityKey: string, initialEntry = '/jobs') {
    await act(async () => root.render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <NotificationCenter identityKey="org-1:staff-1" visibilityKey={visibilityKey} mobile={false} />
        <LocationProbe />
      </MemoryRouter>,
    ));
  }

  async function openPanel() {
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Bildirimler"]')!;
    await act(async () => trigger.click());
  }

  it('P2-1: the first committed DOM after visibilityKey changes drops the old list, badge, error, and actions', async () => {
    const commits: Array<{
      oldItem: boolean; badge: string | null; oldError: boolean; oldReceipt: boolean;
      emptyText: boolean; loadingText: boolean; popconfirm: boolean; dialogOpen: boolean;
    }> = [];
    let recording = false;
    const snapshot = () => ({
      oldItem: container.querySelector(`[data-notification-id="${messageNotification.id}"]`) !== null,
      badge: container.querySelector('.notification-center-badge')?.textContent ?? null,
      oldError: container.textContent?.includes('Bildirim silinemedi.') ?? false,
      oldReceipt: container.textContent?.includes('temizlendi.') ?? false,
      emptyText: container.textContent?.includes('Henüz bildiriminiz yok.') ?? false,
      loadingText: container.textContent?.includes('Bildirimler yükleniyor…') ?? false,
      popconfirm: container.querySelector('.ant-popconfirm') !== null,
      dialogOpen: container.querySelector('[role="dialog"]') !== null,
    });
    const renderWithProfiler = async (visibilityKey: string) => {
      await act(async () => root.render(
        <MemoryRouter>
          <Profiler id="notification-center" onRender={() => { if (recording) commits.push(snapshot()); }}>
            <NotificationCenter identityKey="org-1:staff-1" visibilityKey={visibilityKey} mobile={false} />
          </Profiler>
        </MemoryRouter>,
      ));
    };

    api.dismissNotification.mockRejectedValueOnce(new Error('Bildirim silinemedi.'));
    await renderWithProfiler('messaging:true');
    await openPanel();
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('2');

    // Leave an old-scope action error and an open Popconfirm in the panel as well.
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${messageNotification.id}"]`,
    )!;
    await act(async () => dismiss.click());
    expect(container.textContent).toContain('Bildirim silinemedi.');
    const clearTrigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    expect(container.querySelector('.ant-popconfirm')).not.toBeNull();

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    recording = true;
    await renderWithProfiler('messaging:false');
    recording = false;

    expect(commits.length).toBeGreaterThan(0);
    expect(commits[0]).toEqual({
      oldItem: false,
      badge: null,
      oldError: false,
      oldReceipt: false,
      emptyText: false,
      loadingText: true,
      popconfirm: false,
      dialogOpen: true,
    });
    expect(commits.every((commit) => !commit.oldItem)).toBe(true);

    const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.textContent).not.toContain('Bildirim silinemedi.');
    expect(container.textContent).not.toContain('Bildirimler yükleniyor…');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('P2-2: a delayed successful activation from the old visibility scope does not navigate or reload the new scope', async () => {
    const pendingMark = deferred<typeof messageNotification & { readAt: string }>();
    api.markNotificationRead.mockImplementationOnce(() => pendingMark.promise);
    await renderTree('messaging:true');
    await openPanel();
    const action = container.querySelector<HTMLButtonElement>(`[data-notification-id="${messageNotification.id}"]`)!;
    await act(async () => action.click());
    expect(api.markNotificationRead).toHaveBeenCalledWith(messageNotification.id);

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('[data-location]')?.textContent).toBe('/jobs');

    await act(async () => pendingMark.resolve({ ...messageNotification, readAt: '2026-07-21T11:00:00.000Z' }));
    await act(async () => {});
    expect(container.querySelector('[data-location]')?.textContent).toBe('/jobs');
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).toBeNull();
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>(`[data-notification-id="${jobNotification.id}"]`)!.disabled).toBe(false);
    expect(container.textContent).not.toContain('Bildirim açılamadı');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['generic failure', () => new Error('geçici hata')],
    ['401', () => new ApiError(401, 'UNAUTHORIZED', 'Oturum sona erdi.')],
    ['403', () => new ApiError(403, 'FORBIDDEN', 'Yetki yok.')],
  ])('P2-2: a delayed failed activation (%s) from the old scope leaves the new scope intact', async (_label, makeError) => {
    const pendingMark = deferred<never>();
    api.markNotificationRead.mockImplementationOnce(() => pendingMark.promise);
    const revalidate = vi.fn();
    const renderWithRevalidate = async (visibilityKey: string) => {
      await act(async () => root.render(
        <MemoryRouter initialEntries={['/jobs']}>
          <NotificationCenter
            identityKey="org-1:staff-1"
            visibilityKey={visibilityKey}
            mobile={false}
            onRevalidate={revalidate}
          />
          <LocationProbe />
        </MemoryRouter>,
      ));
    };
    await renderWithRevalidate('messaging:true');
    await openPanel();
    const action = container.querySelector<HTMLButtonElement>(`[data-notification-id="${messageNotification.id}"]`)!;
    await act(async () => action.click());

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderWithRevalidate('messaging:false');
    await act(async () => pendingMark.reject(makeError()));
    await act(async () => {});

    expect(container.textContent).not.toContain('Bildirim açılamadı');
    expect(container.textContent).not.toContain('geçici hata');
    expect(container.textContent).not.toContain('Oturum doğrulanamadı');
    expect(container.textContent).not.toContain('Bildirimlere erişim yetkiniz yok');
    expect(revalidate).not.toHaveBeenCalled();
    expect(container.querySelector('[data-location]')?.textContent).toBe('/jobs');
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector<HTMLButtonElement>(`[data-notification-id="${jobNotification.id}"]`)!.disabled).toBe(false);
    expect(container.querySelector(`[data-notification-id="${messageNotification.id}"]`)).toBeNull();
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('P2-2: a delayed successful dismiss from the old scope neither reloads nor removes items in the new scope', async () => {
    const pendingDismiss = deferred<void>();
    api.dismissNotification.mockImplementationOnce(() => pendingDismiss.promise);
    await renderTree('messaging:true');
    await openPanel();
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${messageNotification.id}"]`,
    )!;
    await act(async () => dismiss.click());
    expect(api.dismissNotification).toHaveBeenCalledWith(messageNotification.id);

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    await act(async () => pendingDismiss.resolve());
    await act(async () => {});

    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.textContent).not.toContain('Bildirim temizlenemedi');
    expect(container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${jobNotification.id}"]`,
    )!.disabled).toBe(false);
  });

  it('P2-2: a delayed failed dismiss from the old scope shows no stale error in the new scope', async () => {
    const pendingDismiss = deferred<void>();
    api.dismissNotification.mockImplementationOnce(() => pendingDismiss.promise);
    await renderTree('messaging:true');
    await openPanel();
    const dismiss = container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${messageNotification.id}"]`,
    )!;
    await act(async () => dismiss.click());

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    await act(async () => pendingDismiss.reject(new Error('Bildirim silinemedi.')));
    await act(async () => {});

    expect(container.textContent).not.toContain('Bildirim silinemedi.');
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(container.querySelector<HTMLButtonElement>(
      `[data-dismiss-notification-id="${jobNotification.id}"]`,
    )!.disabled).toBe(false);
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('P2-2: a delayed successful bulk clear from the old scope does not clear or stamp a receipt on the new scope', async () => {
    const pendingClear = deferred<void>();
    api.clearAllNotifications.mockImplementationOnce(() => pendingClear.promise);
    await renderTree('messaging:true');
    await openPanel();
    const clearTrigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());
    expect(api.clearAllNotifications).toHaveBeenCalledTimes(1);

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    await act(async () => pendingClear.resolve());
    await act(async () => {});

    expect(container.textContent).not.toContain('Bildirimler temizlendi.');
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
    const freshClearTrigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    expect(freshClearTrigger.disabled).toBe(false);
  });

  it('P2-2: a delayed failed bulk clear from the old scope shows no stale error in the new scope', async () => {
    const pendingClear = deferred<void>();
    api.clearAllNotifications.mockImplementationOnce(() => pendingClear.promise);
    await renderTree('messaging:true');
    await openPanel();
    const clearTrigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => clearTrigger.click());
    const confirm = Array.from(container.querySelectorAll<HTMLButtonElement>('.ant-popconfirm button'))
      .find((button) => button.textContent === 'Tümünü temizle')!;
    await act(async () => confirm.click());

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    await act(async () => pendingClear.reject(new Error('Temizleme başarısız.')));
    await act(async () => {});

    expect(container.textContent).not.toContain('Temizleme başarısız.');
    expect(container.textContent).not.toContain('Bildirimler temizlenemedi');
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('P2-2: a delayed successful clear-read from the old scope does not stamp a receipt on the new scope', async () => {
    const readJobNotification = { ...jobNotification, readAt: '2026-07-21T10:30:00.000Z' };
    api.listNotifications.mockResolvedValueOnce({ items: [readJobNotification, messageNotification], nextCursor: null });
    const pendingClearRead = deferred<void>();
    api.clearReadNotifications.mockImplementationOnce(() => pendingClearRead.promise);
    await renderTree('messaging:true');
    await openPanel();
    const clearReadTrigger = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Okunanları temizle')!;
    expect(clearReadTrigger.disabled).toBe(false);
    await act(async () => clearReadTrigger.click());
    expect(api.clearReadNotifications).toHaveBeenCalledTimes(1);

    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValueOnce({ items: [jobNotification], nextCursor: null });
    await renderTree('messaging:false');
    await act(async () => pendingClearRead.resolve());
    await act(async () => {});

    expect(container.textContent).not.toContain('Okunan bildirimler temizlendi.');
    expect(container.textContent).not.toContain('Tekrar temizlemeniz gerekmiyor');
    expect(container.querySelector(`[data-notification-id="${jobNotification.id}"]`)).not.toBeNull();
    expect(container.querySelector('.notification-center-badge')?.textContent).toBe('1');
    expect(api.getUnreadNotificationCount).toHaveBeenCalledTimes(2);
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it('renders PM/V3 outcome review notifications from current main and opens the job card', async () => {
    const requested = {
      ...notification,
      id: 'outcome-requested',
      kind: 'job.outcome_review_requested' as const,
      title: 'Görüşme sonucunuz bekleniyor',
      body: 'Yöneticiniz görüşme sonucunu bildirmenizi istiyor.',
    };
    const answered = {
      ...notification,
      id: 'outcome-answered',
      kind: 'job.outcome_review_answered' as const,
      title: 'Görüşme yanıtı geldi',
      body: 'Görüşme için personelin yanıtını inceleyip karar verin.',
      readAt: '2026-07-21T11:30:00.000Z',
    };
    api.getUnreadNotificationCount.mockResolvedValue(1);
    api.listNotifications.mockResolvedValue({ items: [requested, answered], nextCursor: null });
    api.markNotificationRead.mockResolvedValue({ ...requested, readAt: '2026-07-21T12:00:00.000Z' });
    await renderTree('messaging:true');
    await openPanel();

    const requestedButton = container.querySelector<HTMLButtonElement>('[data-notification-id="outcome-requested"]')!;
    const answeredButton = container.querySelector<HTMLButtonElement>('[data-notification-id="outcome-answered"]')!;
    expect(requestedButton.textContent).toContain('Görüşme sonucunuz bekleniyor');
    expect(requestedButton.textContent).toContain('Yöneticiniz görüşme sonucunu bildirmenizi istiyor.');
    expect(requestedButton.textContent).toContain('Okunmadı');
    expect(answeredButton.textContent).toContain('Görüşme yanıtı geldi');
    expect(answeredButton.textContent).toContain('Okundu');

    await act(async () => requestedButton.click());
    expect(api.markNotificationRead).toHaveBeenCalledWith('outcome-requested');
    expect(container.querySelector('[data-location]')?.textContent).toBe(`/jobs/${notification.entity.id}`);
  });
});
