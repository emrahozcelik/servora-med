import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

import { BuildIdentity } from './BuildIdentity';
import { setDocumentTitle } from './document-title';
import { NewJobMenu } from './jobs/NewJobMenu';
import { paths } from './paths';
import type { CurrentUser } from './services/api';
import { userAvatarSrc } from './services/avatar-api';
import { MobileBottomNav } from './shell/MobileBottomNav';
import { PageCreateActionProvider, usePageCreateAction } from './shell/page-create-action';
import { MobileTopBar } from './shell/MobileTopBar';
import { NavigationIcon } from './shell/navigation-icons';
import { ShellUserMenu } from './shell/ShellUserMenu';
import { DunyaDentalBrand } from './shell/DunyaDentalBrand';
import { NotificationCenter } from './notifications/NotificationCenter';
import { DrawerCloseButton } from './ui/DrawerCloseButton';
import { UserAvatar } from './ui/antd/UserAvatar';
import { AppleInstallGuidance } from './install/AppleInstallGuidance';
import { useInstallOpportunity } from './install/InstallOpportunity';

const CommandPalette = lazy(() =>
  import('./shell/CommandPalette').then((module) => ({ default: module.CommandPalette })),
);
import {
  buildNavigationModel,
  groupNavigationBySection,
  groupNavigationForMenu,
  resolveHomePath,
  selectMobileBottomItems,
  type BottomNavItem,
  type NavGroup,
} from './shell/navigation-model';
import {
  ENLARGED_TEXT_ROOT_THRESHOLD_PX,
  evaluateMobileShellLayout,
  type BottomNavSlotCap,
} from './shell/mobile-nav-layout';
import { matchRouteIdentity } from './shell/route-identity';
import { ResolvedIdentityProvider, useResolvedIdentity } from './shell/resolved-identity';
import { RouteNavigationProvider } from './shell/route-navigation-provider';
import { focusMovedToUpperModal } from './ui/antd/overlay-focus';

export type AppShellProps = {
  user: CurrentUser;
  pendingSignOut: boolean;
  onSignOut: () => void;
  onIdentityChanged?: () => void;
  children: ReactNode;
};

const desktopQuery = '(min-width: 64rem)';
const drawerId = 'app-navigation-drawer';
const roleLabels = { ADMIN: 'Sistem yöneticisi', MANAGER: 'Yönetici', STAFF: 'Personel' } as const;

function useDesktopLayout() {
  const [desktop, setDesktop] = useState(() => typeof window === 'undefined' || window.matchMedia(desktopQuery).matches);

  useEffect(() => {
    const media = window.matchMedia(desktopQuery);
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  return desktop;
}

function DestinationNav({
  groups,
  onNavigate,
  label,
}: {
  groups: NavGroup[];
  onNavigate?: () => void;
  label: string;
}) {
  return (
    <nav className="shell-nav" aria-label={label}>
      {groups.map((group) => (
        <section className="shell-nav-section" data-nav-section={group.label} key={group.label}>
          <h2>{group.label}</h2>
          <div className="shell-nav-links">
            {group.items.map((destination) => (
              <NavLink key={destination.id} to={destination.to} onClick={onNavigate}>
                <NavigationIcon id={destination.id} className="shell-nav-icon" />
                <span>{destination.label}</span>
              </NavLink>
            ))}
          </div>
        </section>
      ))}
    </nav>
  );
}

function Account({ user, pendingSignOut, onSignOut }: Omit<AppShellProps, 'children'>) {
  return (
    <div className="shell-account">
      <div className="shell-identity">
        <UserAvatar name={user.name} size="default" src={userAvatarSrc(user.id, user.avatarVersion)} />
        <div>
          <strong>{user.name}</strong>
          <span>{roleLabels[user.role]}</span>
        </div>
      </div>
      <button className="shell-signout" type="button" onClick={onSignOut} disabled={pendingSignOut}>
        {pendingSignOut ? 'Kapatılıyor…' : 'Oturumu kapat'}
      </button>
    </div>
  );
}

function focusableElements(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
}

function hasOpenModalDialog(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [aria-modal="true"], dialog[open]'));
}

function measureBottomNavItemWidths(
  bottomNav: HTMLElement,
  labels: string[],
  rootFontPx: number,
): Map<string, number> {
  const widths = new Map<string, number>();
  if (labels.length === 0) return widths;
  const navStyle = getComputedStyle(bottomNav);
  const probe = document.createElement('span');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = [
    'position:fixed',
    'left:-9999px',
    'top:0',
    'visibility:hidden',
    'pointer-events:none',
    'white-space:nowrap',
    'width:max-content',
    'box-sizing:border-box',
    `font-family:${navStyle.fontFamily}`,
    `font-size:${0.75 * rootFontPx}px`,
    'font-weight:760',
    `letter-spacing:${navStyle.letterSpacing}`,
    `padding:0 ${0.15 * rootFontPx}px`,
  ].join(';');
  bottomNav.ownerDocument.body.appendChild(probe);
  try {
    const iconFloorPx = (1.125 + 0.3) * rootFontPx;
    for (const label of labels) {
      probe.textContent = label;
      const measuredPx = probe.getBoundingClientRect().width;
      widths.set(label, measuredPx > 0 ? Math.max(measuredPx, iconFloorPx) : 0);
    }
  } finally {
    probe.remove();
  }
  return widths;
}

/** Stable remount key so navigation resets any page-supplied runtime label (stale-label safety). */
function identityScopeKey(pathname: string): string {
  const match = matchRouteIdentity(pathname);
  if (!match) return 'unknown';
  const paramsKey = Object.entries(match.params)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return paramsKey ? `${match.identity.id}?${paramsKey}` : match.identity.id;
}

export function AppShell({ user, pendingSignOut, onSignOut, onIdentityChanged, children }: AppShellProps) {
  const location = useLocation();
  const match = matchRouteIdentity(location.pathname);
  return (
    <ResolvedIdentityProvider scopeKey={identityScopeKey(location.pathname)} match={match} role={user.role}>
      <RouteNavigationProvider user={user}>
        <PageCreateActionProvider>
          <ShellBody user={user} pendingSignOut={pendingSignOut} onSignOut={onSignOut} onIdentityChanged={onIdentityChanged}>
            {children}
          </ShellBody>
        </PageCreateActionProvider>
      </RouteNavigationProvider>
    </ResolvedIdentityProvider>
  );
}

function getSearchShortcutLabel() {
  if (typeof navigator === 'undefined') return 'Ctrl K';
  const platform = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? '⌘K' : 'Ctrl K';
}

function ShellBody({ user, pendingSignOut, onSignOut, onIdentityChanged, children }: AppShellProps) {
  const desktop = useDesktopLayout();
  const location = useLocation();
  const navigate = useNavigate();
  const model = buildNavigationModel(user);
  const homePath = resolveHomePath(user);
  const install = useInstallOpportunity();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawerOpen;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileLayout, setMobileLayout] = useState<{
    slotCap: BottomNavSlotCap;
    barsInFlow: boolean;
    textScaled: boolean;
  }>({ slotCap: 5, barsInFlow: false, textScaled: false });
  const mobileLayoutRef = useRef<{
    slotCap: BottomNavSlotCap;
    barsInFlow: boolean;
    textScaled: boolean;
  }>({
    slotCap: 5,
    barsInFlow: false,
    textScaled: false,
  });
  const pendingMenuFocusRef = useRef(false);
  const pendingDisplacedFocusRef = useRef<HTMLElement | null>(null);
  const syncLayoutRef = useRef<(() => void) | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const topMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const paletteOpenerRef = useRef<HTMLElement | null>(null);
  const restorePaletteFocusRef = useRef(false);
  const drawerOpenerRef = useRef<HTMLElement | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef(false);
  const resolved = useResolvedIdentity();
  const pageCreate = usePageCreateAction();
  // Single resolved identity feeds MobileTopBar and document.title. Desktop
  // route identity is owned by PageHeader; the desktop topbar carries global
  // quick search, create action, notifications, and compact user menu.
  const identity = resolved?.identity;
  const wrapTitle = identity?.id === 'jobDetail' || identity?.id === 'contactDetail'
    || identity?.id === 'interventions' || identity?.parentId === 'reports';
  const title = resolved?.effectiveTitle ?? 'Dünya Dental';
  const applicationSettingsActive = location.pathname === paths.settingsApplication;
  const showGlobalAppleGuidance = install.shouldOfferAppleGuidance && !applicationSettingsActive;
  const menuGroups = groupNavigationForMenu(model.destinations);
  const shortcutLabel = getSearchShortcutLabel();

  useEffect(() => {
    setDocumentTitle(resolved?.effectiveTitle ?? null);
  }, [resolved?.effectiveTitle]);

  const closeDrawer = useCallback((restoreFocus: boolean) => {
    restoreFocusRef.current = restoreFocus;
    setDrawerOpen(false);
  }, []);

  const openDrawer = useCallback((opener: HTMLElement) => {
    if (drawerOpenRef.current) return;
    drawerOpenerRef.current = opener;
    setDrawerOpen(true);
  }, []);

  const closePalette = useCallback((restoreFocus = true) => {
    restorePaletteFocusRef.current = restoreFocus;
    setPaletteOpen(false);
  }, []);

  const openPalette = useCallback((opener: HTMLElement | null) => {
    paletteOpenerRef.current = opener ?? searchTriggerRef.current;
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    if (desktop && drawerOpen) closeDrawer(false);
    if (!desktop && paletteOpen) closePalette(false);
  }, [desktop, drawerOpen, paletteOpen, closeDrawer, closePalette]);

  // Back/Forward or programmatic navigation while the panel is open must close
  // it and release the scroll lock. Focus is not pushed back to the stale
  // trigger: the new route owns the page.
  const routeKey = `${location.pathname}${location.search}`;
  const previousRouteKeyRef = useRef(routeKey);
  useEffect(() => {
    if (previousRouteKeyRef.current === routeKey) return;
    previousRouteKeyRef.current = routeKey;
    if (drawerOpen) closeDrawer(false);
    if (paletteOpen) closePalette(false);
  }, [routeKey, drawerOpen, paletteOpen, closeDrawer, closePalette]);

  useEffect(() => {
    if (paletteOpen || !restorePaletteFocusRef.current) return;
    restorePaletteFocusRef.current = false;
    paletteOpenerRef.current?.focus();
  }, [paletteOpen]);

  useEffect(() => {
    if (!desktop) return;

    function handleGlobalShortcut(event: globalThis.KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'k') return;
      if (!paletteOpen && document.querySelector('[role="dialog"][aria-modal="true"]:not(.command-palette-dialog)')) {
        return;
      }
      event.preventDefault();
      if (paletteOpen) {
        closePalette(true);
      } else {
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openPalette(active);
      }
    }

    document.addEventListener('keydown', handleGlobalShortcut);
    return () => document.removeEventListener('keydown', handleGlobalShortcut);
  }, [desktop, paletteOpen, openPalette, closePalette]);

  useEffect(() => {
    if (!drawerOpen) {
      if (restoreFocusRef.current) {
        const preferred = drawerOpenerRef.current;
        const activeFallback = mobileLayoutRef.current.barsInFlow
          ? topMenuTriggerRef.current
          : menuTriggerRef.current;
        const target = preferred?.isConnected
          ? preferred
          : (activeFallback?.isConnected
            ? activeFallback
            : (menuTriggerRef.current ?? topMenuTriggerRef.current));
        target?.focus();
      }
      restoreFocusRef.current = false;
      return;
    }

    const drawer = drawerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    focusableElements(drawer!)[0]?.focus();

    const containFocus = (event: FocusEvent) => {
      if (focusMovedToUpperModal(drawer, event.target)) return;
      if (drawer && event.target instanceof Node && !drawer.contains(event.target)) {
        focusableElements(drawer)[0]?.focus();
      }
    };
    document.addEventListener('focusin', containFocus);
    return () => {
      document.removeEventListener('focusin', containFocus);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  function handleDrawerKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer(true);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = focusableElements(event.currentTarget);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  }

  useLayoutEffect(() => {
    const root = document.documentElement;
    const topProperty = desktop ? '--shell-desktop-top-height' : '--shell-mobile-top-height';
    const clearGeometry = () => {
      root.style.removeProperty(topProperty);
      root.style.removeProperty('--shell-mobile-bottom-height');
    };
    const shell = shellRef.current;
    if (!shell) {
      clearGeometry();
      return;
    }
    const topBar = shell.querySelector<HTMLElement>(desktop ? '.desktop-shell-topbar' : '.mobile-top-bar');
    const bottomNav = shell.querySelector<HTMLElement>('.mobile-bottom-nav');
    let lastTop = '';
    let lastBottom = '';
    let active = true;
    const sync = () => {
      if (!active) return;
      const topHeight = topBar ? Math.ceil(topBar.getBoundingClientRect().height) : 0;
      const bottomHeight = bottomNav ? Math.ceil(bottomNav.getBoundingClientRect().height) : 0;

      let nextBarsInFlow = false;
      let tall = false;
      if (desktop) {
        if (
          mobileLayoutRef.current.slotCap !== 5
          || mobileLayoutRef.current.barsInFlow
          || mobileLayoutRef.current.textScaled
        ) {
          mobileLayoutRef.current = {
            slotCap: 5,
            barsInFlow: false,
            textScaled: false,
          };
          setMobileLayout({ slotCap: 5, barsInFlow: false, textScaled: false });
        }
      } else {
        const rootFontParsed = Number.parseFloat(getComputedStyle(root).fontSize);
        const rootFontPx = Number.isFinite(rootFontParsed) && rootFontParsed > 0 ? rootFontParsed : 16;
        let availableNavWidthPx = 0;
        let navGapPx = 0;
        let slot4MaxItemWidthPx = 0;
        let slot5MaxItemWidthPx = 0;

        if (bottomNav) {
          const navRectWidth = bottomNav.getBoundingClientRect().width || bottomNav.clientWidth;
          if (navRectWidth > 0) {
            const navStyle = getComputedStyle(bottomNav);
            const padLeft = Number.parseFloat(navStyle.paddingLeft) || 0;
            const padRight = Number.parseFloat(navStyle.paddingRight) || 0;
            navGapPx = Number.parseFloat(navStyle.columnGap || navStyle.gap) || 0;
            availableNavWidthPx = Math.max(0, navRectWidth - padLeft - padRight);
            if (rootFontPx > ENLARGED_TEXT_ROOT_THRESHOLD_PX) {
              const labelOf = (item: BottomNavItem) => (item.kind === 'link' ? (item.shortLabel ?? item.label) : item.label);
              const labels4 = selectMobileBottomItems(model, { maxSlots: 4, includeMenu: true }).map(labelOf);
              const labels5 = selectMobileBottomItems(model, { maxSlots: 5, includeMenu: true }).map(labelOf);
              const widthsByLabel = measureBottomNavItemWidths(
                bottomNav,
                [...new Set([...labels4, ...labels5])],
                rootFontPx,
              );
              slot4MaxItemWidthPx = Math.max(0, ...labels4.map((label) => widthsByLabel.get(label) ?? 0));
              slot5MaxItemWidthPx = Math.max(0, ...labels5.map((label) => widthsByLabel.get(label) ?? 0));
            }
          }
        }

        const prev = mobileLayoutRef.current;
        const decision = evaluateMobileShellLayout({
          inMobileShell: true,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          rootFontPx,
          topBarHeight: topHeight,
          bottomNavHeight: bottomHeight,
          availableNavWidthPx,
          navGapPx,
          slot4MaxItemWidthPx,
          slot5MaxItemWidthPx,
          previousSlotCap: prev.slotCap,
          previousBarsInFlow: prev.barsInFlow,
          wrapTitle,
        });
        nextBarsInFlow = decision.barsInFlow;
        tall = decision.tallHeader;
        mobileLayoutRef.current = {
          slotCap: decision.slotCap,
          barsInFlow: decision.barsInFlow,
          textScaled: decision.textScaled,
        };
        if (
          decision.slotCap !== prev.slotCap
          || decision.barsInFlow !== prev.barsInFlow
          || decision.textScaled !== prev.textScaled
        ) {
          const activeElement = document.activeElement;
          const nextItems = selectMobileBottomItems(model, {
            maxSlots: decision.slotCap,
            includeMenu: !decision.barsInFlow,
          });
          const isDisplacedMenuTrigger = decision.barsInFlow
            ? activeElement === menuTriggerRef.current
            : activeElement === topMenuTriggerRef.current;
          const activeNavId = activeElement instanceof HTMLElement && bottomNav?.contains(activeElement)
            ? activeElement.getAttribute('data-nav-id')
            : null;
          const isRemovedBottomLink = activeNavId !== null
            && !nextItems.some((item) => item.kind === 'link' && item.id === activeNavId);

          if (
            activeElement instanceof HTMLElement
            && !drawerOpenRef.current
            && !hasOpenModalDialog()
            && (isDisplacedMenuTrigger || isRemovedBottomLink)
          ) {
            pendingMenuFocusRef.current = true;
            pendingDisplacedFocusRef.current = activeElement;
          } else if (decision.slotCap !== prev.slotCap || decision.barsInFlow !== prev.barsInFlow) {
            pendingMenuFocusRef.current = false;
            pendingDisplacedFocusRef.current = null;
          }
          setMobileLayout({
            slotCap: decision.slotCap,
            barsInFlow: decision.barsInFlow,
            textScaled: decision.textScaled,
          });
        }
      }

      topBar?.toggleAttribute('data-tall', tall);
      const nextTop = !desktop && nextBarsInFlow
        ? '0px'
        : (topHeight > 0 ? `${tall ? 0 : topHeight}px` : '');
      const nextBottom = !desktop && nextBarsInFlow
        ? '0px'
        : (bottomHeight > 0 ? `${bottomHeight}px` : '');
      if (nextTop !== lastTop) {
        lastTop = nextTop;
        if (nextTop) root.style.setProperty(topProperty, nextTop);
        else root.style.removeProperty(topProperty);
      }
      if (nextBottom !== lastBottom) {
        lastBottom = nextBottom;
        if (nextBottom) root.style.setProperty('--shell-mobile-bottom-height', nextBottom);
        else root.style.removeProperty('--shell-mobile-bottom-height');
      }
    };
    syncLayoutRef.current = sync;
    sync();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    if (observer) {
      if (topBar) observer.observe(topBar, { box: 'border-box' });
      if (bottomNav) observer.observe(bottomNav, { box: 'border-box' });
    }
    const rootStyleObserver = !desktop && typeof MutationObserver === 'function'
      ? new MutationObserver(sync)
      : null;
    rootStyleObserver?.observe(root, { attributes: true, attributeFilter: ['style', 'class'] });
    // Some engines skip focus scrolling when the link is inside the viewport
    // but behind the sticky header. Check after native keyboard scrolling.
    const revealHeaderLink = (event: FocusEvent) => {
      const link = event.target;
      if (!(link instanceof HTMLAnchorElement) || !link.matches('.page-header a:focus-visible')) return;
      requestAnimationFrame(() => {
        if (document.activeElement !== link || !topBar?.isConnected) return;
        const gap = link.getBoundingClientRect().top - topBar.getBoundingClientRect().bottom;
        if (gap < 0) window.scrollBy({ top: Math.floor(gap) - 8, behavior: 'instant' });
      });
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (pendingMenuFocusRef.current && event.target !== pendingDisplacedFocusRef.current) {
        pendingMenuFocusRef.current = false;
        pendingDisplacedFocusRef.current = null;
      }
    };
    if (desktop) shell.addEventListener('focusin', revealHeaderLink);
    else document.addEventListener('focusin', handleFocusIn);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    window.visualViewport?.addEventListener('resize', sync);
    document.fonts?.ready?.then(() => {
      if (active) sync();
    });
    document.fonts?.addEventListener?.('loadingdone', sync);
    return () => {
      active = false;
      if (syncLayoutRef.current === sync) syncLayoutRef.current = null;
      observer?.disconnect();
      rootStyleObserver?.disconnect();
      shell.removeEventListener('focusin', revealHeaderLink);
      document.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.visualViewport?.removeEventListener('resize', sync);
      document.fonts?.removeEventListener?.('loadingdone', sync);
      clearGeometry();
    };
  }, [desktop, user.id, user.organizationId, user.role, user.capabilities?.overviewDashboard, user.capabilities?.calendar, wrapTitle]);

  useLayoutEffect(() => {
    if (pendingMenuFocusRef.current) {
      const displaced = pendingDisplacedFocusRef.current;
      pendingMenuFocusRef.current = false;
      pendingDisplacedFocusRef.current = null;
      const active = document.activeElement;
      const focusDropped = !active || active === document.body || active === document.documentElement;
      if (
        !desktop
        && !drawerOpenRef.current
        && !hasOpenModalDialog()
        && displaced
        && !displaced.isConnected
        && focusDropped
      ) {
        const nextTrigger = mobileLayout.barsInFlow
          ? topMenuTriggerRef.current
          : menuTriggerRef.current;
        if (nextTrigger && nextTrigger.isConnected && document.activeElement !== nextTrigger) {
          nextTrigger.focus();
        }
      }
    }
    syncLayoutRef.current?.();
  }, [desktop, mobileLayout.slotCap, mobileLayout.barsInFlow, mobileLayout.textScaled]);

  if (
    pendingMenuFocusRef.current
    && (
      drawerOpen
      || (pendingDisplacedFocusRef.current?.isConnected && document.activeElement !== pendingDisplacedFocusRef.current)
    )
  ) {
    pendingMenuFocusRef.current = false;
    pendingDisplacedFocusRef.current = null;
  }

  const mobileBottomItems = selectMobileBottomItems(model, {
    maxSlots: mobileLayout.slotCap,
    includeMenu: !mobileLayout.barsInFlow,
  });
  const topMenuTrigger = !desktop && mobileLayout.barsInFlow ? (
    <button
      ref={topMenuTriggerRef}
      type="button"
      className="mobile-top-bar-menu-trigger"
      aria-haspopup="dialog"
      aria-expanded={drawerOpen}
      aria-controls={drawerId}
      onClick={(event) => openDrawer(event.currentTarget)}
    >
      <NavigationIcon id="menu" />
      <span className="mobile-top-bar-menu-label">Menü</span>
    </button>
  ) : undefined;

  return (
    <div
      ref={shellRef}
      className={`authenticated-shell${desktop ? ' authenticated-shell--desktop' : ' authenticated-shell--mobile'}${!desktop && mobileLayout.barsInFlow ? ' authenticated-shell--mobile-in-flow' : ''}`}
    >
      {desktop ? (
        <>
          <aside className="shell-sidebar">
            <div className="shell-sidebar-brand brand-lockup">
              <DunyaDentalBrand variant="full" to={homePath} />
            </div>
            <DestinationNav groups={groupNavigationBySection(model.destinations)} label="Ana navigasyon" />
            <div className="shell-sidebar-footer">
              <small className="shell-copyright">© {new Date().getFullYear()} Dünya Dental</small>
              <BuildIdentity />
            </div>
          </aside>
          <header className="desktop-shell-topbar">
            <button
              ref={searchTriggerRef}
              type="button"
              className="desktop-shell-search-trigger"
              aria-haspopup="dialog"
              aria-expanded={paletteOpen}
              onClick={() => openPalette(searchTriggerRef.current)}
            >
              <NavigationIcon id="search" className="desktop-shell-search-icon" />
              <span className="desktop-shell-search-placeholder">Ara… (müşteri, iş, sayfa)</span>
              <kbd className="shell-kbd" aria-hidden="true">{shortcutLabel}</kbd>
            </button>
            <div className="desktop-shell-new-job">
              {pageCreate ? (
                <button
                  type="button"
                  className="primary-button compact-button new-job-menu-trigger desktop-shell-page-create"
                  disabled={pageCreate.disabled}
                  onClick={(event) => pageCreate.run(event.currentTarget)}
                >
                  <span className="new-job-menu-trigger-icon" aria-hidden="true">
                    <NavigationIcon id="new-job" className="desktop-shell-create-icon" />
                  </span>
                  <span className="new-job-menu-trigger-label">{pageCreate.label}</span>
                </button>
              ) : (
                <NewJobMenu
                  presentation="popover"
                  triggerIcon={<NavigationIcon id="new-job" className="desktop-shell-create-icon" />}
                  onCreateMeeting={() => navigate(paths.newMeeting)}
                  onCreateTask={() => navigate(paths.newTask)}
                  onCreateSale={() => navigate(paths.newStandaloneSale)}
                  onCreateDelivery={() => navigate(paths.newDelivery)}
                  onCreateWeeklyReport={() => navigate(paths.newWeeklyReport)}
                />
              )}
            </div>
            <NotificationCenter identityKey={`${user.organizationId}:${user.id}`} visibilityKey={`messaging:${user.capabilities?.messaging === true}`} mobile={false} onRevalidate={onIdentityChanged} />
            <ShellUserMenu
              user={user}
              roleLabel={roleLabels[user.role]}
              pendingSignOut={pendingSignOut}
              onSignOut={onSignOut}
            />
          </header>
        </>
      ) : (
        <MobileTopBar
          wrapTitle={wrapTitle}
          title={title}
          notifications={<NotificationCenter identityKey={`${user.organizationId}:${user.id}`} visibilityKey={`messaging:${user.capabilities?.messaging === true}`} mobile onRevalidate={onIdentityChanged} />}
          drawerAction={topMenuTrigger}
        />
      )}

      <div className="shell-content">
        {showGlobalAppleGuidance && (
          <AppleInstallGuidance onDismiss={install.dismissGuidance} />
        )}
        {children}
      </div>

      {!desktop && (
        <MobileBottomNav
          items={mobileBottomItems}
          menuExpanded={drawerOpen}
          menuControlsId={drawerId}
          menuTriggerRef={menuTriggerRef}
          textScaled={mobileLayout.textScaled}
          inFlow={mobileLayout.barsInFlow}
          onOpenMenu={openDrawer}
          onCreateMeeting={() => navigate(paths.newMeeting)}
          onCreateTask={() => navigate(paths.newTask)}
          onCreateSale={() => navigate(paths.newStandaloneSale)}
          onCreateDelivery={() => navigate(paths.newDelivery)}
          onCreateWeeklyReport={() => navigate(paths.newWeeklyReport)}
        />
      )}

      {!desktop && drawerOpen && (
        <div className="shell-drawer-backdrop" onClick={(event) => {
            if (event.target === event.currentTarget) closeDrawer(true);
          }}>
          <div id={drawerId} ref={drawerRef} className="shell-drawer" role="dialog" aria-modal="true"
            aria-labelledby="app-navigation-title" onKeyDown={handleDrawerKeyDown}>
            <div className="drawer-heading">
              <h2 id="app-navigation-title">Menü</h2>
              <DrawerCloseButton label="Menüyü kapat" onClick={() => closeDrawer(true)} />
            </div>
            <Account user={user} pendingSignOut={pendingSignOut} onSignOut={onSignOut} />
            <DestinationNav
              groups={menuGroups}
              onNavigate={() => closeDrawer(true)}
              label="Tüm destinasyonlar"
            />
            <BuildIdentity />
          </div>
        </div>
      )}
      {desktop && paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            user={user}
            destinations={model.destinations}
            onClose={closePalette}
          />
        </Suspense>
      )}
    </div>
  );
}
