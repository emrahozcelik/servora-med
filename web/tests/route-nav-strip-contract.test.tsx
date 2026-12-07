/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDesktopMatchMedia } from './antd-match-media';
import { RouteNavStrip } from '../src/ui/RouteNavStrip';
import { SettingsTabs } from '../src/ui/antd/SettingsTabs';
import {
  ApplicationSettingsPage,
  NotificationSettingsPage,
  ProfileSettingsPage,
  SecuritySettingsPage,
} from '../src/settings/SettingsPages';
import {
  InstallOpportunityProvider,
  type InstallOpportunityController,
  type InstallOpportunitySnapshot,
} from '../src/install/InstallOpportunity';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SETTINGS_NAV_ITEMS = [
  { key: 'profile', label: 'Profil', to: '/settings/profile' },
  { key: 'security', label: 'Güvenlik', to: '/settings/security' },
  { key: 'notifications', label: 'Bildirimler', to: '/settings/notifications' },
  { key: 'application', label: 'Uygulama', to: '/settings/application' },
];

const BACKUP_NAV_ITEMS = [
  { key: 'overview', label: 'Genel bakış', to: '/settings/data-management/backup-recovery' },
  { key: 'backups', label: 'Yedekler', to: '/settings/data-management/backup-recovery?section=backups' },
  { key: 'schedule', label: 'Zamanlama', to: '/settings/data-management/backup-recovery?section=schedule' },
  { key: 'storage', label: 'Depolama', to: '/settings/data-management/backup-recovery?section=storage' },
];

const PANEL_ITEMS = [
  { key: 'active', label: 'Müdahale gerekenler', to: '/jobs/interventions' },
  { key: 'tracking', label: 'Yanıt beklenenler', to: '/jobs/interventions?view=tracking' },
  { key: 'history', label: 'Geçmiş', to: '/jobs/interventions?view=history' },
];

const fakeInstallSnapshot: InstallOpportunitySnapshot = {
  canPrompt: false,
  installed: false,
  outcome: null,
  appleCandidate: false,
  guidanceDismissed: false,
  shouldOfferAppleGuidance: false,
};

const fakeInstallController: InstallOpportunityController = {
  start: () => {},
  stop: () => {},
  subscribe: () => () => {},
  getSnapshot: () => fakeInstallSnapshot,
  prompt: async () => {},
  dismissGuidance: () => {},
  resetGuidance: () => {},
};

function getFocusableInOrder(rootEl: HTMLElement): HTMLElement[] {
  const candidates = Array.from(rootEl.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  ));
  return candidates.filter((el) => el.tabIndex >= 0);
}

describe('P-05 C2a route navigation & panel keyboard contract', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    stubDesktopMatchMedia();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders RouteNavStrip as a named <nav> with real links, aria-current="page", and no tab semantics', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <RouteNavStrip
            items={SETTINGS_NAV_ITEMS}
            activeKey="security"
            ariaLabel="Ayar bölümleri"
          />
        </MemoryRouter>,
      );
    });

    const nav = host.querySelector('nav[aria-label="Ayar bölümleri"]');
    expect(nav).not.toBeNull();
    expect(nav!.querySelector('[role="tab"]')).toBeNull();
    expect(nav!.querySelector('[role="tablist"]')).toBeNull();
    expect(nav!.querySelector('[role="tabpanel"]')).toBeNull();
    expect(host.querySelector('.servora-ant-tabs')).toBeNull();

    const links = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a[href]'));
    expect(links).toHaveLength(4);
    for (const link of links) {
      expect(link.tabIndex).toBe(0);
      expect(link.closest('[role="tab"]')).toBeNull();
    }
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([
      null,
      'page',
      null,
      null,
    ]);
  });

  it('reveals an off-screen active [aria-current="page"] link in HorizontalControlStrip with overflow cues', async () => {
    const resizeCallbacks: Array<() => void> = [];
    class MockResizeObserver {
      constructor(callback: () => void) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <SettingsTabs
            items={BACKUP_NAV_ITEMS}
            activeKey="storage"
            ariaLabel="Yedekleme yönetimi bölümleri"
          />
        </MemoryRouter>,
      );
    });

    const stripEl = host.querySelector<HTMLElement>('.horizontal-control-strip')!;
    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;
    const links = Array.from(scrollEl.querySelectorAll<HTMLAnchorElement>('a'));

    let scrollLeft = 0;
    const itemBoxes = [
      { left: 2, width: 100 },
      { left: 114, width: 84 },
      { left: 210, width: 100 },
      { left: 322, width: 96 },
    ];
    Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, get: () => 330 });
    Object.defineProperty(scrollEl, 'scrollWidth', { configurable: true, get: () => 420 });
    Object.defineProperty(scrollEl, 'clientLeft', { configurable: true, get: () => 0 });
    Object.defineProperty(scrollEl, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = Math.max(0, Math.min(90, value));
      },
    });
    scrollEl.getBoundingClientRect = () => ({
      left: 0, top: 0, right: 330, bottom: 44, width: 330, height: 44, x: 0, y: 0, toJSON: () => ({}),
    });
    links.forEach((link, idx) => {
      const box = itemBoxes[idx]!;
      link.getBoundingClientRect = () => {
        const left = box.left - scrollLeft;
        return {
          left, top: 0, right: left + box.width, bottom: 44, width: box.width, height: 44, x: left, y: 0, toJSON: () => ({}),
        };
      };
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <SettingsTabs
            items={BACKUP_NAV_ITEMS}
            activeKey="backups"
            ariaLabel="Yedekleme yönetimi bölümleri"
          />
        </MemoryRouter>,
      );
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <SettingsTabs
            items={BACKUP_NAV_ITEMS}
            activeKey="storage"
            ariaLabel="Yedekleme yönetimi bölümleri"
          />
        </MemoryRouter>,
      );
    });

    expect(scrollLeft).toBeGreaterThan(0);
    expect(stripEl.getAttribute('data-overflow-start')).toBe('true');
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(true);
    expect(links[3]?.getAttribute('aria-current')).toBe('page');
  });

  it('places the page form immediately after the last nav link in Tab order without trapping keys', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <SecuritySettingsPage onSessionEnded={() => {}} />
        </MemoryRouter>,
      );
    });

    const nav = host.querySelector<HTMLElement>('nav[aria-label="Ayar bölümleri"]');
    expect(nav).not.toBeNull();
    const navLinks = Array.from(nav!.querySelectorAll<HTMLAnchorElement>('a[href]'));
    expect(navLinks).toHaveLength(4);
    expect(navLinks[1]?.getAttribute('aria-current')).toBe('page');

    const lastNavLink = navLinks.at(-1)!;
    lastNavLink.focus();
    expect(document.activeElement).toBe(lastNavLink);

    for (const key of ['Tab', 'End', 'Escape']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      lastNavLink.dispatchEvent(event);
      expect(event.defaultPrevented, `${key} should not be trapped on route nav link`).toBe(false);
    }

    const focusOrder = getFocusableInOrder(host);
    const lastNavIndex = focusOrder.indexOf(lastNavLink);
    expect(lastNavIndex).toBeGreaterThanOrEqual(0);
    expect(focusOrder[lastNavIndex + 1]?.id).toBe('settings-current-password');
  });

  it('gives every Settings page a named <nav aria-label="Ayar bölümleri"> with matching aria-current', async () => {
    const user = {
      id: 'u1',
      organizationId: 'org-1',
      name: 'Ayşe Yılmaz',
      email: 'ayse@example.com',
      role: 'STAFF' as const,
      mustChangePassword: false,
      isActive: true,
      version: 1,
      capabilities: { overviewDashboard: false, calendar: false, messaging: false },
      support: { displayLabel: 'Destek', email: null, helpUrl: null },
    };

    const cases = [
      { key: 'profile', href: '/settings/profile', node: <ProfileSettingsPage user={user} /> },
      { key: 'security', href: '/settings/security', node: <SecuritySettingsPage onSessionEnded={() => {}} /> },
      { key: 'notifications', href: '/settings/notifications', node: <NotificationSettingsPage /> },
      {
        key: 'application',
        href: '/settings/application',
        node: (
          <InstallOpportunityProvider controller={fakeInstallController}>
            <ApplicationSettingsPage />
          </InstallOpportunityProvider>
        ),
      },
    ];

    for (const entry of cases) {
      await act(async () => {
        root.render(<MemoryRouter>{entry.node}</MemoryRouter>);
      });
      const nav = host.querySelector('nav[aria-label="Ayar bölümleri"]');
      expect(nav, `${entry.key} nav`).not.toBeNull();
      expect(nav!.querySelector('[role="tab"]')).toBeNull();
      const current = nav!.querySelectorAll('a[aria-current="page"]');
      expect(current).toHaveLength(1);
      expect(current[0]?.getAttribute('href')).toBe(entry.href);
    }
  });

  it('does not intercept ArrowUp/ArrowDown in the SettingsTabs panel branch while keeping Left/Right/Home/End/Space', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <SettingsTabs
            items={PANEL_ITEMS}
            activeKey="active"
            ariaLabel="Müdahale Merkezi görünümleri"
            panelId="intervention-view"
            scrollable
          />
        </MemoryRouter>,
      );
    });

    const tabs = Array.from(host.querySelectorAll<HTMLAnchorElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);

    tabs[0]!.focus();
    expect(document.activeElement).toBe(tabs[0]);

    for (const key of ['ArrowDown', 'ArrowUp']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      await act(async () => {
        tabs[0]!.dispatchEvent(event);
      });
      expect(event.defaultPrevented, `${key} must remain free for page scroll`).toBe(false);
      expect(document.activeElement).toBe(tabs[0]);
    }

    const rightEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    await act(async () => {
      tabs[0]!.dispatchEvent(rightEvent);
    });
    expect(rightEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[1]);

    const leftEvent = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    await act(async () => {
      tabs[1]!.dispatchEvent(leftEvent);
    });
    expect(leftEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[0]);

    const endEvent = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true });
    await act(async () => {
      tabs[0]!.dispatchEvent(endEvent);
    });
    expect(endEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[2]);

    const homeEvent = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true });
    await act(async () => {
      tabs[2]!.dispatchEvent(homeEvent);
    });
    expect(homeEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tabs[0]);

    const clickSpy = vi.spyOn(tabs[0]!, 'click').mockImplementation(() => {});
    const spaceDown = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    const spaceUp = new KeyboardEvent('keyup', { key: ' ', bubbles: true, cancelable: true });
    await act(async () => {
      tabs[0]!.dispatchEvent(spaceDown);
      tabs[0]!.dispatchEvent(spaceUp);
    });
    expect(spaceDown.defaultPrevented).toBe(true);
    expect(spaceUp.defaultPrevented).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
