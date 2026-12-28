/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobFilters } from '../src/jobs/JobFilters';
import { StaffSelect } from '../src/people/StaffSelect';
import { ApiError, type CurrentUser } from '../src/services/api';
import * as crm from '../src/services/crm-api';
import * as people from '../src/services/people-api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const manager: CurrentUser = {
  id: 'manager', organizationId: 'org', name: 'Yönetici', email: 'm@example.test',
  isActive: true, mustChangePassword: false, role: 'MANAGER', version: 1,
};
const former = { id: 'profile', user: { ...manager, role: 'STAFF', id: 'user', name: 'Bora', isActive: false } } as people.StaffProfile;
const active = { ...former, user: { ...former.user, name: 'Aylin', isActive: true } };

describe('Jobs named filters', () => {
  let host: HTMLDivElement;
  let root: Root;
  const revalidate = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true, addEventListener() {}, removeEventListener() {},
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    revalidate.mockClear();
    vi.spyOn(crm, 'listCustomers').mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderStaff(user: CurrentUser) {
    await act(async () => root.render(<StaffSelect id="staff" user={user} includeInactive
      value="user" onChange={vi.fn()} onRevalidate={revalidate} />));
  }

  async function openFilters(user: CurrentUser) {
    await act(async () => root.render(<JobFilters user={user} filters={{ view: 'list', offset: 0 }}
      onChange={vi.fn()} onApply={vi.fn()} onClear={vi.fn()} onViewChange={vi.fn()}
      boardSupported onRevalidate={revalidate} />));
    await act(async () => host.querySelector<HTMLButtonElement>('.job-more-filters')!.click());
  }

  it('keeps staff out of the directory and allows the independent customer lookup', async () => {
    const list = vi.spyOn(people, 'listStaff').mockResolvedValue([]);
    await openFilters({ ...manager, role: 'STAFF' });
    expect(host.querySelector('#job-assignee')).toBeNull();
    expect(list).not.toHaveBeenCalled();
    expect(host.querySelector('#job-customer')).not.toBeNull();
    expect(crm.listCustomers).toHaveBeenCalledTimes(1);
  });

  it('uses user IDs and limits inactive historical matches to the admin scope', async () => {
    const list = vi.spyOn(people, 'listStaff').mockResolvedValue([former]);
    await renderStaff({ ...manager, role: 'ADMIN' });
    expect(list).toHaveBeenCalledWith('all');
    expect(host.textContent).toContain('Bora · Pasif');
    await renderStaff(manager);
    expect(list).toHaveBeenLastCalledWith('active');
    expect(host.textContent).not.toContain('Bora');
    expect(host.textContent).toContain('Personel bulunamadı');
  });

  it('ignores a late directory response after a viewer change', async () => {
    let finish!: (items: people.StaffProfile[]) => void;
    vi.spyOn(people, 'listStaff').mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([active]);
    await renderStaff({ ...manager, role: 'ADMIN' });
    expect(host.querySelector('input')!.disabled).toBe(true);
    expect(host.textContent).toContain('Personel yükleniyor');
    await renderStaff(manager);
    await act(async () => finish([former]));
    expect(host.textContent).toContain('Aylin');
    expect(host.textContent).not.toContain('Bora');
  });

  it('rejects invalid directory IDs even after collapsing and exposes the error on the combobox', async () => {
    vi.spyOn(people, 'listStaff').mockResolvedValue([active]);
    await openFilters(manager);
    const trigger = host.querySelector<HTMLButtonElement>('.job-more-filters')!;
    const field = host.querySelector<HTMLInputElement>('#job-assignee')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'aylin');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => document.querySelector<HTMLElement>('.ant-select-item-option')!.click());
    await act(async () => trigger.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.job-search-submit')!.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const invalid = host.querySelector('#job-assignee')!;
    expect(invalid.getAttribute('aria-invalid')).toBe('true');
    expect(invalid.getAttribute('aria-describedby')).toBe('job-assignee-error');
    expect(host.querySelector('#job-assignee-error')?.textContent).toContain('Listeden geçerli bir personel');
  });

  it('retries a failed directory lookup without changing the selection', async () => {
    const list = vi.spyOn(people, 'listStaff').mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([active]);
    await renderStaff(manager);
    expect(host.textContent).toContain('Personel listesi yüklenemedi');
    await act(async () => host.querySelector<HTMLButtonElement>('.field-error button')!.click());
    expect(list).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('Aylin');
  });

  it.each([401, 403])('handles directory HTTP %i without displaying options', async status => {
    vi.spyOn(people, 'listStaff').mockRejectedValue(new ApiError(status, 'ACCESS', 'private'));
    await renderStaff(manager);
    expect(revalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(status === 401 ? 'Oturum' : 'yetkiniz yok');
    expect(host.querySelector('input')!.disabled).toBe(true);
    expect(host.textContent).not.toContain('private');
  });

  it.each([401, 403])('handles customer HTTP %i independently and retries on demand', async status => {
    vi.mocked(crm.listCustomers).mockRejectedValueOnce(new ApiError(status, 'ACCESS', 'private'));
    await openFilters({ ...manager, role: 'STAFF' });
    expect(revalidate).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    expect(host.querySelector('#job-customer')).toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(status === 401 ? 'Oturum' : 'yetkiniz yok');
    await act(async () => host.querySelector<HTMLButtonElement>('.field-error button')!.click());
    expect(host.querySelector('#job-customer')).not.toBeNull();
    expect(crm.listCustomers).toHaveBeenCalledTimes(2);
  });
});
