/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemoryRouter } from 'react-router-dom';
import { ResolvedIdentityProvider } from '../src/shell/resolved-identity';
import { RouteNavigationProvider } from '../src/shell/route-navigation-provider';
import { matchRouteIdentity } from '../src/shell/route-identity';
import type { CurrentUser } from '../src/services/api';
import { ReportShell } from '../src/reports/report-shell';
import { PageHeader } from '../src/ui/PageHeader';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const manager: CurrentUser = {
  id: 'm1', organizationId: 'o1', name: 'M', email: 'm@b.c', role: 'MANAGER',
  mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: true },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

describe('PageHeader contract', () => {
  let container: HTMLDivElement; let root: Root;
  beforeEach(() => {
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount()); container.remove();
  });

  async function render(path: string, header: React.ReactNode, state?: unknown) {
    const pathname = path.split(/[?#]/)[0] ?? path;
    const match = matchRouteIdentity(pathname);
    if (!match) throw new Error(`expected identity for ${path}`);
    await act(async () => root.render(
      <MemoryRouter initialEntries={[{ pathname, search: '', hash: '', state: state ?? null }]}>
        <ResolvedIdentityProvider match={match} role="MANAGER">
          <RouteNavigationProvider user={manager}>{header}</RouteNavigationProvider>
        </ResolvedIdentityProvider>
      </MemoryRouter>,
    ));
  }

  it('renders the resolved effective title as the single H1', async () => {
    await render('/settings/security', <PageHeader />);
    const headings = container.querySelectorAll('.page-header h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe('Güvenlik');
    // The registry section is navigation chrome, not an eyebrow (UI audit F-14).
    expect(container.querySelector('.page-header-eyebrow')).toBeNull();
  });

  it('renders description and page-owned actions as supplied', async () => {
    await render('/jobs', <PageHeader description="Açıklama" actions={<button type="button">Eylem</button>} />);
    expect(container.querySelector('.page-header-description')?.textContent).toBe('Açıklama');
    expect(container.querySelector('.page-header-actions button')?.textContent).toBe('Eylem');
    expect(container.querySelector('.page-header h1')?.textContent).toBe('İşler');
  });

  it('preserves a page eyebrow override without touching the registry title', async () => {
    await render('/jobs', <PageHeader eyebrow="Çalışma alanı" />);
    expect(container.querySelector('.page-header-eyebrow')?.textContent).toBe('Çalışma alanı');
    expect(container.querySelector('.page-header h1')?.textContent).toBe('İşler');
  });

  it('never derives an eyebrow from the navigation section (UI audit F-14)', async () => {
    for (const path of ['/jobs', '/calendar', '/customers', '/products', '/reports', '/users', '/staff', '/settings']) {
      await render(path, <PageHeader />);
      expect(container.querySelector('.page-header-eyebrow')).toBeNull();
    }
  });

  it('keeps an informational eyebrow such as the job type on a job detail', async () => {
    await render('/jobs/job-1', <PageHeader eyebrow="Genel görev" />);
    expect(container.querySelector('.page-header-eyebrow')?.textContent).toBe('Genel görev');
  });

  it('renders no breadcrumb or ReturnLink on roots', async () => {
    await render('/jobs', <PageHeader />);
    expect(container.querySelector('.route-breadcrumb')).toBeNull();
    expect(container.querySelector('.route-return-link')).toBeNull();
    expect(container.querySelector('.route-context-control')).toBeNull();
  });

  it('renders hierarchy breadcrumb and fallback ReturnLink on nested routes', async () => {
    await render('/settings/security', <PageHeader />);
    expect(container.querySelector('.route-breadcrumb')?.textContent).toContain('Ayarlar');
    expect(container.querySelector('.route-breadcrumb')?.textContent).toContain('Güvenlik');
    expect(container.querySelector('.route-return-link')?.textContent).toContain('Ayarlar');
    expect(container.querySelector('.route-context-control')).toBeNull();
  });

  it('renders calendar context return without polluting breadcrumb', async () => {
    await render('/jobs/job-1', <PageHeader />, { from: { pathname: '/calendar', search: '?month=2026-09', hash: '' } });
    expect(container.querySelector('.route-breadcrumb')?.textContent).toContain('İşler');
    expect(container.querySelector('.route-breadcrumb')?.textContent).not.toContain('Takvim');
    expect(container.querySelector('.route-return-link')?.textContent).toContain('Takvim');
    expect(container.querySelector('.route-context-control')?.textContent).toBe('Takvime dön');
  });

  it('suppresses desktop context control for redundant jobs context', async () => {
    await render('/jobs/job-1', <PageHeader />, { from: { pathname: '/jobs', search: '', hash: '' } });
    expect(container.querySelector('.route-return-link')?.textContent).toContain('İşler');
    expect(container.querySelector('.route-context-control')).toBeNull();
  });

  it('keeps a clickable İşler crumb plus the mobile ReturnLink on a job detail', async () => {
    await render('/jobs/job-1', <PageHeader />);
    const crumb = Array.from(container.querySelectorAll('.route-breadcrumb a'))
      .find((link) => link.textContent === 'İşler');
    expect(crumb?.getAttribute('href')).toBe('/jobs');
    expect(container.querySelector('.route-return-link')?.textContent).toContain('İşler');
  });

  it('keeps hierarchy separate from the authorized intervention return', async () => {
    await render('/jobs/job-1', <PageHeader />, { from: { pathname: '/jobs/interventions', search: '?view=tracking' } });
    const link = container.querySelector('.job-origin .route-context-control');
    expect(link?.getAttribute('href')).toBe('/jobs/interventions?view=tracking');
    expect(link?.textContent).toBe('Müdahale Merkezine dön');
    expect(container.querySelector('.route-return-link')?.getAttribute('aria-label')).toBe(link?.textContent);
    expect(container.querySelector('.route-breadcrumb a')?.getAttribute('href')).toBe('/jobs');
  });

  it('provides a grammatical hierarchy fallback for a rejected return', async () => {
    await render('/jobs/job-1', <PageHeader />, { from: { pathname: '//example.test' } });
    expect(container.querySelector('.route-return-link')?.getAttribute('aria-label')).toBe('İşlere dön');
    expect(container.querySelector('.job-origin')).toBeNull();
  });

  it('places report navigation between the header and content with one current link', async () => {
    await render('/reports/deliveries', <ReportShell title="Teslim raporu" current="deliveries" refreshLabel="09:00">
      <section id="content" />
    </ReportShell>);
    expect(container.querySelector('header .report-refresh-status')?.textContent).toContain('09:00');
    expect(container.querySelector('header .report-nav')).toBeNull();
    expect(container.querySelector('header + nav[aria-label="Rapor bölümleri"] + #content')).not.toBeNull();
    expect(container.querySelectorAll('.report-nav a')).toHaveLength(7);
    expect(container.querySelectorAll('.report-nav [aria-current=page]')).toHaveLength(1);
    expect(container.querySelector('.report-nav [aria-current=page]')?.textContent).toBe('Teslimler');
  });

  it('computes no title fallback inside PageHeader', async () => {
    await render('/jobs/job-1', <PageHeader />);
    // Generic fallback comes from the resolution layer, not the component.
    expect(container.querySelector('.page-header h1')?.textContent).toBe('İş detayı');
  });
});
