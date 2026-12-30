/** @vitest-environment jsdom */
import { act, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubMatchMedia } from './helpers/match-media';
import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import { UnsavedChangesProvider } from '../src/navigation/unsaved-changes';
import { ContactRoute, CustomerRoute } from '../src/AppRouter';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { Contact, CustomerDetail } from '../src/services/crm-api';

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  ResizeObserver: TestResizeObserver,
});

const crm = vi.hoisted(() => ({
  getCustomerEnrichmentScope: vi.fn(), enrichCustomer: vi.fn(), createEnrichmentContact: vi.fn(),
  getCustomer: vi.fn(), getContact: vi.fn(), updateCustomer: vi.fn(), updateContact: vi.fn(),
  activateCustomer: vi.fn(), deactivateCustomer: vi.fn(), activateContact: vi.fn(), deactivateContact: vi.fn(),
  makePrimaryContact: vi.fn(), createContact: vi.fn(), deleteCustomer: vi.fn(),
}));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));

vi.mock('../src/services/crm-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/crm-api')>(), ...crm,
}));
vi.mock('../src/services/people-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/services/people-api')>(), ...people,
}));

const manager: CurrentUser = { id: 'manager-1', organizationId: 'org-1', name: 'Murat', email: 'murat@example.com', role: 'MANAGER', mustChangePassword: false };
const admin: CurrentUser = { ...manager, id: 'admin-1', role: 'ADMIN' };

function customer(id: string, name: string, version = 1): CustomerDetail {
  return { id, organizationId: 'org-1', name, customerType: 'clinic', taxNumber: null, phone: null, email: null,
    city: null, district: null, address: null, assignedStaffUserId: null, assignedStaffName: null, status: 'active', version,
    primaryContact: null, contacts: [], hasOperationHistory: false, openJobCount: 0, completedJobCount: 0 };
}

function contact(id: string, name: string, isPrimary = false, version = 1): Contact {
  return { id, organizationId: 'org-1', customerId: 'customer-1', name, title: null, phone: null, email: null, isPrimary, isActive: true, version };
}

function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((next, fail) => { resolve = next; reject = fail; });
  return { promise, resolve, reject };
}

/** Mirrors real typing: native value setter + bubbling input event. */
function setNativeValue(element: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

async function settle() {
  await act(async () => {
    await vi.dynamicImportSettled();
    await Promise.resolve();
  });
}

describe('CRM detail screen concurrency', () => {
  let root: Root; let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks(); people.listStaff.mockResolvedValue([]); crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:false,canCreateContact:false});
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });

  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.restoreAllMocks(); });

  async function render(router: any) {
    await act(async () => {
      root.render(<Suspense fallback={null}><RouterProvider router={router} /></Suspense>);
      await vi.dynamicImportSettled();
    });
  }

  it('remounts on route identity and rejects the late response from the previous Customer', async () => {
    const first = deferred<CustomerDetail>(); const second = deferred<CustomerDetail>();
    crm.getCustomer.mockImplementation((id: string) => id === 'customer-a' ? first.promise : second.promise);
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-a'] });
    await render(router);
    await act(async () => { await router.navigate('/customers/customer-b'); });
    await settle();
    expect(container.textContent).toContain('Müşteri detayı yükleniyor'); expect(container.textContent).not.toContain('A Kliniği');
    await act(async () => second.resolve(customer('customer-b', 'B Kliniği')));
    expect(container.textContent).toContain('B Kliniği');
    await act(async () => first.resolve(customer('customer-a', 'A Kliniği')));
    expect(container.textContent).toContain('B Kliniği'); expect(container.textContent).not.toContain('A Kliniği');
  });

  it('ignores a mutation result after navigation to another Customer', async () => {
    const update = deferred<CustomerDetail>();
    crm.getCustomer.mockImplementation((id: string) => Promise.resolve(customer(id, id === 'customer-a' ? 'A Kliniği' : 'B Kliniği')));
    crm.updateCustomer.mockReturnValue(update.promise);
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-a'] });
    await render(router);
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    await act(async () => (container.querySelector('.record-form') as HTMLFormElement).requestSubmit());
    await act(async () => { await router.navigate('/customers/customer-b'); }); await settle();
    await act(async () => update.resolve(customer('customer-a', 'A Kliniği güncel', 2)));
    expect(container.textContent).toContain('B Kliniği'); expect(container.textContent).not.toContain('Müşteri bilgileri güncellendi.');
  });

  it('preserves and blocks stale Customer input until current values are explicitly loaded', async () => {
    crm.getCustomer.mockResolvedValueOnce(customer('customer-1', 'Eski Klinik', 1)).mockResolvedValueOnce(customer('customer-1', 'Güncel Klinik', 2));
    crm.updateCustomer.mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Güncel değil.'));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    const name = container.querySelector('#detail-customer-name') as HTMLInputElement; name.value = 'Benim değişikliğim';
    await act(async () => (container.querySelector('.record-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(name.value).toBe('Benim değişikliğim');
    expect((container.querySelector('.record-form .primary-button') as HTMLButtonElement).disabled).toBe(true);
    const reload = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Güncel değerleri yükle')!;
    await act(async () => reload.click()); await settle();
    expect((container.querySelector('#detail-customer-name') as HTMLInputElement).value).toBe('Güncel Klinik');
  });

  it('does not render customer lifecycle commands on the detail screen', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 1));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    expect(container.textContent).not.toContain('Müşteriyi pasifleştir');
    expect(container.textContent).not.toContain('Müşteriyi aktifleştir');
    expect(container.textContent).not.toContain('Müşteri durumu');
  });

  it('lets an Admin cancel pristine Customer deletion without sending a request', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 4));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={admin} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('Bu müşteri için operasyon geçmişi bulunmuyor.');
    const cancel = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((button) => button.textContent === 'Vazgeç')!;
    await act(async () => cancel.click());
    expect(crm.deleteCustomer).not.toHaveBeenCalled();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('confirms one permanent-delete request with the current Customer version', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 7));
    crm.deleteCustomer.mockResolvedValue(undefined);
    const router = createMemoryRouter([
      { path: '/customers/:customerId', element: <CustomerRoute user={admin} /> },
      { path: '/customers', element: <div>Müşteri listesi</div> },
    ], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    const confirm = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kalıcı olarak sil')!;
    await act(async () => confirm.click()); await settle();
    expect(crm.deleteCustomer).toHaveBeenCalledTimes(1);
    expect(crm.deleteCustomer).toHaveBeenCalledWith('customer-1', 7);
    expect(router.state.location.pathname).toBe('/customers');
    expect(router.state.location.state).toMatchObject({ customerNotice: 'Demo Klinik kalıcı olarak silindi.' });
  });

  it('UI-GUARD-001 phase 5: a delete during an unsaved edit leaves without holding the redirect', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 7));
    crm.deleteCustomer.mockResolvedValue(undefined);
    const router = createMemoryRouter([{
      path: '*',
      element: <UnsavedChangesProvider><Routes>
        <Route path="/customers/:customerId" element={<CustomerRoute user={admin} />} />
        <Route path="/customers" element={<div>Müşteri listesi</div>} />
      </Routes></UnsavedChangesProvider>,
    }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const summary = Array.from(container.querySelectorAll('summary')).find((node) => node.textContent === 'Genel bilgileri düzenle')!;
    await act(async () => summary.click());
    const name = container.querySelector<HTMLInputElement>('.customer-edit-disclosure input[name="name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'Demo Klinik A.Ş.');
      name.dispatchEvent(new Event('input', { bubbles: true }));
      // Uncontrolled fields are measured in the next task (form-changes.ts).
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => { void router.navigate('/elsewhere'); });
    expect(document.querySelector('.unsaved-changes-guard [role="dialog"]')).not.toBeNull();
    const stay = Array.from(document.querySelectorAll<HTMLButtonElement>('.unsaved-changes-guard button'))
      .find((button) => button.textContent?.trim() === 'Düzenlemeye devam et')!;
    await act(async () => stay.click());

    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('.unsaved-changes-guard'))!;
    await act(async () => confirm.click()); await settle();
    expect(crm.deleteCustomer).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.unsaved-changes-guard [role="dialog"]')).toBeNull();
    expect(router.state.location.pathname).toBe('/customers');
  });

  it('prevents duplicate permanent-delete requests while confirmation is pending', async () => {
    const deletion = deferred<void>();
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 3));
    crm.deleteCustomer.mockReturnValue(deletion.promise);
    const router = createMemoryRouter([
      { path: '/customers/:customerId', element: <CustomerRoute user={admin} /> },
      { path: '/customers', element: <div>Müşteri listesi</div> },
    ], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    const confirm = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kalıcı olarak sil')!;
    await act(async () => { confirm.click(); confirm.click(); });
    expect(crm.deleteCustomer).toHaveBeenCalledTimes(1);
    expect((container.querySelector('[role="dialog"]')?.querySelector('.destructive-button') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => deletion.resolve());
  });

  it('refreshes and removes the delete action after an operation-history race', async () => {
    crm.getCustomer
      .mockResolvedValueOnce(customer('customer-1', 'Demo Klinik', 3))
      .mockResolvedValueOnce({ ...customer('customer-1', 'Demo Klinik', 3), hasOperationHistory: true });
    crm.deleteCustomer.mockRejectedValue(new ApiError(
      409, 'CUSTOMER_HAS_OPERATION_HISTORY',
      'Bu müşteri geçmiş iş veya teslimat kayıtlarında kullanıldığı için silinemez.',
    ));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={admin} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    const confirm = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kalıcı olarak sil')!;
    await act(async () => confirm.click()); await settle();
    expect(crm.deleteCustomer).toHaveBeenCalledTimes(1);
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Bu müşteri operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.');
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Kalıcı olarak sil')).toBe(false);
  });

  it('refreshes current values without retrying after a Customer version conflict', async () => {
    const initial = { ...customer('customer-1', 'Eski Klinik', 3), contacts: [contact('contact-1', 'Dr. Ayşe')] };
    const current = { ...customer('customer-1', 'Güncel Klinik', 4), contacts: [contact('contact-1', 'Dr. Ayşe')] };
    crm.getCustomer.mockResolvedValueOnce(initial).mockResolvedValueOnce(current);
    crm.deleteCustomer.mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Kayıt başka bir kullanıcı tarafından güncellendi.', false, { currentVersion: 4 }));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={admin} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Kalıcı olarak sil' && !button.closest('[role="dialog"]'))!;
    await act(async () => trigger.click());
    const confirm = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kalıcı olarak sil')!;
    await act(async () => confirm.click()); await settle();
    expect(crm.deleteCustomer).toHaveBeenCalledTimes(1);
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Güncel Klinik');
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    expect((container.querySelector('#detail-customer-name') as HTMLInputElement).value).toBe('Güncel Klinik');
    expect(container.textContent).toContain('Dr. Ayşe');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Müşteri başka bir kullanıcı tarafından güncellendi');
  });

  it('returns focus to the Contact create trigger after a successful inline create', async () => {
    vi.useFakeTimers(); crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik'));
    crm.createContact.mockResolvedValue(contact('contact-3', 'Dr. Deniz'));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router);
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'İlgili kişi ekle')!;
    await act(async () => trigger.click());
    const name = container.querySelector('#new-contact-name') as HTMLInputElement; name.value = 'Dr. Deniz';
    await act(async () => (container.querySelector('.inline-record-form form') as HTMLFormElement).requestSubmit()); await settle();
    await act(async () => vi.runAllTimers());
    expect(document.activeElement).toBe(trigger); expect(container.textContent).toContain('İlgili kişi eklendi.');
  });

  it('moves focus to the permanent command region after make-primary removes its trigger', async () => {
    vi.useFakeTimers();
    const secondary = contact('contact-2', 'Selin Ak');
    crm.getContact.mockResolvedValue(secondary); crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik'));
    crm.makePrimaryContact.mockResolvedValue({ contact: { ...secondary, isPrimary: true, version: 2 }, previousPrimaryContactId: 'contact-1' });
    const router = createMemoryRouter([{ path: '/customers/:customerId/contacts/:contactId', element: <ContactRoute user={manager} /> }], { initialEntries: ['/customers/customer-1/contacts/contact-2'] });
    await render(router);
    (container.querySelector('#contact-name') as HTMLInputElement).value = 'Kaydedilmemiş kişi adı';
    const trigger = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Birincil kişi yap')!;
    await act(async () => trigger.click());
    expect(crm.makePrimaryContact).not.toHaveBeenCalled();
    const confirm = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button !== trigger && button.textContent === 'Birincil kişi yap')!;
    expect(confirm).toBeTruthy();
    await act(async () => confirm.click()); await settle();
    expect(crm.makePrimaryContact).toHaveBeenCalledTimes(1);
    await act(async () => vi.runAllTimers());
    expect(document.activeElement).toBe(container.querySelector('.record-commands'));
    expect((container.querySelector('#contact-name') as HTMLInputElement).value).toBe('Kaydedilmemiş kişi adı');
    expect(container.textContent).not.toContain('Birincil kişi yap');
  });

  it('rejects an invalid or whitespace-only contact edit before calling the API', async () => {
    const secondary = { ...contact('contact-2', 'Selin Ak'), title: 'Sekreter', phone: '05000000000' };
    crm.getContact.mockResolvedValue(secondary);
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik'));
    const router = createMemoryRouter(
      [{ path: '/customers/:customerId/contacts/:contactId', element: <ContactRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1/contacts/contact-2'] },
    );
    await render(router); await settle();

    const name = container.querySelector('#contact-name') as HTMLInputElement;
    const email = container.querySelector('#contact-email') as HTMLInputElement;
    const form = container.querySelector('form.record-form') as HTMLFormElement;
    name.value = '   ';
    await act(async () => form.requestSubmit());
    expect(crm.updateContact).not.toHaveBeenCalled();
    expect(container.querySelector('#contact-name-error')?.textContent).toBe('Ad soyad zorunludur.');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(name);

    await act(async () => setNativeValue(name, 'Selin Ak'));
    email.value = 'sekreter@example.test';
    expect(container.querySelector('#contact-name-error')).toBeNull();
    email.value = 'bozuk';
    await act(async () => form.requestSubmit());
    expect(crm.updateContact).not.toHaveBeenCalled();
    expect(container.querySelector('#contact-email-error')?.textContent).toBe('Geçerli bir e-posta adresi girin.');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(name.getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(email);
  });

  it('sends cleared optional contact fields as null and shows the pending save label', async () => {
    const secondary = {
      ...contact('contact-2', 'Selin Ak'), title: 'Sekreter', phone: '05000000000', email: 'sekreter@example.test',
    };
    const saved = contact('contact-2', 'Selin Ak', false, 2);
    const save = deferred<Contact>();
    crm.getContact.mockResolvedValue(secondary);
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik'));
    crm.updateContact.mockReturnValue(save.promise);
    const router = createMemoryRouter(
      [{ path: '/customers/:customerId/contacts/:contactId', element: <ContactRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1/contacts/contact-2'] },
    );
    await render(router); await settle();

    (container.querySelector('#contact-title') as HTMLInputElement).value = '';
    (container.querySelector('#contact-phone') as HTMLInputElement).value = '';
    (container.querySelector('#contact-email') as HTMLInputElement).value = '';
    await act(async () => (container.querySelector('form.record-form') as HTMLFormElement).requestSubmit());

    expect(crm.updateContact).toHaveBeenCalledTimes(1);
    expect(crm.updateContact).toHaveBeenCalledWith('customer-1', 'contact-2', {
      expectedVersion: 1, name: 'Selin Ak', title: null, phone: null, email: null,
    });
    const pendingSave = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Kaydediliyor…');
    expect(pendingSave).toBeTruthy();
    expect(pendingSave?.disabled).toBe(true);

    await act(async () => save.resolve(saved)); await settle();
    const status = container.querySelector('.contact-fields-heading [role="status"]')!;
    expect(status.textContent).toBe('Kaydedildi');
    expect(container.querySelector('.success-message')).toBeNull();
    const title = container.querySelector<HTMLInputElement>('#contact-title')!;
    title.focus();
    await act(async () => {
      title.value = 'Yeni taslak';
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(status.textContent).toBe('');
    expect(document.activeElement).toBe(title);
    expect(crm.updateContact).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Bilgileri kaydet');
  });

  it('prevents duplicate make-primary commands while confirmation is pending', async () => {
    const command = deferred<{ contact: Contact; previousPrimaryContactId: string | null }>();
    const secondary = contact('contact-2', 'Selin Ak');
    crm.getContact.mockResolvedValue(secondary);
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik'));
    crm.makePrimaryContact.mockReturnValue(command.promise);
    const router = createMemoryRouter(
      [{ path: '/customers/:customerId/contacts/:contactId', element: <ContactRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1/contacts/contact-2'] },
    );
    await render(router);

    const trigger = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Birincil kişi yap')!;
    await act(async () => trigger.click());
    expect(crm.makePrimaryContact).not.toHaveBeenCalled();

    const confirm = Array.from(document.body.querySelectorAll('button'))
      .find((button) => button !== trigger && button.textContent === 'Birincil kişi yap')!;
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    expect(crm.makePrimaryContact).toHaveBeenCalledTimes(1);

    await act(async () => command.resolve({
      contact: { ...secondary, isPrimary: true, version: 2 },
      previousPrimaryContactId: 'contact-1',
    }));
  });
  it('uses the server scope and dedicated action for STAFF rather than generic PATCH and restores opener focus', async()=>{
    const staff={...manager,id:'staff-1',role:'STAFF' as const};const current=customer('customer-1','Synthetic clinic');
    crm.getCustomer.mockResolvedValue(current);crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    crm.enrichCustomer.mockResolvedValue({...current,city:'İzmir',version:2});
    const router=createMemoryRouter([{path:'/customers/:customerId',element:<CustomerRoute user={staff}/>}],{initialEntries:['/customers/customer-1']});
    await render(router);await settle();
    const opener=Array.from(container.querySelectorAll('button')).find(b=>b.textContent==='Bilgileri tamamla');expect(opener).toBeTruthy();
    await act(async()=>opener!.click());
    (container.querySelector('[name="city"]') as HTMLInputElement).value='İzmir';
    await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();
    expect(crm.enrichCustomer).toHaveBeenCalledWith('customer-1',{expectedVersion:1,phone:null,email:null,city:'İzmir',district:null,address:null});
    expect(crm.updateCustomer).not.toHaveBeenCalled();
    expect(container.textContent).toContain('İletişim bilgileri güncellendi.');
    await act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
    expect(document.activeElement).toBe(Array.from(container.querySelectorAll('button')).find(b=>b.textContent==='Bilgileri tamamla'));
  });

  const staffUser={...manager,id:'staff-1',role:'STAFF' as const};
  function staffRouter(){return createMemoryRouter([{path:'/customers/:customerId',element:<CustomerRoute user={staffUser}/>}],{initialEntries:['/customers/customer-1']});}
  const button=(text:string)=>Array.from(container.querySelectorAll('button')).find(b=>b.textContent===text)!;
  const visitId = (n: number) => '12345678-1234-4567-8123-' + String(n).padStart(12, '0');
  function visit(n: number, patch: Record<string, unknown> = {}) {
    return {
      id: visitId(n), title: 'Ziyaret ' + n, version: 2, assignedTo: visitId(99), assigneeName: 'Can',
      status: 'COMPLETED', engagementKind: 'FOLLOW_UP', scheduledAt: '2026-12-16T09:00:00Z',
      scheduledEndsAt: null, source: 'NON_ROUTINE', cycle: null, ...patch,
    };
  }
  async function historyScreen(user: CurrentUser, response: (url: string) => Response | Promise<Response>) {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Klinik'));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (!String(url).includes('/visit-history?')) return new Response(null, { status: 404 });
      expect(init?.cache).toBe('no-store');
      return response(String(url));
    });
    await render(createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={{ ...user, id: visitId(99), isActive: true }} /> }],
      { initialEntries: ['/customers/customer-1'] }));
    await settle();
  }

  it.each([staffUser, manager, admin])('shows only server-scoped visit groups and permitted cards for $role', async user => {
    const current = { id: visitId(10), state: 'ACTIVE', current: true };
    const items = [
      visit(1, { source: 'HISTORICAL_MEMBER', cycle: { ...current, current: false } }),
      visit(2, { source: 'ACTIVE_MEMBER', status: 'ACCEPTED', cycle: current }),
      visit(3, { source: 'HISTORICAL_MEMBER', cycle: { id: visitId(11), state: 'ENDED', current: false } }),
      visit(4, { source: 'ROUTINE_ROOT', status: 'CANCELLED', engagementKind: 'CUSTOMER_VISIT' }),
      visit(5), visit(6, { source: 'UNKNOWN_LEGACY', engagementKind: null }),
    ];
    await historyScreen(user, url => {
      expect(url).toBe('/api/job-cards/customers/customer-1/visit-history?limit=6&offset=0');
      return Response.json({ items, total: 6, limit: 6, offset: 0 });
    });
    const section = container.querySelector('[aria-labelledby="visit-history-title"]')!;
    expect(section).toBeTruthy();
    expect(section.querySelectorAll('ul > li')).toHaveLength(5);
    expect(section.querySelector('a')?.getAttribute('href')).toBe('/jobs/' + visitId(2));
    expect(section.querySelectorAll('a')).toHaveLength(6);
    for (const label of ['Sürüyor', 'Sonlandırıldı', 'İlk ziyaret iptal edildi', 'Tek seferlik takip',
      'Eski kaydın rutin bağlantısı doğrulanamadı']) expect(section.textContent).toContain(label);
    expect(section.textContent).not.toContain(current.id);
    expect(section.querySelector('form')).toBeNull();
  });

  it('drops visit links and counts when access is lost during paging', async () => {
    stubMatchMedia();
    try {
      const next = deferred<Response>();
      const reads: string[] = [];
      await historyScreen(manager, url => {
        reads.push(url);
        if (reads.length > 1) return next.promise;
        return Response.json({ items: Array.from({ length: 6 }, (_, i) => visit(i + 1)), total: 7, limit: 6, offset: 0 });
      });
      const section = container.querySelector('[aria-labelledby="visit-history-title"]')!;
      expect(section.querySelectorAll('a')).toHaveLength(6);
      await act(async () => section.querySelector<HTMLElement>('[aria-label="Sonraki sayfa"] button')!.click());
      expect(reads.at(-1)).toMatch(/limit=6&offset=6$/);
      expect(section.querySelector('a')).toBeNull();
      await act(async () => next.resolve(new Response(null, { status: 403 })));
      expect(container.querySelector('#visit-history-title')).toBeNull();
      expect(container.textContent).not.toContain('Ziyaret 1');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps a visible past visit read-only when its active tip is outside the page', async () => {
    const past = visit(8, { source: 'HISTORICAL_MEMBER', cycle: { id: visitId(10), current: false, state: 'ACTIVE' } });
    await historyScreen(staffUser, () => Response.json({ items: [past], total: 1, limit: 6, offset: 0 }));
    const section = container.querySelector('[aria-labelledby="visit-history-title"]')!;
    expect(section.textContent).toContain('Geçmiş ziyaret');
    expect(section.textContent).not.toContain('Sonlandırıldı');
    expect(section.querySelectorAll('a')).toHaveLength(1);
    expect(section.querySelector('a')?.getAttribute('href')).toBe('/jobs/' + past.id);
    expect(section.querySelector('button')).toBeNull();
  });

  it.each(['wrong-owner', 'wrong-cycle', 'duplicate', 'wrong-page', 'integrity', 'denied', 'missing', 'empty'] as const)(
    'keeps private visit history out of invalid and unavailable pages (%s)', async mode => {
      const row = visit(1, mode === 'wrong-owner' ? { assignedTo: visitId(98) } : mode === 'wrong-cycle'
        ? { source: 'ACTIVE_MEMBER', cycle: { id: visitId(12), state: 'ENDED', current: true } } : {});
      const items = mode === 'empty' ? [] : mode === 'duplicate' ? [row, row] : [row];
      let reads = 0;
      await historyScreen(staffUser, () => {
        reads++;
        if (mode === 'integrity') return Response.json({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION', error: 'private' }, { status: 500 });
        if (mode === 'denied' || mode === 'missing') return new Response(null, { status: mode === 'denied' ? 403 : 404 });
        return Response.json({ items, total: items.length, limit: 6, offset: mode === 'wrong-page' ? 6 : 0 });
      });
      expect(reads).toBe(1);
      expect(container.textContent).not.toContain('Ziyaret 1');
      expect(container.textContent).not.toContain('private');
      expect(container.querySelector('a[href="/jobs/' + row.id + '"]')).toBeNull();
      if (mode === 'missing' || mode === 'denied') expect(container.querySelector('#visit-history-title')).toBeNull();
      else expect(container.textContent).toContain(mode === 'empty' ? 'Görüntüleyebileceğiniz ziyaret döngüsü yok'
        : 'Ziyaret geçmişi doğrulanamadı');
    });

  it.each(['prospect', 'active', 'inactive'] as const)('scopes STAFF follow-up discovery for a %s customer', async status => {
    const user = { ...staffUser, isActive: true };
    crm.getCustomer.mockResolvedValue({ ...customer('customer-1', 'Clinic'), status, assignedStaffUserId: user.id });
    const reads: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
      if (!String(url).includes('/follow-up-plans?')) return new Response(null, { status: 404 });
      reads.push(String(url).split('?')[0]);
      return Response.json({ total: 1, limit: 6, offset: 0, items: [{
        id: 'my-card', title: 'Klinik takibi', version: 2, status: 'NEW', assignedTo: user.id, assigneeName: user.name,
        source: 'ACTIVE_MEMBER', visitCycle: { id: 'my-cycle', version: 1 }, nextStep: 'REVIEW_EARLIER_TIME',
        followUpInstructions: 'Kontrol', scheduledAt: '2099-03-01T09:00:00Z', scheduledEndsAt: '2099-03-01T10:00:00Z',
      }] }, { headers: { 'x-bring-forward-enabled': 'true' } });
    });
    await render(createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={user} /> }],
      { initialEntries: ['/customers/customer-1'] }));
    await settle();
    const visible = status !== 'inactive';
    expect(reads).toEqual(visible ? ['/api/job-cards/customers/customer-1/follow-up-plans'] : []);
    expect(!!container.querySelector('a[href="/jobs/my-card"]')).toBe(visible);
    expect(!!button('Bu takibi öne al')).toBe(visible);
    expect(button('Yeni ziyaret oluştur')).toBeUndefined();
  });

  it('keeps a visible customer read-only when server scope denies permission, despite assignment projection',async()=>{
    crm.getCustomer.mockResolvedValue({...customer('customer-1','Visible clinic'),assignedStaffUserId:staffUser.id});
    await render(staffRouter());await settle();
    expect(container.querySelector('form')).toBeNull();expect(container.textContent).not.toContain('Bilgileri tamamla');expect(container.textContent).not.toContain('İlgili kişi ekle');
  });
  it('focuses the phone field on open, cancels without mutation and restores focus',async()=>{
    crm.getCustomer.mockResolvedValue(customer('customer-1','Synthetic'));crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    await render(staffRouter());await settle();await act(async()=>button('Bilgileri tamamla').click());
    expect(document.activeElement).toBe(container.querySelector('[name="phone"]'));
    await act(async()=>button('Vazgeç').click());await act(async()=>new Promise(r=>setTimeout(r,10)));
    expect(crm.enrichCustomer).not.toHaveBeenCalled();expect(document.activeElement).toBe(button('Bilgileri tamamla'));
  });
  it('freezes one expected-version request and disables all enrichment controls while pending',async()=>{
    const response=deferred<CustomerDetail>();const current=customer('customer-1','Synthetic');
    crm.getCustomer.mockResolvedValue(current);crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});crm.enrichCustomer.mockReturnValue(response.promise);
    await render(staffRouter());await settle();await act(async()=>button('Bilgileri tamamla').click());
    const form=container.querySelector('form')!;
    await act(async()=>{form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
    expect(crm.enrichCustomer).toHaveBeenCalledTimes(1);
    expect(button('İlgili kişi ekle').disabled).toBe(true);
    expect(Array.from(form.querySelectorAll<HTMLInputElement>('input,textarea,button')).every(e=>e.disabled)).toBe(true);
    await act(async()=>response.resolve({...current,version:2}));
  });
  it('preserves the mounted enrichment draft and focus across background reconciliation', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Synthetic'));
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    const router = staffRouter();
    await act(async () => { root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={router} /></Suspense></RealtimeProvider>); });
    await settle(); await act(async () => button('Bilgileri tamamla').click());
    const address = container.querySelector('[name="address"]') as HTMLTextAreaElement;
    address.value = 'Unsaved address'; address.focus();
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[name="address"]')).toBe(address);
    expect(address.value).toBe('Unsaved address'); expect(document.activeElement).toBe(address);
    expect(button('İletişim bilgilerini kaydet').disabled).toBe(false);
    expect(crm.enrichCustomer).not.toHaveBeenCalled();
  });
  it('preserves drafts on reconnect and fallback, blocking changed server versions until explicit reload', async () => {
    const events = new EventTarget();
    const source = {addEventListener:events.addEventListener.bind(events), removeEventListener:events.removeEventListener.bind(events), close:() => {}};
    const current = customer('customer-1', 'Synthetic'); crm.getCustomer.mockResolvedValue(current);
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => source}><Suspense fallback={null}><RouterProvider router={staffRouter()} /></Suspense></RealtimeProvider>));
    await settle(); await act(async () => button('Bilgileri tamamla').click());
    const city = container.querySelector('[name="city"]') as HTMLInputElement; city.value = 'My draft';
    await act(async () => events.dispatchEvent(new Event('open'))); await settle();
    expect(container.querySelector('[name="city"]')).toBe(city); expect(city.value).toBe('My draft');
    vi.useFakeTimers(); await act(async () => events.dispatchEvent(new Event('error')));
    await act(async () => vi.advanceTimersByTimeAsync(60_000)); await settle();
    expect(container.querySelector('[name="city"]')).toBe(city); expect(city.value).toBe('My draft');
    crm.getCustomer.mockResolvedValue({...current, city:'Server value', version:2});
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(city.value).toBe('My draft'); expect(button('İletişim bilgilerini kaydet').disabled).toBe(true);
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    expect(crm.enrichCustomer).not.toHaveBeenCalled();
    await act(async () => button('Güncel değerleri yükle').click()); await settle();
    await act(async () => button('Bilgileri tamamla').click());
    expect((container.querySelector('[name="city"]') as HTMLInputElement).value).toBe('Server value');
  });
  it('retains a disabled draft on background capability failure and restores it after scope retry', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Synthetic'));
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={staffRouter()} /></Suspense></RealtimeProvider>));
    await settle(); await act(async () => button('Bilgileri tamamla').click());
    const address = container.querySelector('[name="address"]') as HTMLTextAreaElement; address.value = 'Draft';
    crm.getCustomerEnrichmentScope.mockRejectedValueOnce(new ApiError(409, 'VERSION_CONFLICT', 'Busy'));
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(container.querySelector('[name="address"]')).toBe(address); expect(address.value).toBe('Draft'); expect(address.disabled).toBe(true);
    expect(button('İletişim bilgilerini kaydet').disabled).toBe(true);
    await act(async () => button('Yetki kontrolünü tekrar dene').click()); await settle();
    expect(address.value).toBe('Draft'); expect(address.disabled).toBe(false);
  });
  it('does not advance draft version when the editor opens during an in-flight background read', async () => {
    const refresh = deferred<CustomerDetail>(); const current = customer('customer-1', 'Synthetic');
    crm.getCustomer.mockResolvedValueOnce(current).mockReturnValueOnce(refresh.promise);
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={staffRouter()} /></Suspense></RealtimeProvider>));
    await settle(); await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    await act(async () => button('Bilgileri tamamla').click());
    const city = container.querySelector('[name="city"]') as HTMLInputElement; city.value = 'Draft';
    await act(async () => refresh.resolve({...current, city:'Concurrent update', version:2})); await settle();
    expect(city.value).toBe('Draft'); expect(button('İletişim bilgilerini kaydet').disabled).toBe(true);
    expect(container.textContent).not.toContain('Sürüm');
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    expect(crm.enrichCustomer).not.toHaveBeenCalled();
  });
  it('ignores focus reconciliation during a pending save and rejects an older background response', async () => {
    const current = customer('customer-1', 'Synthetic'); const refresh = deferred<CustomerDetail>(); const save = deferred<CustomerDetail>();
    crm.getCustomer.mockResolvedValueOnce(current).mockReturnValueOnce(refresh.promise);
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true}); crm.enrichCustomer.mockReturnValue(save.promise);
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={staffRouter()} /></Suspense></RealtimeProvider>));
    await settle(); await act(async () => button('Bilgileri tamamla').click());
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    (container.querySelector('[name="city"]') as HTMLInputElement).value = 'Saved';
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(crm.getCustomer).toHaveBeenCalledTimes(2); expect(crm.enrichCustomer).toHaveBeenCalledTimes(1);
    await act(async () => save.resolve({...current,city:'Saved',version:2})); await settle();
    await act(async () => refresh.resolve(current)); await settle();
    expect(container.textContent).toContain('Saved'); expect(container.textContent).not.toContain('Sürüm');
  });
  it('preserves a read-only contact draft on scope failure without enabling a contact mutation', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Synthetic'));
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={staffRouter()} /></Suspense></RealtimeProvider>));
    await settle(); await act(async () => button('İlgili kişi ekle').click());
    const name = container.querySelector('[name="name"]') as HTMLInputElement; name.value = 'Contact draft';
    crm.getCustomerEnrichmentScope.mockRejectedValueOnce(new ApiError(409, 'VERSION_CONFLICT', 'Busy'));
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(container.querySelector('[name="name"]')).toBe(name); expect(name.value).toBe('Contact draft'); expect(name.disabled).toBe(true);
    expect(button('İlgili kişiyi ekle').disabled).toBe(true);
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    expect(crm.createEnrichmentContact).not.toHaveBeenCalled();
  });
  it.each([503, 403])('preserves an unsaved assignment across a roster %i and validates it before PATCH', async status => {
    const current = { ...customer('customer-1', 'Synthetic clinic'), assignedStaffUserId: 'a', assignedStaffName: 'Ada' };
    const roster = [{ user: { id: 'a', name: 'Ada' } }, { user: { id: 'b', name: 'Bora' } }];
    crm.getCustomer.mockResolvedValue(current);
    people.listStaff.mockResolvedValue(roster);
    crm.updateCustomer.mockResolvedValueOnce({ ...current, assignedStaffUserId: 'b', version: 2 });
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager}/> }],
      { initialEntries: ['/customers/customer-1'] });
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}>
      <Suspense fallback={null}><RouterProvider router={router}/></Suspense></RealtimeProvider>));
    await settle();
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    const select = container.querySelector<HTMLSelectElement>('#detail-customer-staff')!;
    const phone = container.querySelector<HTMLInputElement>('#detail-customer-phone')!;
    await act(async () => {
      select.value = 'b';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      setNativeValue(phone, 'santral 555');
    });
    async function refresh() {
      await act(async () => window.dispatchEvent(new Event('focus')));
      await settle();
    }
    people.listStaff.mockRejectedValueOnce(new ApiError(status, 'ROSTER', 'Unavailable'));
    await refresh();
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(select.value).toBe('b');
    expect(phone.value).toBe('santral 555');
    expect(button('Bilgileri kaydet').disabled).toBe(true);
    await act(async () => select.form!.requestSubmit());
    expect(crm.updateCustomer).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Bora');
    people.listStaff.mockResolvedValueOnce(roster.slice(0, 1));
    await act(async () => button('Personel listesini yenile').click());
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain('Personel listesi yüklenemedi.');
    expect(select.value).toBe('b');
    expect(button('Bilgileri kaydet').disabled).toBe(true);
    await refresh();
    expect(select.value).toBe('b');
    expect(button('Bilgileri kaydet').disabled).toBe(false);
    await act(async () => button('Bilgileri kaydet').click());
    expect(crm.updateCustomer).toHaveBeenCalledExactlyOnceWith(current.id,
      expect.objectContaining({ assignedStaffUserId: 'b', phone: 'santral 555' }));
    crm.getCustomer.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Denied'));
    await refresh();
    expect(container.textContent).toContain('Müşteriye erişilemiyor');
    expect(container.textContent).not.toContain(current.name);
    expect(container.querySelector('#detail-customer-staff')).toBeNull();
  });

  it('applies same-version contact detail refreshes while preserving the manager editing draft', async () => {
    const current = customer('customer-1', 'Synthetic clinic');
    crm.getCustomer.mockResolvedValueOnce(current).mockResolvedValueOnce({...current, contacts:[contact('contact-new', 'Concurrent contact')]});
    const router = createMemoryRouter([{path:'/customers/:customerId',element:<CustomerRoute user={manager}/>}],{initialEntries:['/customers/customer-1']});
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}><RouterProvider router={router}/></Suspense></RealtimeProvider>));
    await settle(); await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    const name = container.querySelector('[name="name"]') as HTMLInputElement; name.value = 'Unsaved manager draft'; name.focus();
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    expect(container.textContent).toContain('Concurrent contact');
    expect(container.querySelector('[name="name"]')).toBe(name); expect(name.value).toBe('Unsaved manager draft'); expect(document.activeElement).toBe(name);
    expect(container.textContent).not.toContain('Sürüm');
    expect(crm.updateCustomer).not.toHaveBeenCalled();
  });
  it('keeps readable customer details when scope fails and retries only the capability', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Readable clinic'));
    crm.getCustomerEnrichmentScope.mockRejectedValueOnce(new ApiError(409, 'VERSION_CONFLICT', 'Busy witness'))
      .mockResolvedValue({canEnrich:true,canCreateContact:true});
    await render(staffRouter()); await settle();
    expect(container.textContent).toContain('Readable clinic');
    expect(container.textContent).not.toContain('Müşteri yüklenemedi');
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).not.toContain('Bilgileri tamamla');
    await act(async () => button('Yetki kontrolünü tekrar dene').click()); await settle();
    expect(button('Bilgileri tamamla')).toBeTruthy();
    expect(crm.getCustomer).toHaveBeenCalledTimes(1);
    expect(crm.getCustomerEnrichmentScope).toHaveBeenCalledTimes(2);
  });
  it('retains the stale enrichment draft, blocks retry and reloads current scope/version explicitly',async()=>{
    const current=customer('customer-1','Synthetic');crm.getCustomer.mockResolvedValueOnce(current).mockResolvedValueOnce({...current,city:'Latest',version:2});
    crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});crm.enrichCustomer.mockRejectedValue(new ApiError(409,'VERSION_CONFLICT','Changed'));
    await render(staffRouter());await settle();await act(async()=>button('Bilgileri tamamla').click());
    const city=container.querySelector('[name="city"]') as HTMLInputElement;city.value='My draft';
    await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();
    expect(city.value).toBe('My draft');expect(button('İletişim bilgilerini kaydet').disabled).toBe(true);
    await act(async()=>button('Güncel değerleri yükle').click());await settle();await act(async()=>button('Bilgileri tamamla').click());
    expect((container.querySelector('[name="city"]') as HTMLInputElement).value).toBe('Latest');expect(crm.enrichCustomer).toHaveBeenCalledTimes(1);
  });
  it('removes stale mutation affordances after server revokes authorization',async()=>{
    crm.getCustomer.mockResolvedValue(customer('customer-1','Synthetic'));crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});crm.enrichCustomer.mockRejectedValue(new ApiError(403,'FORBIDDEN','Denied'));
    await render(staffRouter());await settle();await act(async()=>button('Bilgileri tamamla').click());
    await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();
    expect(container.querySelector('form')).toBeNull();expect(container.textContent).not.toContain('Bilgileri tamamla');expect(container.textContent).not.toContain('İlgili kişi ekle');expect(container.querySelector('[role="alert"]')).toBeTruthy();
  });
  it('uses scoped contact creation, preserves primary and binds the next enrichment to the returned version',async()=>{
    const primary=contact('primary','Original primary',true),current={...customer('customer-1','Synthetic'),contacts:[primary],primaryContact:{id:primary.id,name:primary.name,title:primary.title}};
    crm.getCustomer.mockResolvedValue(current);crm.getCustomerEnrichmentScope.mockResolvedValue({canEnrich:true,canCreateContact:true});
    crm.createEnrichmentContact.mockResolvedValue({customer:{...current,version:2},contact:contact('new','New secondary')});crm.enrichCustomer.mockResolvedValue({...current,version:3});
    await render(staffRouter());await settle();await act(async()=>button('İlgili kişi ekle').click());
    (container.querySelector('#new-contact-name') as HTMLInputElement).value='New secondary';
    await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();
    expect(crm.createEnrichmentContact).toHaveBeenCalledWith('customer-1',{expectedVersion:1,name:'New secondary',title:null,phone:null,email:null});expect(crm.createContact).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Original primary');await act(async()=>button('Bilgileri tamamla').click());
    await act(async()=>container.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await settle();
    expect(crm.enrichCustomer).toHaveBeenCalledWith('customer-1',expect.objectContaining({expectedVersion:2}));
  });

  it('keeps the folded customer draft guarded across a query change until explicit cancel', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 4));
    const router = createMemoryRouter([{
      path: '*',
      element: <UnsavedChangesProvider><Routes>
        <Route path="/customers/:customerId" element={<CustomerRoute user={manager} />} />
        <Route path="/customers" element={<div>Müşteri listesi</div>} />
      </Routes></UnsavedChangesProvider>,
    }], { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    const toggle = container.querySelector<HTMLElement>('.customer-edit-disclosure > summary')!;
    const field = container.querySelector<HTMLInputElement>('#detail-customer-name')!;
    await act(async () => {
      field.value = 'Taslak Klinik';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    await act(async () => toggle.click());
    expect(toggle.closest('details')?.open).toBe(false);
    expect(container.querySelector('#detail-customer-name')).toBe(field);
    await act(async () => { await router.navigate('/customers/customer-1?history=done'); });
    expect(router.state.location.search).toBe('?history=done');
    await act(async () => { void router.navigate('/customers'); });
    expect(document.querySelector('.unsaved-changes-guard [role="dialog"]')?.textContent).toContain('Kaydedilmemiş');
    const stay = Array.from(document.querySelectorAll<HTMLButtonElement>('.unsaved-changes-guard button'))
      .find(item => item.textContent === 'Düzenlemeye devam et')!;
    await act(async () => stay.click());
    await act(async () => toggle.click());
    expect(toggle.closest('details')?.open).toBe(true);
    expect(container.querySelector<HTMLInputElement>('#detail-customer-name')?.value).toBe('Taslak Klinik');
    await act(async () => button('Vazgeç').click());
    expect(container.querySelector('#detail-customer-name')).toBeNull();
    await act(async () => { await router.navigate('/customers'); });
    expect(router.state.location.pathname).toBe('/customers');
    expect(crm.updateCustomer).not.toHaveBeenCalled();
  });

  it('retains the folded draft and blocks a stale write on realtime version change', async () => {
    crm.getCustomer.mockResolvedValueOnce(customer('customer-1', 'Demo Klinik', 4))
      .mockResolvedValue(customer('customer-1', 'Yeni Klinik', 5));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1?edit=1'] });
    await act(async () => root.render(<RealtimeProvider eventSourceFactory={() => null}><Suspense fallback={null}>
      <RouterProvider router={router} /></Suspense></RealtimeProvider>));
    await settle();
    const toggle = container.querySelector<HTMLElement>('.customer-edit-disclosure > summary')!;
    const field = container.querySelector<HTMLInputElement>('#detail-customer-name')!;
    field.value = 'Taslak Klinik';
    await act(async () => toggle.click());
    await act(async () => window.dispatchEvent(new Event('focus'))); await settle();
    await act(async () => toggle.click());
    expect(container.querySelector('#detail-customer-name')).toBe(field);
    expect(field.value).toBe('Taslak Klinik');
    expect(button('Bilgileri kaydet').disabled).toBe(true);
    await act(async () => field.form!.requestSubmit());
    expect(crm.updateCustomer).not.toHaveBeenCalled();
    await act(async () => button('Güncel değerleri yükle').click()); await settle();
    expect(container.querySelector<HTMLInputElement>('#detail-customer-name')?.value).toBe('Yeni Klinik');
  });

  it('prevents folding while saving and reopens with the stored values after success', async () => {
    const updated = deferred<CustomerDetail>();
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 4));
    crm.updateCustomer.mockReturnValue(updated.promise);
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    const toggle = container.querySelector<HTMLElement>('.customer-edit-disclosure > summary')!;
    const field = container.querySelector<HTMLInputElement>('#detail-customer-name')!;
    field.value = 'Yeni Klinik';
    await act(async () => field.form!.requestSubmit());
    await act(async () => toggle.click());
    expect(toggle.closest('details')?.open).toBe(true);
    await act(async () => updated.resolve(customer('customer-1', 'Yeni Klinik', 5)));
    await settle();
    await act(async () => toggle.click());
    expect(toggle.closest('details')?.open).toBe(false);
    await act(async () => toggle.click());
    expect(container.querySelector<HTMLInputElement>('#detail-customer-name')?.value).toBe('Yeni Klinik');
    expect(crm.updateCustomer).toHaveBeenCalledTimes(1);
  });

  it('opens the management editor from the ?edit=1 deep link and cancels without leaving the Customer', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 4));
    const router = createMemoryRouter([
      { path: '/customers/:customerId', element: <CustomerRoute user={manager} /> },
      { path: '/customers', element: <div>Müşteri listesi</div> },
    ], { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    const name = container.querySelector('#detail-customer-name') as HTMLInputElement;
    expect(name).toBeTruthy(); expect(name.value).toBe('Demo Klinik');
    name.value = 'Kaydedilmemiş taslak';
    await act(async () => button('Vazgeç').click()); await settle();
    expect(router.state.location.pathname).toBe('/customers/customer-1');
    expect(router.state.location.search).toBe('');
    expect(container.textContent).not.toContain('Müşteri listesi');
    expect(container.querySelector('.record-form')).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('.customer-edit-disclosure > summary'));
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    expect((container.querySelector('#detail-customer-name') as HTMLInputElement).value).toBe('Demo Klinik');
  });

  it('keeps the optimistic-lock version out of the customer detail surface', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 9));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }], { initialEntries: ['/customers/customer-1'] });
    await render(router); await settle();
    expect(container.textContent).toContain('Genel bilgiler');
    expect(container.textContent).toContain('Demo Klinik');
    expect(container.textContent).not.toContain('Sürüm');
  });

  it('keeps a conflicted draft until Cancel, then closes and reloads authoritative values', async () => {
    crm.getCustomer.mockResolvedValueOnce(customer('customer-1', 'Eski Klinik', 3))
      .mockResolvedValueOnce(customer('customer-1', 'Güncel Klinik', 4));
    crm.updateCustomer.mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Güncel değil.'));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    const name = container.querySelector('#detail-customer-name') as HTMLInputElement;
    name.value = 'Benim değişikliğim';
    await act(async () => (container.querySelector('.record-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(name.value).toBe('Benim değişikliğim');
    expect(container.textContent).toContain('Sunucudaki güncel kaydı yüklediğinizde bu formdaki değişiklikler sıfırlanır');
    expect(button('Bilgileri kaydet').disabled).toBe(true);
    await act(async () => button('Vazgeç').click()); await settle();
    expect(container.querySelector('.record-form')).toBeNull();
    expect(container.textContent).not.toContain('Sürüm');
    expect(crm.getCustomer).toHaveBeenCalledTimes(2);
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    expect((container.querySelector('#detail-customer-name') as HTMLInputElement).value).toBe('Güncel Klinik');
  });

  it('keeps the management editor unavailable to STAFF while the enrichment affordance remains', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Visible clinic'));
    crm.getCustomerEnrichmentScope.mockResolvedValue({ canEnrich: true, canCreateContact: true });
    await render(staffRouter()); await settle();
    expect(container.querySelector('.customer-edit-disclosure')).toBeNull();
    expect(container.querySelector('[name="name"]')).toBeNull();
    expect(button('Bilgileri tamamla')).toBeTruthy();
  });

  it('clears a failed edit save error when the editor is cancelled', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 3));
    crm.updateCustomer.mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Kayıt geçici olarak kaydedilemedi.'));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={manager} /> }],
      { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    const name = container.querySelector('#detail-customer-name') as HTMLInputElement;
    name.value = 'Kaydedilmemiş taslak';
    await act(async () => (container.querySelector('.record-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(container.querySelector('main > .form-error[role="alert"]')?.textContent).toContain('Kayıt geçici olarak kaydedilemedi');
    await act(async () => button('Vazgeç').click()); await settle();
    expect(container.querySelector('.record-form')).toBeNull();
    expect(container.querySelector('main > .form-error[role="alert"]')).toBeNull();
    expect(router.state.location.pathname).toBe('/customers/customer-1');
    expect(router.state.location.search).toBe('');
    await act(async () => (container.querySelector('.customer-edit-disclosure > summary') as HTMLElement).click());
    expect((container.querySelector('#detail-customer-name') as HTMLInputElement).value).toBe('Demo Klinik');
  });

  it('does not clear an unrelated page error when the editor is cancelled', async () => {
    crm.getCustomer.mockResolvedValue(customer('customer-1', 'Demo Klinik', 3));
    crm.deleteCustomer.mockRejectedValue(new ApiError(500, 'INTERNAL', 'Silme işlemi tamamlanamadı.'));
    const router = createMemoryRouter([{ path: '/customers/:customerId', element: <CustomerRoute user={admin} /> }],
      { initialEntries: ['/customers/customer-1?edit=1'] });
    await render(router); await settle();
    await act(async () => button('Kalıcı olarak sil').click());
    const confirm = Array.from(container.querySelector('[role="dialog"]')!.querySelectorAll('button'))
      .find((candidate) => candidate.textContent === 'Kalıcı olarak sil')!;
    await act(async () => confirm.click()); await settle();
    expect(container.querySelector('main > .form-error[role="alert"]')?.textContent).toContain('Silme işlemi tamamlanamadı');
    await act(async () => button('Vazgeç').click()); await settle();
    expect(container.querySelector('.record-form')).toBeNull();
    expect(container.querySelector('main > .form-error[role="alert"]')?.textContent).toContain('Silme işlemi tamamlanamadı');
  });

});
