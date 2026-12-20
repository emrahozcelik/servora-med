/** @vitest-environment jsdom */
import { ApiError } from '../src/services/api';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StaffProfilesScreen } from '../src/StaffProfiles';
import type { CurrentUser } from '../src/services/api';
import type { StaffProfile } from '../src/services/people-api';

import { stubDesktopMatchMedia } from './antd-match-media';

stubDesktopMatchMedia();
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const api = vi.hoisted(() => ({ listStaff: vi.fn(), listUsers: vi.fn(), getStaffProfile: vi.fn(), getOwnStaffProfile: vi.fn() }));
vi.mock('../src/services/people-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/people-api')>(),
  listStaff: (...args: unknown[]) => api.listStaff(...args),
  listUsers: (...args: unknown[]) => api.listUsers(...args),
  getStaffProfile: (...args: unknown[]) => api.getStaffProfile(...args),
  getOwnStaffProfile: (...args: unknown[]) => api.getOwnStaffProfile(...args),
}));

const make = (id: string, name: string, isActive: boolean): StaffProfile => ({
  id: `profile-${id}`, user: { id, organizationId: 'org-1', name, email: `${id}@example.com`, role: 'STAFF', mustChangePassword: false,
    isActive, version: 1, lastLoginAt: null, createdAt: '2026-07-12', updatedAt: '2026-07-12' },
  title: 'Uzman', phone: null, region: 'Marmara', managerUserId: null, managerName: null, version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
});
const activeStaff = make('staff-1', 'Ayşe Aktif', true);
const leftStaff = make('staff-2', 'Bora Ayrılan', false);
const viewer = (role: CurrentUser['role']) => ({ id: 'viewer-1', organizationId: 'org-1', name: 'Görüntüleyen', email: 'v@example.com', role,
  mustChangePassword: false, isActive: true, version: 1 }) as unknown as CurrentUser;

describe('Staff directory status filter', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    for (const mock of Object.values(api)) mock.mockReset();
    api.listUsers.mockResolvedValue([]);
    api.listStaff.mockImplementation(async (status: string) => status === 'inactive' ? [leftStaff] : status === 'all' ? [activeStaff, leftStaff] : [activeStaff]);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  const filter = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Personel durumu"] button')).find((el) => el.textContent === label)!;
  const names = () => Array.from(container.querySelectorAll('.people-title-link')).map((el) => el.textContent);
  const mount = (role: CurrentUser['role'], initialStaffUserId?: string) =>
    act(async () => root.render(<MemoryRouter><StaffProfilesScreen user={viewer(role)} initialStaffUserId={initialStaffUserId} /></MemoryRouter>));

  it('filters staff locally with Turkish case folding and clears only the query', async () => {
    await mount('ADMIN');
    await act(async () => filter('Tümü').click());
    const field = container.querySelector<HTMLInputElement>('#staff-query')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'AKTİF');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(names()).toEqual(['Ayşe Aktif']);
    await act(async () => container.querySelector<HTMLButtonElement>('.staff-query button')!.click());
    expect(names()).toEqual(['Ayşe Aktif', 'Bora Ayrılan']);
    expect(filter('Tümü').getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(field);
  });

  it.each([401, 403])('removes directory rows and only revalidates on session loss (%i)', async status => {
    const onRevalidate = vi.fn();
    await act(async () => root.render(<MemoryRouter>
      <StaffProfilesScreen user={viewer('ADMIN')} onRevalidate={onRevalidate} />
    </MemoryRouter>));
    expect(names()).toEqual(['Ayşe Aktif']);
    api.listStaff.mockRejectedValueOnce(new ApiError(status, 'NO_ACCESS', 'private'));
    await act(async () => filter('Pasif').click());
    expect(names()).toEqual([]);
    expect(container.textContent).toContain(status === 401 ? 'Oturum doğrulanamadı' : 'Bu alana erişim yetkiniz yok');
    expect(onRevalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });

  it('exposes the directory status as a named group of pressed buttons', async () => {
    await mount('ADMIN');
    const group = container.querySelector('[role="group"][aria-label="Personel durumu"]');
    expect(group).not.toBeNull();
    expect(group?.querySelector('[role="tab"], [role="tablist"]')).toBeNull();
    const buttons = Array.from(group!.querySelectorAll('button[type="button"]'));
    expect(buttons.map((button) => button.textContent)).toEqual(['Aktif', 'Pasif', 'Tümü']);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  });

  it('lets Admin choose Aktif, Pasif or Tümü and passes the status to listStaff', async () => {
    await mount('ADMIN');
    expect(api.listStaff).toHaveBeenLastCalledWith('active');
    expect(filter('Aktif').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['Ayşe Aktif']);
    await act(async () => filter('Pasif').click());
    expect(api.listStaff).toHaveBeenLastCalledWith('inactive');
    expect(names()).toEqual(['Bora Ayrılan']);
    expect(container.querySelector('.staff-name .staff-inactive')?.textContent).toBe('Pasif');
    expect(filter('Pasif').getAttribute('aria-pressed')).toBe('true');
    await act(async () => filter('Tümü').click());
    expect(api.listStaff).toHaveBeenLastCalledWith('all');
    expect(names()).toEqual(['Ayşe Aktif', 'Bora Ayrılan']);
    expect(container.querySelectorAll('.staff-inactive')).toHaveLength(1);
    expect(container.querySelector('.staff-inactive')?.closest('.staff-name')?.textContent).toContain('Bora Ayrılan');
  });

  it('shows filter-specific empty copy', async () => {
    api.listStaff.mockResolvedValue([]);
    await mount('ADMIN');
    const heading = () => container.querySelector('[data-servora-empty-state] h2')?.textContent;
    expect(heading()).toBe('Aktif personel profili yok');
    await act(async () => filter('Pasif').click());
    expect(heading()).toBe('Pasif personel profili yok');
    await act(async () => filter('Tümü').click());
    expect(heading()).toBe('Personel profili yok');
  });

  it('shows no filter to Manager and keeps requesting active staff', async () => {
    await mount('MANAGER');
    expect(container.querySelector('[role="group"][aria-label="Personel durumu"]')).toBeNull();
    expect(api.listStaff).toHaveBeenCalledTimes(1);
    expect(api.listStaff).toHaveBeenCalledWith('active');
  });

  it('limits a 403 to one destination, then restores the permitted directory filter and page', async () => {
    const many = Array.from({ length: 8 }, (_, index) => make(`s-${index}`, `Kişi ${index}`, true));
    api.listStaff.mockResolvedValue(many);
    api.getStaffProfile.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Özel'))
      .mockResolvedValueOnce(leftStaff);
    await mount('ADMIN');
    await act(async () => filter('Tümü').click());
    await act(async () => container.querySelector<HTMLElement>('[class*="pagination-next"] button')!.click());
    expect(names()).toHaveLength(2);
    await mount('ADMIN', 'staff-1');
    expect(container.textContent).toContain('Bu alana erişim yetkiniz yok');
    expect(names()).toEqual([]);
    expect(container.textContent).not.toContain('Sayfa 2');
    await mount('ADMIN', 'staff-2');
    expect(container.textContent).toContain('Bora Ayrılan');
    expect(container.textContent).not.toContain('Bu alana erişim yetkiniz yok');
    await mount('ADMIN');
    expect(filter('Tümü').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['Kişi 6', 'Kişi 7']);
  });

  it('preserves dirty profile inputs on refresh but clears them on access loss', async () => {
    api.getStaffProfile.mockResolvedValue(activeStaff);
    await mount('ADMIN', 'staff-1');
    const input = () => container.querySelector<HTMLInputElement>('input[name=title]');
    await act(async () => {
      input()!.value = 'Taslak';
      input()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    api.getStaffProfile.mockRejectedValueOnce(new Error('Bağlantı kesildi'));
    await mount('ADMIN', 'staff-1');
    expect(input()?.value).toBe('Taslak');
    api.getStaffProfile.mockResolvedValue({ ...activeStaff, version: activeStaff.version + 1, title: 'Yeni' });
    await mount('ADMIN', 'staff-1');
    expect(input()?.value).toBe('Taslak');
    expect(container.textContent).toContain('Taslağınız korunuyor');
    await act(async () => container.querySelector<HTMLButtonElement>('.form-error button')!.click());
    expect(input()?.value).toBe('Yeni');
    api.getStaffProfile.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Yetki yok'));
    await mount('ADMIN', 'staff-1');
    expect(input()).toBeNull();
  });

  it('keeps the profile deep-link working for Admin', async () => {
    api.getStaffProfile.mockResolvedValue(leftStaff);
    await mount('ADMIN', 'staff-2');
    expect(api.getStaffProfile).toHaveBeenCalledWith('staff-2');
    expect(container.textContent).toContain('Bora Ayrılan');
    expect(container.querySelector('[role="group"][aria-label="Personel durumu"]')).toBeNull();
  });

  it('filters the authorized directory before pagination without another request', async () => {
    const many = Array.from({ length: 8 }, (_, index) => make(`s-${index}`, `Personel ${index}`, true));
    const target = many[7];
    target.region = 'İzmir';
    target.managerUserId = 'm1';
    target.managerName = 'Deniz';
    target.counters.overdue = 2;
    target.user.avatarVersion = 'v1';
    api.listStaff.mockResolvedValue(many);
    await mount('MANAGER');
    await act(async () => container.querySelector<HTMLElement>('[class*="pagination-next"] button')!.click());
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    async function type(value: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, value);
        search.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    await type('personel');
    expect(names()[0]).toBe('Personel 0');
    await type('izmir');
    expect(names()).toEqual(['Personel 7']);
    expect(container.querySelector('.staff-late')?.textContent).toContain('2 geciken');
    expect(container.querySelector('.people-list img')?.getAttribute('src')).toBe('/api/users/s-7/avatar?v=v1');
    await type('');
    const [region, manager] = container.querySelectorAll('select');
    await act(async () => { manager.value = 'm1'; manager.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(names()).toEqual(['Personel 7']);
    await act(async () => { region.value = 'Marmara'; region.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(names()).toEqual([]);
    expect(container.textContent).toContain('Filtrelere uygun personel bulunamadı');
    await act(async () => container.querySelector<HTMLButtonElement>('.staff-search button')!.click());
    expect(names()).toHaveLength(6);
    expect(container.querySelector<HTMLButtonElement>('.staff-search button')!.disabled).toBe(true);
    expect(api.listStaff).toHaveBeenCalledTimes(1);
  });

  it('reconciles stale region and manager selections when directory options no longer match', async () => {
    let profiles: StaffProfile[] = [
      { ...activeStaff, region: 'İzmir', managerUserId: 'm1', managerName: 'Deniz' },
      { ...make('s2', 'Mert Öz', true), region: 'Ankara', managerUserId: 'm2', managerName: 'Canan' },
    ];
    api.listStaff.mockImplementation(async () => profiles);
    api.getStaffProfile.mockResolvedValue(profiles[0]);
    await mount('MANAGER');

    const [region, manager] = container.querySelectorAll('select');
    const clearButton = container.querySelector<HTMLButtonElement>('.staff-search button')!;
    expect(clearButton.disabled).toBe(true);

    await act(async () => { region.value = 'İzmir'; region.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { manager.value = 'm1'; manager.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(names()).toEqual(['Ayşe Aktif']);
    expect(clearButton.disabled).toBe(false);

    // Open profile and return after the staff member moved to Ankara under Canan.
    await mount('MANAGER', 'staff-1');
    profiles = [
      { ...activeStaff, region: 'Ankara', managerUserId: 'm2', managerName: 'Canan' },
      { ...make('s2', 'Mert Öz', true), region: 'Ankara', managerUserId: 'm2', managerName: 'Canan' },
    ];
    await mount('MANAGER');

    expect(names()).toEqual(['Ayşe Aktif', 'Mert Öz']);
    expect(container.querySelectorAll('select')[0].value).toBe('');
    expect(container.querySelectorAll('select')[1].value).toBe('');
    expect(container.querySelector<HTMLButtonElement>('.staff-search button')!.disabled).toBe(true);

    // A new employee brings back both choices without the viewer selecting them.
    await mount('MANAGER', 'staff-1');
    profiles = [...profiles, { ...make('s3', 'Ece Yeni', true), region: 'İzmir', managerUserId: 'm1', managerName: 'Deniz' }];
    await mount('MANAGER');
    expect(names()).toEqual(['Ayşe Aktif', 'Mert Öz', 'Ece Yeni']);
    expect(Array.from(container.querySelectorAll('select'), select => select.value)).toEqual(['', '']);
    expect(container.querySelector<HTMLButtonElement>('.staff-search button')!.disabled).toBe(true);
  });

  it('shows six staff per page and resets the page after a status switch', async () => {
    const many = Array.from({ length: 8 }, (_, index) => make(`s-${index}`, `Personel ${index}`, true));
    api.listStaff.mockImplementation(async (status: string) => status === 'inactive' ? [leftStaff] : many);
    await mount('ADMIN');
    expect(names()).toHaveLength(6);
    expect(container.textContent).toContain('Sayfa 1 / 2');
    // Ant 6.7 moved activation to the nested full-size button.
    await act(async () => container.querySelector<HTMLElement>('[class*="pagination-next"] button')!.click());
    expect(names()).toHaveLength(2);
    await act(async () => filter('Pasif').click());
    expect(names()).toEqual(['Bora Ayrılan']);
    expect(container.querySelector('.servora-list-pagination')).toBeNull();
    await act(async () => filter('Aktif').click());
    expect(names()[0]).toBe('Personel 0');
    expect(names()).toHaveLength(6);
  });

  it('keeps the filters visible while hiding previous-filter rows until the new response arrives', async () => {
    let deliver!: (items: StaffProfile[]) => void;
    api.listStaff.mockImplementation((status: string) =>
      status === 'inactive' ? new Promise<StaffProfile[]>((resolve) => { deliver = resolve; }) : Promise.resolve([activeStaff]));
    await mount('ADMIN');
    const activeFilter = filter('Aktif');
    activeFilter.focus();
    await act(async () => filter('Pasif').click());
    expect(filter('Pasif').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual([]);
    expect(container.textContent).toContain('Seçilen personel listesi yükleniyor');
    expect(container.querySelector('.servora-list-pagination')).toBeNull();
    await act(async () => deliver([leftStaff]));
    expect(names()).toEqual(['Bora Ayrılan']);
    expect(container.textContent).not.toContain('Seçilen personel listesi yükleniyor');
  });

});
