/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import {
  ApplicationSettingsPage,
  ProfileSettingsPage,
  SettingsLandingPage,
  SecuritySettingsPage,
} from '../src/settings/SettingsPages';
import type { WebPushSnapshot } from '../src/web-push/WebPushController';
import type { CurrentUser } from '../src/services/api';
import {
  InstallOpportunityProvider,
  type InstallOpportunityController,
  type InstallOpportunitySnapshot,
} from '../src/install/InstallOpportunity';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Retired managed-demo URL, assembled so no retired demo identifier remains in source.
const RETIRED_DEMO_URL = '/settings/data-management/demo-data';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

const user: CurrentUser = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe Yılmaz',
  email: 'ayse@example.com', role: 'STAFF', mustChangePassword: false,
  isActive: true, version: 1, avatarVersion: null,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const backupAdmin: CurrentUser = {
  ...user,
  role: 'ADMIN',
  capabilities: { ...user.capabilities, backup: true },
};

async function render(element: React.ReactNode) {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<MemoryRouter>{element}</MemoryRouter>));
  const html = container.innerHTML;
  await act(async () => root.unmount());
  return html;
}

function fakeInstallController(snapshot: Partial<InstallOpportunitySnapshot>): InstallOpportunityController {
  const state: InstallOpportunitySnapshot = {
    canPrompt: false,
    installed: false,
    outcome: null,
    appleCandidate: false,
    guidanceDismissed: false,
    shouldOfferAppleGuidance: false,
    ...snapshot,
  };
  return {
    start: () => {},
    stop: () => {},
    subscribe: () => () => {},
    getSnapshot: () => state,
    prompt: async () => {},
    dismissGuidance: () => {},
    resetGuidance: () => {},
  };
}

async function renderApplicationPage(snapshot: Partial<InstallOpportunitySnapshot>) {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(
    <MemoryRouter>
      <InstallOpportunityProvider controller={fakeInstallController(snapshot)}>
        <ApplicationSettingsPage />
      </InstallOpportunityProvider>
    </MemoryRouter>,
  ));
  const html = container.innerHTML;
  await act(async () => root.unmount());
  return html;
}

function statefulInstallController(initial: Partial<InstallOpportunitySnapshot>): InstallOpportunityController {
  const defaults: InstallOpportunitySnapshot = {
    canPrompt: false, installed: false, outcome: null,
    appleCandidate: false, guidanceDismissed: false, shouldOfferAppleGuidance: false,
  };
  let state: InstallOpportunitySnapshot = { ...defaults, ...initial };
  const listeners = new Set<() => void>();
  return {
    start: () => {}, stop: () => {},
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => state,
    prompt: async () => {},
    dismissGuidance: () => {},
    resetGuidance: () => {
      state = { ...state, guidanceDismissed: false, shouldOfferAppleGuidance: true };
      listeners.forEach((listener) => listener());
    },
  };
}

function countStepLists(html: string) {
  return (html.match(/apple-install-guidance-steps/g) ?? []).length;
}

describe('settings pages', () => {
  it('keeps settings navigation bounded to profile, security, notifications and application', async () => {
    const html = await render(<SettingsLandingPage />);
    expect(html).toContain('/settings/profile');
    expect(html).toContain('/settings/security');
    expect(html).toContain('/settings/notifications');
    expect(html).toContain('/settings/application');
    expect(html).not.toContain('Takvim');
    expect(html).not.toContain('Mesaj');
  });

  it('renders settings landing with OperationalCard inside the card grid', async () => {
    const html = await render(<SettingsLandingPage />);
    expect(html).toContain('servora-operational-card');
    expect(html).toContain('settings-card-link');
    expect(html).toContain('Profil');
    expect(html).toContain('Güvenlik');
    expect(html).toContain('Bildirimler');
    expect(html).toContain('Uygulama');
  });

  it('gives every landing card a level-2 heading title above its plain description', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(<MemoryRouter><SettingsLandingPage user={backupAdmin} /></MemoryRouter>));
    const links = [...container.querySelectorAll('.settings-card-grid .settings-card-link')];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const heading = link.querySelector('.servora-operational-card__title > h2.settings-card-title');
      expect(heading?.textContent).toBeTruthy();
      const description = link.querySelector('small');
      expect(description).not.toBeNull();
      expect(heading!.compareDocumentPosition(description!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await act(async () => root.unmount());
  });

  it('sizes landing card titles in rem and keeps descriptions at regular weight', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
    const titleRule = css.match(/\.data-management-card-title,\s*\.settings-card-title\s*\{([^}]*)\}/);
    expect(titleRule?.[1]).toContain('font-size: 1rem');
    const descriptionRule = css.match(/\.settings-card-grid small\s*\{([^}]*)\}/);
    expect(descriptionRule?.[1]).toContain('font-size: 0.9rem');
    expect(descriptionRule?.[1]).toContain('font-weight: 400');
  });

  it('shows the admin-only Backup & Recovery entry only when the capability is enabled', async () => {
    const hidden = await render(<SettingsLandingPage user={user} />);
    expect(hidden).not.toContain('/settings/data-management/backup-recovery');
    const visible = await render(<SettingsLandingPage user={backupAdmin} />);
    expect(visible).toContain('/settings/data-management/backup-recovery');
    expect(visible).toContain('Yedekleme ve Kurtarma');
  });

  it('never shows a Demo Data entry on the settings landing', async () => {
    const manager = { ...user, role: 'MANAGER' as const };
    const admin = { ...user, role: 'ADMIN' as const };

    const staffHtml = await render(<SettingsLandingPage user={user} />);
    const managerHtml = await render(<SettingsLandingPage user={manager} />);
    const adminHtml = await render(<SettingsLandingPage user={admin} />);

    for (const html of [staffHtml, managerHtml, adminHtml]) {
      expect(html).not.toContain(RETIRED_DEMO_URL);
      expect(html).not.toContain('Demo verileri');
    }
    expect(adminHtml).toContain('/settings/data-management');
  });

  it('suppresses only the landing route duplicate while keeping nested headings visible', async () => {
    const landing = await render(<SettingsLandingPage />);
    expect(landing).toContain('page-header-title');
    expect(landing).toContain('>Ayarlar</h1>');

    const profile = await render(<ProfileSettingsPage user={user} />);
    expect(profile).toContain('page-header-title');
    expect(profile).toContain('>Profil</h1>');

    const application = await renderApplicationPage({});
    expect(application).toContain('page-header-title');
    expect(application).toContain('>Uygulama</h1>');
  });

  it('shows profile data as read-only facts', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    expect(html).toContain('Ayşe Yılmaz');
    expect(html).toContain('ayse@example.com');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const inputs = Array.from(doc.querySelectorAll('input'));
    expect(inputs.every((input) => input.getAttribute('type') === 'file')).toBe(true);
  });

  it('renders UserAvatar in profile page', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    expect(html).toContain('servora-user-avatar');
    expect(html).toContain('AY');
  });

  it('renders RecordDescriptions in profile page', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    expect(html).toContain('servora-record-descriptions');
    expect(html).toContain('E-posta');
    expect(html).toContain('Rol');
  });

  it('renders canonical user-facing role labels in profile page', async () => {
    const admin = { ...user, role: 'ADMIN' as const };
    const manager = { ...user, role: 'MANAGER' as const };
    const staff = { ...user, role: 'STAFF' as const };
    expect(await render(<ProfileSettingsPage user={admin} />)).toContain('Sistem yöneticisi');
    expect(await render(<ProfileSettingsPage user={manager} />)).toContain('Yönetici');
    expect(await render(<ProfileSettingsPage user={staff} />)).toContain('Personel');
    expect(await render(<ProfileSettingsPage user={manager} />)).not.toContain('Müdür');
    expect(await render(<ProfileSettingsPage user={admin} />)).not.toContain('>Yönetici<');
  });

  it('renders named route navigation with aria-current in profile page', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nav = doc.querySelector('nav[aria-label="Ayar bölümleri"]');
    expect(nav).not.toBeNull();
    expect(nav!.querySelector('[role="tab"]')).toBeNull();
    expect(nav!.querySelector('[role="tablist"]')).toBeNull();
    const links = Array.from(nav!.querySelectorAll('a'));
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/settings/profile',
      '/settings/security',
      '/settings/notifications',
      '/settings/application',
    ]);
    expect(links.find((link) => link.getAttribute('aria-current') === 'page')?.getAttribute('href'))
      .toBe('/settings/profile');
    expect(html).not.toContain('servora-ant-tabs');
  });

  it('renders OperationalCard wrapper in profile page', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    expect(html).toContain('servora-operational-card');
    expect(html).toContain('Profil bilgileri');
  });

  it('renders admin-managed profile hint', async () => {
    const html = await render(<ProfileSettingsPage user={user} />);
    expect(html).toContain('Ad, e-posta ve rol bilgileriniz kuruluş yöneticiniz tarafından yönetilir. Profil fotoğrafınızı kendiniz değiştirebilirsiniz.');
  });

  it('shows the unsupported application state without install actions', async () => {
    const html = await renderApplicationPage({});
    expect(html).toContain('Tarayıcı');
    expect(html).toContain('Bu tarayıcıda kurulum yönlendirmesi yok');
    expect(html).toContain('Dünya Dental');
    expect(html).toContain('İşler');
    expect(html).not.toContain('Uygulamayı yükle');
    expect(html).toContain('Bu tarayıcıda otomatik kurulum yönlendirmesi sunulmuyor.');
  });

  it('shows the bounded application about area without Servora-Med references', async () => {
    const html = await renderApplicationPage({});
    expect(html).toContain('>Uygulama</h1>');
    expect(html).toContain('Uygulama hakkında');
    expect(html).toContain('Dünya Dental');
    expect(html).not.toContain('Servora-Med');
    expect(html).not.toContain('Altyapı / Teknik ürün');
    expect(html).toContain('settings-panel');
  });

  it('offers the Chromium install action only when a prompt is available', async () => {
    const html = await renderApplicationPage({ canPrompt: true });
    expect(html).toContain('Tarayıcının kurulum düğmesi');
    expect(html).toContain('Kurulum yöntemi');
    expect(html).toContain('Uygulamayı yükle');
    expect(html).not.toContain('Kurulum yönergelerini tekrar göster');
  });

  it('keeps the Apple install steps out of the Chromium prompt state', async () => {
    const html = await renderApplicationPage({ canPrompt: true, appleCandidate: true });
    expect(html).toContain('Uygulamayı yükle');
    expect(html).not.toContain('Ana Ekrana Ekle');
    expect(countStepLists(html)).toBe(0);
  });

  it('shows the Apple install steps when guidance applies', async () => {
    const html = await renderApplicationPage({ appleCandidate: true, shouldOfferAppleGuidance: true });
    expect(html).toContain('Apple kurulum yönergesi');
    expect(html).toContain('Ana Ekrana Ekle');
    expect(html).toContain('Web Uygulaması Olarak Aç');
    expect(html).toContain('Ekle\'ye dokunun');
  });

  it('keeps a single copy of the Apple steps on the application settings route without the global card', async () => {
    const html = await renderApplicationPage({ appleCandidate: true, shouldOfferAppleGuidance: true });
    expect(countStepLists(html)).toBe(1);
    expect(html).not.toContain('data-install-guidance="true"');
  });

  it('offers to reopen dismissed Apple guidance', async () => {
    const html = await renderApplicationPage({ appleCandidate: true, guidanceDismissed: true });
    expect(html).toContain('Kurulum yönergelerini tekrar göster');
    expect(html).not.toContain('Ana Ekrana Ekle');
    expect(countStepLists(html)).toBe(0);
  });

  it('reopens the inline Apple guidance from the dismissed state in a single copy', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(
      <MemoryRouter>
        <InstallOpportunityProvider controller={statefulInstallController({ appleCandidate: true, guidanceDismissed: true })}>
          <ApplicationSettingsPage />
        </InstallOpportunityProvider>
      </MemoryRouter>,
    ));
    expect(container.textContent).toContain('Kurulum yönergelerini tekrar göster');
    expect(container.textContent).not.toContain('Ana Ekrana Ekle');
    const reopen = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kurulum yönergelerini tekrar göster');
    expect(reopen).not.toBeUndefined();
    await act(async () => reopen!.click());
    expect(container.textContent).toContain('Ana Ekrana Ekle');
    expect(container.textContent).not.toContain('Kurulum yönergelerini tekrar göster');
    expect(container.querySelectorAll('.apple-install-guidance-steps')).toHaveLength(1);
    await act(async () => root.unmount());
  });

  it('reports the installed standalone state', async () => {
    const html = await renderApplicationPage({ installed: true, appleCandidate: true });
    expect(html).toContain('Ana Ekran uygulaması olarak çalışıyor');
    expect(html).toContain('Ana Ekran uygulaması');
    expect(html).not.toContain('Uygulamayı yükle');
    expect(html).not.toContain('Ana Ekrana Ekle');
    expect(countStepLists(html)).toBe(0);
  });

  it('keeps the Uygulama tab in the settings tabs', async () => {
    const html = await renderApplicationPage({});
    expect(html).toContain('/settings/profile');
    expect(html).toContain('/settings/security');
    expect(html).toContain('/settings/notifications');
    expect(html).toContain('/settings/application');
  });
  async function renderNotificationSettings(
    snapshot: WebPushSnapshot,
    handlers: {
      enable?: () => Promise<void>;
      disable?: () => Promise<void>;
      recover?: () => Promise<void>;
    } = {},
  ) {
    const { NotificationSettingsPage } = await import('../src/settings/SettingsPages');
    const { WebPushProvider } = await import('../src/web-push/WebPushProvider');
    const controller = {
      start: async () => {},
      stop: () => {},
      setIdentity: async () => {},
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
      enable: handlers.enable ?? (async () => {}),
      disable: handlers.disable ?? (async () => {}),
      recover: handlers.recover ?? (async () => {}),
    };
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(
      <MemoryRouter>
        <WebPushProvider identityKey="org-1:staff-1" controller={controller}>
          <NotificationSettingsPage />
        </WebPushProvider>
      </MemoryRouter>,
    ));
    return { container, root };
  }

  async function cleanupNotificationSettings(container: HTMLDivElement, root: ReturnType<typeof createRoot>) {
    await act(async () => root.unmount());
    container.remove();
  }

  const subscribedStatus = {
    enabled: true, vapidPublicKey: 'AQID', renewalRequired: false,
    subscription: { id: 's1', createdAt: '2026-07-22T10:00:00.000Z', fingerprint: 'a'.repeat(64) },
  };

  it('shows notification settings loading with no false status or actions', async () => {
    for (const snapshot of [
      {
        enabled: null, status: null, capability: 'supported', permission: 'default',
        guidance: 'none', pending: null, error: '',
      },
      {
        enabled: true, checking: true, status: subscribedStatus,
        capability: 'supported', permission: 'granted', guidance: 'none', pending: null, error: '',
      },
    ] as const) {
      const { container, root } = await renderNotificationSettings(snapshot);
      expect(container.textContent).toContain('Cihaz bildirimleri');
      expect(container.textContent).toContain('Bu cihaz');
      expect(container.querySelector('.notification-device-push [role="status"]')?.textContent)
        .toContain('Cihaz bildirimi durumu yükleniyor…');
      expect(container.textContent).not.toContain('Açık');
      expect(container.textContent).not.toContain('Kapalı');
      expect(container.querySelectorAll('.notification-device-push-action')).toHaveLength(0);
      await cleanupNotificationSettings(container, root);
    }
  });

  it('lets a notification settings error override a stale subscription and only recover', async () => {
    const recover = vi.fn().mockResolvedValue(undefined);
    const enable = vi.fn().mockResolvedValue(undefined);
    const disable = vi.fn().mockResolvedValue(undefined);
    const { container, root } = await renderNotificationSettings({
      enabled: true, status: subscribedStatus, capability: 'supported', permission: 'granted',
      guidance: 'none', pending: null,
      error: 'Cihaz bildirimi durumu şu anda doğrulanamadı.',
    }, { enable, disable, recover });
    expect(container.querySelector('.notification-device-push-error[role="alert"]')?.textContent)
      .toContain('Cihaz bildirimi durumu şu anda doğrulanamadı.');
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .filter((button) => button.classList.contains('notification-device-push-action'));
    expect(buttons.map((button) => button.textContent)).toEqual(['Tekrar dene']);
    expect(container.textContent).not.toContain('Açık');
    expect(container.textContent).not.toContain('Kapalı');
    await act(async () => buttons[0]!.click());
    expect(recover).toHaveBeenCalledTimes(1);
    expect(enable).not.toHaveBeenCalled();
    expect(disable).not.toHaveBeenCalled();
    await cleanupNotificationSettings(container, root);
  });

  it('takes notification guidance precedence over stale subscription for permission and installation', async () => {
    const cases = [
      {
        snapshot: {
          enabled: true, status: subscribedStatus, capability: 'supported', permission: 'denied',
          guidance: 'denied', pending: null, error: '',
        },
        text: 'Bildirim izni kapalı',
      },
      {
        snapshot: {
          enabled: true, status: subscribedStatus, capability: 'unsupported', permission: 'unsupported',
          guidance: 'install-required', pending: null, error: '',
        },
        text: 'Ana Ekrana ekleyip',
      },
      {
        snapshot: {
          enabled: true, status: subscribedStatus, capability: 'unsupported', permission: 'unsupported',
          guidance: 'unsupported', pending: null, error: '',
        },
        text: 'Bu tarayıcı cihaz bildirimlerini desteklemiyor.',
      },
      {
        snapshot: {
          enabled: false, status: subscribedStatus, capability: 'supported', permission: 'granted',
          guidance: 'disabled', pending: null, error: '',
        },
        text: 'Cihaz bildirimleri şu anda kullanıma kapalıdır.',
      },
    ] as const;
    for (const entry of cases) {
      const disable = vi.fn().mockResolvedValue(undefined);
      const { container, root } = await renderNotificationSettings(entry.snapshot, { disable });
      expect(container.textContent).toContain(entry.text);
      expect(container.textContent).not.toContain('Açık');
      const actions = container.querySelectorAll<HTMLButtonElement>('.notification-device-push-action');
      expect(actions).toHaveLength(entry.snapshot.enabled ? 1 : 0);
      if (entry.snapshot.enabled) {
        expect(actions[0]!.textContent).toBe('Bu oturumdaki aboneliği kapat');
        await act(async () => actions[0]!.click());
        expect(disable).toHaveBeenCalledTimes(1);
      }
      await cleanupNotificationSettings(container, root);
    }
  });

  it('verifies only granted supported subscriptions and renews only through explicit enable', async () => {
    const enable = vi.fn().mockResolvedValue(undefined);
    const disable = vi.fn().mockResolvedValue(undefined);
    const stale = await renderNotificationSettings({
      enabled: true, status: subscribedStatus, capability: 'supported', permission: 'default',
      guidance: 'none', pending: null, error: '',
    }, { enable, disable });
    expect(stale.container.textContent).toContain('Kapalı');
    expect(stale.container.textContent).not.toContain('Açık');
    expect(stale.container.textContent).not.toContain('Cihaz bildirimlerini kapat');
    expect(Array.from(stale.container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cihaz bildirimlerini aç')).not.toBeUndefined();
    await cleanupNotificationSettings(stale.container, stale.root);

    const verified = await renderNotificationSettings({
      enabled: true, status: subscribedStatus, capability: 'supported', permission: 'granted',
      guidance: 'none', pending: 'disable', error: '',
    }, { enable, disable });
    expect(verified.container.textContent).toContain('Bildirim durumu');
    expect(verified.container.textContent).toContain('Açık');
    const pendingDisable = Array.from(verified.container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Kapatılıyor…')!;
    expect(pendingDisable.disabled).toBe(true);
    expect(pendingDisable.getAttribute('aria-busy')).toBe('true');
    await cleanupNotificationSettings(verified.container, verified.root);

    const renewal = await renderNotificationSettings({
      enabled: true,
      status: { ...subscribedStatus, renewalRequired: true },
      capability: 'supported', permission: 'granted', guidance: 'renewal-required', pending: null, error: '',
    }, { enable, disable });
    expect(renewal.container.textContent).toContain('aboneliği yenilenmeli');
    expect(renewal.container.textContent).not.toContain('Cihaz bildirimlerini kapat');
    const renewButton = Array.from(renewal.container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Cihaz bildirimlerini yenile')!;
    await act(async () => renewButton.click());
    expect(enable).toHaveBeenCalledTimes(1);
    expect(disable).not.toHaveBeenCalled();
    await cleanupNotificationSettings(renewal.container, renewal.root);
  });

});

it('only revokes other sessions after confirmation, then hides the action', async () => {
  const fetchMock = vi.fn().mockImplementation(async (url: string) => ({
    ok: true, status: 200, json: async () => ({ activeCount: url.endsWith('revoke-others') ? 1 : 3 }),
  }));
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(node => node.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/settings/security']}>
      <SecuritySettingsPage onSessionEnded={() => {}} />
    </MemoryRouter>));
    expect(container.textContent).toContain('3 aktif oturum');
    await click('Diğer cihazlardan çıkış yap');
    await click('Vazgeç');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await click('Diğer cihazlardan çıkış yap');
    await click('Çıkış yap');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/sessions/revoke-others',
      expect.objectContaining({ method: 'POST' }));
    expect(container.textContent).toContain('Yalnızca bu oturum açık.');
    expect(container.textContent).not.toContain('Diğer cihazlardan çıkış yap');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
