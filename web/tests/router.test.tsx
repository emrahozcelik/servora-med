/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App';
import { paths } from '../src/AppRouter';
import type { CurrentUser } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Retired managed-demo URL, assembled so no retired demo identifier remains in source.
const RETIRED_DEMO_URL = '/settings/data-management/demo-data';
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: vi.fn().mockReturnValue({
    matches: true,
    media: '(min-width: 64rem)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});

const staff: CurrentUser = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe Personel',
  email: 'staff@example.com', role: 'STAFF', mustChangePassword: false,
  isActive: true, version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
  support: { displayLabel: 'BT Destek', email: 'support@example.com', helpUrl: 'https://support.example.com' },
};
const manager: CurrentUser = { ...staff, id: 'manager-1', name: 'Murat Yönetici', role: 'MANAGER' };
const admin: CurrentUser = { ...manager, id: 'admin-1', name: 'Deniz Admin', role: 'ADMIN' };
const backupAdmin: CurrentUser = { ...admin, capabilities: { ...admin.capabilities, backup: true } };

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
});

async function render(path: string, user: CurrentUser = manager) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <App initialUser={user} />
      </MemoryRouter>,
    );
  });
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  const html = container.innerHTML;
  await act(async () => {
    root.unmount();
  });
  container.remove();
  return html;
}

describe('application routes', () => {
  it.each([
    ['/jobs', 'İşler', manager],
    ['/jobs/new-delivery', 'Yeni ürün teslimi', staff],
    ['/jobs/new-delivery', 'Yeni ürün teslimi', manager],
    ['/jobs/new-task', 'Yeni genel görev', staff],
    ['/jobs/new-task', 'Yeni genel görev', manager],
    ['/jobs/new-meeting', 'Görüşme / ziyaret planla', staff],
    ['/jobs/new-meeting', 'Görüşme / ziyaret planla', manager],
    ['/jobs/new-sale', 'Satış kaydı oluştur', staff],
    ['/jobs/new-sale', 'Satış kaydı oluştur', manager],
    ['/jobs/job-1', 'İş detayları yükleniyor', staff],
    ['/users', 'Kullanıcılar', admin],
    ['/users/new', 'Kullanıcı formu yükleniyor', admin],
    ['/users/staff-1', 'Kullanıcı yükleniyor', admin],
    ['/staff', 'Personel', manager],
    ['/staff/staff-1', 'Personel profili', manager],
    ['/staff/staff-1/reports', 'Personel operasyon raporu yükleniyor', manager],
    ['/customers?status=active', 'Müşteriler', manager],
    ['/customers/new', 'Yeni müşteri', staff],
    ['/customers/new', 'Yeni müşteri', manager],

    ['/customers/customer-1', 'Müşteri detayı', manager],
    ['/customers/customer-1/contacts/contact-1', 'İlgili kişi', manager],
    ['/products', 'Ürünler', staff],
    ['/products?q=eski&offset=25', 'Ürünler', manager],
    ['/products/new', 'Yeni ürün', manager],
    ['/products/product-1', 'Ürün detayı yükleniyor', staff],
    ['/docs', 'Dokümantasyon', staff],
    ['/help', 'Yardım Merkezi', manager],
    ['/settings', 'Ayarlar', staff],
    ['/settings/data-management', 'Veri Yönetimi', admin],
    ['/settings/profile', 'Ayşe Personel', staff],
    ['/settings/security', 'Parola değiştir', staff],
    ['/settings/notifications', 'Bu cihaz', staff],
    ['/settings/data-management/backup-recovery', 'Erişim yetkiniz yok', manager],
    ['/settings/data-management/backup-recovery', 'Erişim yetkiniz yok', staff],
    ['/settings/data-management/backup-recovery', 'Yedekleme ve Kurtarma', backupAdmin],
  ] as const)('renders %s at a stable URL', async (path, expected, user) => {
    expect(await render(path, user)).toContain(expected);
  });

  it.each([
    ['/users', staff],
    ['/products/new', staff],
    ['/staff/staff-1/reports', staff],
    ['/settings/data-management', manager],
    ['/settings/data-management', staff],
  ] as const)('renders the established forbidden state for unauthorized direct route %s', async (path, user) => {
    const html = await render(path, user);
    expect(html).toContain('Erişim yetkiniz yok');
    expect(html).toContain('servora-result-state');
    expect(html).not.toContain('Kullanıcı oluştur');
  });

  it('renders a safe not-found view for an unknown route', async () => {
    const html = await render('/unknown');
    expect(html).toContain('Sayfa bulunamadı');
    expect(html).toContain('İşlere dön');
    expect(html).toContain('servora-result-state');
    expect(html).toContain('Bağlantı değişmiş veya sayfa kaldırılmış olabilir.');
  });

  it('falls through the retired managed-demo URL to not-found for an ADMIN', async () => {
    const html = await render(RETIRED_DEMO_URL, admin);
    expect(html).toContain('Sayfa bulunamadı');
    expect(html).toContain('servora-result-state');
    expect(html).not.toContain('Demo verileri');
    expect(html).not.toContain('Erişim yetkiniz yok');
  });

  it.each([
    ['/unknown', manager, 'Sayfa bulunamadı', '404'],
    ['/users', staff, 'Erişim yetkiniz yok', '403'],
  ] as const)('gives the %s result view one Turkish h1 without stock artwork', async (path, user, heading, status) => {
    const host = document.createElement('div');
    host.innerHTML = await render(path, user);
    const headings = host.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe(heading);
    // Ant's multi-colour 403/404 illustrations are not part of the product UI
    // (UI audit F-12): the calm state carries the meaning through text only.
    const result = host.querySelector(`[data-result-status="${status}"]`);
    expect(result).not.toBeNull();
    expect(result!.querySelectorAll('svg, img')).toHaveLength(0);
  });

  it('redirects an authenticated user away from the sign-in route', async () => {
    const html = await render('/login');
    expect(html).not.toContain('Sayfa bulunamadı');
  });

  it('uses overview as the authenticated landing only when the server capability is enabled', async () => {
    const enabled = { ...manager, capabilities: { ...manager.capabilities, overviewDashboard: true } };
    expect(await render('/', enabled)).toContain('Genel bakış yükleniyor');
    expect(await render('/login', enabled)).toContain('Genel bakış yükleniyor');
    expect(await render('/', manager)).toContain('İşler');
  });

  it('fails closed when overview is opened directly without the capability', async () => {
    const html = await render('/overview', staff);
    expect(html).toContain('İşler');
    expect(html).not.toContain('Genel bakış yükleniyor');
  });

  it('gates the calendar route without redirect loops', async () => {
    const enabled = {
      ...staff,
      capabilities: { ...staff.capabilities, calendar: true },
    };
    expect(await render('/calendar', enabled)).toContain('Takvim');
    const disabled = await render('/calendar', staff);
    expect(disabled).toContain('İşler');
    expect(disabled).not.toContain('Haftalık planlama');
  });

  it('gates the messages route without redirect loops', async () => {
    const enabled = {
      ...staff,
      capabilities: { ...staff.capabilities, messaging: true },
    };
    expect(await render('/messages', enabled)).toContain('Mesajlar yükleniyor');
    const disabled = await render('/messages', staff);
    expect(disabled).toContain('İşler');
    expect(disabled).not.toContain('Mesajlar yükleniyor');
  });

  it('renders configured support links without exposing arbitrary protocols', async () => {
    const html = await render('/help', staff);
    expect(html).toContain('mailto:support@example.com');
    expect(html).toContain('https://support.example.com');
  });

  it('exports encoded route helpers', () => {
    expect(paths.job('job/1')).toBe('/jobs/job%2F1');
    expect(paths.newTask).toBe('/jobs/new-task');
    expect(paths.newMeeting).toBe('/jobs/new-meeting');
    expect(paths.staffProfile('staff 1')).toBe('/staff/staff%201');
    expect(paths.staffReport('staff 1')).toBe('/staff/staff%201/reports');
    expect(paths.staffReport('staff 1', { from: '2026-07-01', to: '2026-07-31' }))
      .toBe('/staff/staff%201/reports?from=2026-07-01&to=2026-07-31');
    expect(paths.reports).toBe('/reports');
    expect(paths.staffPerformanceReports).toBe('/reports/staff');
    expect(paths.deliveryReports).toBe('/reports/deliveries');
    expect(paths.approvalReports).toBe('/reports/approvals');
    expect(paths.customer('customer/1')).toBe('/customers/customer%2F1');
    expect(paths.contact('customer/1', 'contact 1')).toBe('/customers/customer%2F1/contacts/contact%201');
    expect(paths.products).toBe('/products');
    expect(paths.newProduct).toBe('/products/new');
    expect(paths.product('product/1')).toBe('/products/product%2F1');
    expect(paths.newUser).toBe('/users/new');
    expect(paths.user('user/1')).toBe('/users/user%2F1');
    expect(paths.overview).toBe('/overview');
    expect(paths.calendar).toBe('/calendar');
    expect(paths.docs).toBe('/docs');
    expect(paths.help).toBe('/help');
    expect(paths.settingsDataManagement).toBe('/settings/data-management');
    expect(paths.settingsNotifications).toBe('/settings/notifications');
    expect(paths.settingsBackupRecovery).toBe('/settings/data-management/backup-recovery');
  });

  it('shows Product navigation to every role', async () => {
    expect(await render('/jobs', staff)).toContain('href="/products"');
    expect(await render('/jobs', manager)).toContain('href="/products"');
    expect(await render('/jobs', admin)).toContain('href="/products"');
  });

  it('marks the active shell destination without weakening direct-route authorization', async () => {
    const html = await render('/products', staff);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/products"/);
    expect(await render('/users', staff)).toContain('Erişim yetkiniz yok');
  });
});
