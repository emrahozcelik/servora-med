/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routeTestAdmin, renderWithRoute } from './route-test-helpers';
import { ApiError } from '../src/services/api';
import * as api from '../src/services/crm-api';
import { ContactDetailScreen } from '../src/ContactManagement';
import { compareFields } from '../src/ContactComparison';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock('../src/services/crm-api', async importOriginal => ({
  ...await importOriginal<typeof api>(), getContact: vi.fn(), getCustomer: vi.fn(),
  updateContact: vi.fn(), makePrimaryContact: vi.fn(), deleteContact: vi.fn(),
}));

const initial = {
  id: 'contact-1', customerId: 'customer-1', organizationId: routeTestAdmin.organizationId,
  name: 'Deniz', title: 'Dr', phone: '10', email: 'd@example.test',
  isPrimary: false, isActive: true, hasOperationHistory: false, version: 1,
};
const latest = { ...initial, phone: '34', email: 'e@example.test', version: 2 };
const conflict = new ApiError(409, 'VERSION_CONFLICT', 'Changed');
const get = vi.mocked(api.getContact);
const save = vi.mocked(api.updateContact);

describe('Contact review', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(async () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    get.mockResolvedValue(initial);
    vi.mocked(api.getCustomer).mockResolvedValue({ id: initial.customerId, name: 'Klinik' } as api.Customer);
    await renderWithRoute(root, '/customers/customer-1/contacts/contact-1',
      <ContactDetailScreen customerId={initial.customerId} contactId={initial.id} user={routeTestAdmin} canManage />);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.resetAllMocks();
  });
  const field = (name: string) => host.querySelector<HTMLInputElement>('#contact-' + name)!;
  const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
  const click = async (label: string) => act(async () => button(label).click());
  async function loseWrite(error: Error = conflict) {
    field('phone').value = '22';
    field('title').value = 'Director';
    save.mockRejectedValueOnce(error);
    await click('Bilgileri kaydet');
  }

  it('treats intentional clearing as a change and uses server email equivalence', () => {
    const rows = compareFields(initial, { ...initial, email: ' D@example.test ', phone: '' }, latest);
    expect(rows.map(row => row.source)).toEqual(['same', 'same', 'choose', 'latest']);
    expect(compareFields(initial, latest, latest).every(row => row.source === 'same')).toBe(true);
  });
  it('preserves a draft across failed reads, back, transfer and a second conflict', async () => {
    await loseWrite();
    get.mockRejectedValueOnce(new Error()).mockResolvedValue(latest);
    await click('Değişiklikleri karşılaştır');
    expect(field('phone').value).toBe('22');
    for (const label of ['Bilgileri kaydet','Birincil kişi yap','Kalıcı olarak sil']) expect(button(label).disabled).toBe(true);
    await act(async () => host.querySelector('form')!.requestSubmit());
    expect(save).toHaveBeenCalledTimes(1);
    await click('Değişiklikleri karşılaştır');
    expect(host.querySelectorAll('input:checked')).toHaveLength(0);
    expect(button('Forma aktar').disabled).toBe(false);
    await click('Forma aktar');
    expect(document.activeElement).toBe(host.querySelector('input[type=radio]'));
    expect(host.querySelector('.field-error')?.textContent).toContain('Telefon');
    expect(save).toHaveBeenCalledTimes(1);
    await click('Taslağa dön');
    expect(field('title').value).toBe('Director');
    for (const name of ['name', 'title', 'email', 'phone']) {
      expect(field(name).readOnly || field(name).disabled).toBe(false);
    }
    field('title').value = 'Head';
    for (const label of ['Bilgileri kaydet','Birincil kişi yap','Kalıcı olarak sil']) expect(button(label).disabled).toBe(true);
    await act(async () => host.querySelector('form')!.requestSubmit());
    expect(save).toHaveBeenCalledTimes(1);
    await click('Değişiklikleri karşılaştır');
    await act(async () => host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());
    await click('Forma aktar');
    expect(save).toHaveBeenCalledTimes(1);
    expect(field('phone').value).toBe('34');
    expect(field('email').value).toBe(latest.email);
    save.mockRejectedValueOnce(conflict);
    await click('Bilgileri kaydet');
    expect(save).toHaveBeenLastCalledWith(initial.customerId, initial.id, expect.objectContaining({ expectedVersion: 2, title: 'Head' }));
    expect(field('title').value).toBe('Head');
    expect(button('Kalıcı olarak sil').disabled).toBe(true);
  });
  it('focuses the first unresolved group on each attempt and distinguishes cleared from initially empty', async () => {
    field('title').value = '';
    field('phone').value = '22';
    save.mockRejectedValueOnce(conflict);
    await click('Bilgileri kaydet');
    get.mockResolvedValue({ ...latest, title: 'Manager' });
    await click('Değişiklikleri karşılaştır');
    expect(host.textContent).toContain('Temizlendi');
    await click('Forma aktar');
    const title = host.querySelector<HTMLInputElement>('input[name=title]')!;
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(title.getAttribute('aria-describedby')!)?.textContent).toContain('unvan');
    await act(async () => title.click());
    expect(title.hasAttribute('aria-invalid')).toBe(false);
    await click('Forma aktar');
    expect(document.activeElement).toBe(host.querySelector('input[name=phone]'));
    expect(title.checked).toBe(true);
    await act(async () => host.querySelector<HTMLInputElement>('input[name=phone]')!.click());
    await click('Forma aktar');
    expect(field('title').value).toBe('');
    expect(save).toHaveBeenCalledTimes(1);
    get.mockResolvedValue({ ...latest, title: null, version: 3 });
    save.mockRejectedValueOnce(conflict);
    await click('Bilgileri kaydet');
    await click('Değişiklikleri karşılaştır');
    await click('Forma aktar');
    field('title').value = 'Dr';
    save.mockRejectedValueOnce(conflict);
    await click('Bilgileri kaydet');
    get.mockResolvedValue({ ...latest, title: 'Manager', version: 4 });
    await click('Değişiklikleri karşılaştır');
    expect(host.textContent).toContain('Başlangıçta boş');
    expect(host.textContent).not.toContain('Temizlendi');
  });
  it('does not use an equal read as proof or send a second mutation', async () => {
    await loseWrite(new Error());
    get.mockResolvedValue({ ...latest, title: 'Director', phone: '22' });
    await click('Güncel kaydı kontrol et');
    await click('Forma aktar');
    await click('Bilgileri kaydet');
    expect(save).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Yeni bir kayıt gönderilmedi');
  });
  it('rejects a foreign identity and removes sensitive data after denial', async () => {
    await loseWrite();
    get.mockResolvedValueOnce({ ...latest, organizationId: 'foreign', name: 'Foreign' })
      .mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Forbidden'));
    await click('Değişiklikleri karşılaştır');
    expect(host.textContent).not.toContain('Foreign');
    expect(button('Bilgileri kaydet').disabled).toBe(true);
    await click('Değişiklikleri karşılaştır');
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).not.toContain(initial.name);
  });
  it('preserves the unsaved draft when deletion conflicts instead of auto-reloading', async () => {
    field('title').value = 'Director';
    vi.mocked(api.deleteContact).mockRejectedValueOnce(conflict);
    await click('Kalıcı olarak sil');
    const confirm = [...document.querySelectorAll('button')].find(b => b.closest('[role=dialog],[role=alertdialog]') && b.textContent === 'Kalıcı olarak sil');
    await act(async () => confirm!.click());
    expect(get).toHaveBeenCalledTimes(1);
    expect(field('title').value).toBe('Director');
    expect(button('Kalıcı olarak sil').disabled).toBe(true);
  });
});
