/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DeliveryCreateView } from '../src/DeliveryCreate';
import { localDateTimeToIso } from '../src/jobs/scheduling';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { CustomerSummary } from '../src/services/crm-api';
import type { Product } from '../src/services/products-api';
import type { StaffProfile } from '../src/services/people-api';
import { setCustomerPhone } from './helpers/customer-phone';
import {
  customerOptionTitles,
  openCustomerSearchDropdown,
  pickCustomerByName,
  searchCustomer,
  settle,
  settleCustomerSearch,
  stubMatchMedia,
} from './customer-search-select-harness';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const api = vi.hoisted(() => ({
  createProductDelivery: vi.fn(),
}));
const crm = vi.hoisted(() => ({ getCustomer: vi.fn(), listCustomers: vi.fn(), createCustomer: vi.fn(), createContact: vi.fn() }));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));
const productsApi = vi.hoisted(() => ({ listProducts: vi.fn() }));
const scheduling = vi.hoisted(() => {
  return {
    defaultScheduledLocalValue: vi.fn(() => '2026-07-17T14:30'),
    isoInstantToLocalDateTime: vi.fn(() => '2026-08-10T09:30'),
    localDateTimeToIso: (value: string) => {
      const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
      if (!match) throw new Error(value);
      return new Date(
        Number(match[1]), Number(match[2]) - 1, Number(match[3]),
        Number(match[4]), Number(match[5]), 0, 0,
      ).toISOString();
    },
  };
});
const preview = vi.hoisted(() => ({ useCustomerSchedulePreview: vi.fn() }));
const jobs = vi.hoisted(() => ({ findAvailableSlots: vi.fn() }));
vi.mock('../src/services/api', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/services/api')>(), ...api }));
vi.mock('../src/services/crm-api', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/services/crm-api')>(), ...crm }));
vi.mock('../src/services/people-api', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/services/people-api')>(), ...people }));
vi.mock('../src/services/products-api', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/services/products-api')>(), ...productsApi }));
vi.mock('../src/jobs/scheduling', async (original) => ({
  ...await original<typeof import('../src/jobs/scheduling')>(), ...scheduling,
}));
vi.mock('../src/jobs/useCustomerSchedulePreview', () => preview);
vi.mock('../src/jobs/jobs-api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/jobs/jobs-api')>(), ...jobs,
}));

const manager: CurrentUser = { id: 'manager-1', organizationId: 'org-1', name: 'Murat', email: 'murat@example.com', role: 'MANAGER', mustChangePassword: false };
const staffUser: CurrentUser = { ...manager, id: 'staff-1', role: 'STAFF' };
const customers: CustomerSummary[] = [
  { id: 'customer-a', organizationId: 'org-1', name: 'A Klinik', customerType: 'clinic', taxNumber: null, phone: null, email: null,
    city: null, district: null, address: null, assignedStaffUserId: 'staff-1', status: 'active', version: 1, assignedStaffName: 'Ayşe', primaryContact: null },
  { id: 'customer-b', organizationId: 'org-1', name: 'B Klinik', customerType: 'clinic', taxNumber: null, phone: null, email: null,
    city: null, district: null, address: null, assignedStaffUserId: 'staff-2', status: 'active', version: 1, assignedStaffName: 'Bora', primaryContact: null },
];
const product: Product = { id: 'product-1', organizationId: 'org-1', name: 'İmplant', sku: 'I1', brand: null, category: null,
  model: null, unit: 'adet', referencePrice: null, isActive: true, version: 1, createdAt: '', updatedAt: '' };
const secondProduct: Product = { ...product, id: 'product-2', name: 'Cerrahi Vida', sku: 'V2' };

function profile(id: string, name: string): StaffProfile {
  return { id: `profile-${id}`, user: { id, organizationId: 'org-1', name, email: `${id}@example.com`, role: 'STAFF', mustChangePassword: false,
    isActive: true, version: 1, lastLoginAt: null, createdAt: '', updatedAt: '' }, title: null, phone: null, region: null, managerUserId: null, managerName: null,
    version: 1, counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 } };
}

function change(select: HTMLSelectElement, value: string) { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }
function changeInput(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
async function selectProduct(container: HTMLElement, productId = 'product-1', query = 'implant') {
  const search = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
  await act(async () => changeInput(search, query));
  await act(async () => (Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === 'Ürün ara') as HTMLButtonElement).click());
  await settle();
  await act(async () => (container.querySelector(`[data-product-id="${productId}"]`) as HTMLButtonElement).click());
}
function view(user: CurrentUser, initialCustomerId?: string) {
  return <MemoryRouter><DeliveryCreateView user={user} initialCustomerId={initialCustomerId}
    onCancel={() => {}} onCreated={() => {}} /></MemoryRouter>;
}

describe('Delivery create CRM defaults', () => {
  let root: Root; let container: HTMLDivElement;
  beforeEach(() => {
    vi.clearAllMocks();
    stubMatchMedia();
    scheduling.isoInstantToLocalDateTime.mockImplementation(() => '2026-08-10T09:30');
    jobs.findAvailableSlots.mockResolvedValue({ slots: [] });
    scheduling.defaultScheduledLocalValue.mockReturnValue('2026-07-17T14:30');
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    crm.listCustomers.mockResolvedValue({ items: customers, total: customers.length, limit: 20, offset: 0 });
    crm.createCustomer.mockResolvedValue({
      id: 'customer-created', organizationId: 'org-1', name: 'Yeni Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, assignedStaffName: null, status: 'prospect', version: 1, primaryContact: null,
    });
    crm.createContact.mockResolvedValue({});
    people.listStaff.mockResolvedValue([profile('staff-1', 'Ayşe'), profile('staff-2', 'Bora')]);
    productsApi.listProducts.mockResolvedValue({ items: [product, secondProduct], total: 2, limit: 6, offset: 0 });
    api.createProductDelivery.mockResolvedValue({ jobCardId: 'job-1', version: 2 });
    preview.useCustomerSchedulePreview.mockReturnValue({ evaluation: null, previewing: false });
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.querySelectorAll('.ant-select-dropdown').forEach((node) => node.remove());
    vi.unstubAllGlobals();
  });

  function selectedCustomerLabel() {
    const select = container.querySelector('#delivery-customer')?.closest('.ant-select');
    return select?.querySelector('.ant-select-content')?.textContent ?? '';
  }

  it('loads a bounded remote customer page, suggests responsible Staff, and submits without a Contact', async () => {
    await act(async () => root.render(view(manager))); await settle();
    await settleCustomerSearch();
    expect(crm.listCustomers).toHaveBeenCalledWith({ limit: 20, offset: 0 });
    // No full-catalog pagination loop: only bounded offsets are ever requested.
    expect(crm.listCustomers.mock.calls.every(
      (call) => ((call[0] as { offset: number }).offset ?? 0) < 200
        && ((call[0] as { limit: number }).limit ?? 0) <= 50,
    )).toBe(true);
    expect(productsApi.listProducts).not.toHaveBeenCalled();
    await openCustomerSearchDropdown(container, 'delivery-customer');
    await settleCustomerSearch();
    expect(customerOptionTitles().join(' ')).not.toContain('Pasif Klinik');
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    expect(container.querySelector('#delivery-contact')).toBeNull();
    expect(crm.getCustomer).not.toHaveBeenCalled();
    const assignee = container.querySelector('#delivery-assignee') as HTMLSelectElement; expect(assignee.value).toBe('staff-1');
    await act(async () => change(assignee, 'staff-2'));
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '2'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(productsApi.listProducts).toHaveBeenCalledWith({
      status: 'active', q: 'implant', limit: 6, offset: 0,
    });
    expect(api.createProductDelivery).toHaveBeenCalledWith(expect.objectContaining({
      customerId: 'customer-a', assignedTo: 'staff-2',
      scheduledAt: localDateTimeToIso('2026-07-17T14:30'),
      items: [{ productId: 'product-1', quantity: 2 }],
    }));
    expect(api.createProductDelivery.mock.calls[0]?.[0]).not.toHaveProperty('contactId');
  });

  it('offers and applies a joint slot for the delivery interval', async () => {
    const calendarManager: CurrentUser = {
      ...manager,
      capabilities: { overviewDashboard: true, calendar: true, messaging: true },
    };
    jobs.findAvailableSlots.mockResolvedValue({ slots: [{
      startsAt: '2026-08-10T06:30:00.000Z',
      endsAt: '2026-08-10T07:30:00.000Z',
    }] });
    scheduling.isoInstantToLocalDateTime.mockImplementation((value: string) => (
      value.endsWith('06:30:00.000Z') ? '2026-08-10T09:30' : '2026-08-10T10:30'
    ));
    await act(async () => root.render(view(calendarManager)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await act(async () => change(container.querySelector('#delivery-assignee') as HTMLSelectElement, 'staff-2'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await settle();

    const slotButton = container.querySelector('button[data-available-slot]') as HTMLButtonElement;
    expect(slotButton).toBeTruthy();
    await act(async () => slotButton.click());
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T09:30');
    expect(container.querySelector('#delivery-scheduled-ends-at')).toBeNull();
  });

  it.each([
    ['calendar: false', { overviewDashboard: true, calendar: false, messaging: true }],
    ['no capabilities', undefined],
  ])('offers and applies a joint slot without the Calendar module (%s)', async (_label, capabilities) => {
    const noCalendarManager: CurrentUser = { ...manager, capabilities };
    jobs.findAvailableSlots.mockResolvedValue({ slots: [{
      startsAt: '2026-08-10T06:30:00.000Z',
      endsAt: '2026-08-10T07:30:00.000Z',
    }] });
    scheduling.isoInstantToLocalDateTime.mockImplementation((value: string) => (
      value.endsWith('06:30:00.000Z') ? '2026-08-10T09:30' : '2026-08-10T10:30'
    ));
    await act(async () => root.render(view(noCalendarManager)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await act(async () => change(container.querySelector('#delivery-assignee') as HTMLSelectElement, 'staff-2'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await settle();

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'PRODUCT_DELIVERY', customerId: 'customer-a', assignedTo: 'staff-2',
    }));
    const slotButton = container.querySelector('button[data-available-slot]') as HTMLButtonElement;
    expect(slotButton).toBeTruthy();
    await act(async () => slotButton.click());
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T09:30');
  });

  it('pre-fills planned delivery time once and preserves a user edit across reference reloads', async () => {
    await act(async () => root.render(view(manager)));
    await settle();
    expect(scheduling.defaultScheduledLocalValue).toHaveBeenCalledTimes(1);
    const scheduled = container.querySelector('#delivery-scheduled-at') as HTMLInputElement;
    expect(scheduled.value).toBe('2026-07-17T14:30');
    expect(container.textContent).toContain('Planlanan teslim zamanı');
    await act(async () => changeInput(scheduled, '2026-08-01T09:00'));
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T09:00');
    expect(scheduling.defaultScheduledLocalValue).toHaveBeenCalledTimes(1);
  });

  it('sends scheduledAt on the JobCard and null deliveredAt on the planned item', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-scheduled-at') as HTMLInputElement, '2026-07-20T11:00'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(api.createProductDelivery).toHaveBeenCalledWith(expect.objectContaining({
      type: 'PRODUCT_DELIVERY',
      scheduledAt: localDateTimeToIso('2026-07-20T11:00'),
      items: [{ productId: 'product-1', quantity: 1 }],
    }));
  });

  it('switches the responsible Staff from the remote customer summary without loading Contacts', async () => {
    await act(async () => root.render(view(manager))); await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    expect((container.querySelector('#delivery-assignee') as HTMLSelectElement).value).toBe('staff-1');
    await pickCustomerByName(container, 'delivery-customer', 'B Klinik');
    expect((container.querySelector('#delivery-assignee') as HTMLSelectElement).value).toBe('staff-2');
    expect(container.querySelector('#delivery-contact')).toBeNull();
    expect(crm.getCustomer).not.toHaveBeenCalled();
  });

  it('does not overwrite a management assignee after the Customer default is applied', async () => {
    await act(async () => root.render(view(manager))); await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    const assignee = container.querySelector('#delivery-assignee') as HTMLSelectElement;
    await act(async () => change(assignee, 'staff-2'));
    expect(assignee.value).toBe('staff-2');
  });

  it('does not expose an assignee selector for Staff and always submits the signed-in user', async () => {
    await act(async () => root.render(view(staffUser))); await settle();
    expect(container.querySelector('#delivery-assignee')).toBeNull();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledWith(expect.objectContaining({ assignedTo: 'staff-1' }));
  });

  it('keeps quantities independent for multiple selected products and sends one batch', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await selectProduct(container, 'product-1', 'implant');
    await selectProduct(container, 'product-2', 'vida');
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '2'));
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-2') as HTMLInputElement, '5'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(api.createProductDelivery).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'product-1', quantity: 2 }, { productId: 'product-2', quantity: 5 }],
    }));
  });

  it('places each editable quantity before its product identity in the selected row', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container, 'product-1', 'implant');
    await selectProduct(container, 'product-2', 'vida');

    for (const selected of [product, secondProduct]) {
      const row = container.querySelector(`[data-selected-product-id="${selected.id}"]`)!;
      const quantity = row.querySelector(`#delivery-quantity-${selected.id}`) as HTMLInputElement;
      expect(quantity).not.toBeNull();
      expect(quantity.value).toBe('1');
      expect(quantity.min).toBe('1');
      expect(quantity.max).toBe('999999999');
      expect(quantity.step).toBe('1');
      expect(quantity.inputMode).toBe('numeric');
      expect(quantity.compareDocumentPosition(row.querySelector('strong')!))
        .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(row.querySelector(`label[for="${quantity.id}"]`)?.textContent).toContain(selected.name);
    }
    expect(container.querySelector('.delivery-selected-quantities')).toBeNull();
  });

  it('keeps whole-unit quantities attached to product IDs after removal and re-addition', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container, 'product-1', 'implant');
    await selectProduct(container, 'product-2', 'vida');
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '3'));
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-2') as HTMLInputElement, '5'));
    await act(async () => (container.querySelector('[data-selected-product-id="product-1"] button') as HTMLButtonElement).click());
    expect((container.querySelector('#delivery-quantity-product-2') as HTMLInputElement).value).toBe('5');
    await selectProduct(container, 'product-1', 'implant');
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).value).toBe('1');
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '3'));
    expect(api.createProductDelivery).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(api.createProductDelivery).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      items: [{ productId: 'product-2', quantity: 5 }, { productId: 'product-1', quantity: 3 }],
    }));
  });

  it('requests the active product catalog for the delivery picker without a data class', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);

    expect(productsApi.listProducts).toHaveBeenCalled();
    for (const [filters] of productsApi.listProducts.mock.calls) {
      expect(filters).toMatchObject({ status: 'active' });
      expect(filters).not.toHaveProperty('dataClass');
    }
  });

  it.each(['0', '-1', '', '1e309', '0.5', '1.5'])('refuses invalid quantity %j without sending a request', async (value) => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, value));
    // Exercise the owner validation even when native constraint validation is bypassed.
    await act(async () => container.querySelector('.delivery-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    ));
    await settle();
    expect(api.createProductDelivery).not.toHaveBeenCalled();
    expect(container.querySelector('.form-error')?.textContent).toContain(product.name);
  });

  it('disables row controls while a delivery request is pending and prevents repeated clicks', async () => {
    let resolve!: (result: { jobCardId: string; version: number }) => void;
    api.createProductDelivery.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);
    const submit = container.querySelector('.delivery-form [type="submit"]') as HTMLButtonElement;
    await act(async () => submit.click());
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('[data-selected-product-id="product-1"] button') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('.product-select input[type="search"]') as HTMLInputElement).disabled).toBe(true);
    await act(async () => submit.click());
    expect(api.createProductDelivery).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ jobCardId: 'job-pending', version: 2 }));
    await settle();
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).disabled).toBe(false);
  });

  it('blocks a non-positive selected quantity before the atomic request', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '0'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(api.createProductDelivery).not.toHaveBeenCalled();
  });

  it('preserves the planned time after a submit error and retry', async () => {
    api.createProductDelivery.mockRejectedValueOnce(new Error('Sunucu hatası'));
    await act(async () => root.render(view(staffUser)));
    await settle();
    await act(async () => changeInput(container.querySelector('#delivery-scheduled-at') as HTMLInputElement, '2026-09-01T16:00'));
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await selectProduct(container);
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(container.querySelector('.form-error')?.textContent).toContain('Sunucu hatası');
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-09-01T16:00');
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(api.createProductDelivery).toHaveBeenLastCalledWith(expect.objectContaining({
      scheduledAt: localDateTimeToIso('2026-09-01T16:00'),
    }));
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-09-01T16:00');
  });

  it('uses the shared page-header and form-actions contract (T4A)', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    expect(container.querySelector('.page-header')).toBeTruthy();
    expect(container.querySelector('.delivery-heading')).toBeNull();
    const actions = container.querySelector('.form-actions');
    expect(actions).toBeTruthy();
    // Heading must not contain the cancel button.
    expect(container.querySelector('.page-header .secondary-button')).toBeNull();
    // Action footer contains both buttons.
    expect(actions!.querySelectorAll('.secondary-button').length).toBe(1);
    expect(actions!.querySelectorAll('.primary-button').length).toBe(1);
    // First actionable button is secondary cancel (Vazgeç).
    const buttons = actions!.querySelectorAll('button');
    expect(buttons[0]?.textContent).toBe('Vazgeç');
    expect(buttons[0]?.getAttribute('type')).toBe('button');
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    // Second button is primary submit.
    expect(buttons[1]?.getAttribute('type')).toBe('submit');
    expect(buttons[1]?.classList.contains('primary-button')).toBe(true);
  });

  it('cancels the customer side flow without resetting delivery fields', async () => {
    await act(async () => root.render(view(manager)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await act(async () => change(container.querySelector('#delivery-assignee') as HTMLSelectElement, 'staff-2'));
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '2'));
    await act(async () => changeInput(container.querySelector('#delivery-scheduled-at') as HTMLInputElement, '2026-08-01T12:30'));
    await act(async () => changeInput(container.querySelector('#delivery-note') as HTMLTextAreaElement, 'Teslim notu korunmalı'));

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-servora-form-drawer="true"] .customer-form button[type="button"]') as HTMLButtonElement).click();
    });

    expect(container.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    expect(crm.createCustomer).not.toHaveBeenCalled();
    expect(selectedCustomerLabel()).toContain('A Klinik');
    expect((container.querySelector('#delivery-assignee') as HTMLSelectElement).value).toBe('staff-2');
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).value).toBe('2');
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
    expect((container.querySelector('#delivery-note') as HTMLTextAreaElement).value).toBe('Teslim notu korunmalı');
    expect(api.createProductDelivery).not.toHaveBeenCalled();
  });

  it('creates and selects a customer without resetting delivery fields or creating a duplicate delivery', async () => {
    await act(async () => root.render(view(manager)));
    await settle();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await settle();
    await act(async () => change(container.querySelector('#delivery-assignee') as HTMLSelectElement, 'staff-2'));
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '2'));
    await act(async () => changeInput(container.querySelector('#delivery-scheduled-at') as HTMLInputElement, '2026-08-01T12:30'));
    await act(async () => changeInput(container.querySelector('#delivery-note') as HTMLTextAreaElement, 'Başarı sonrası korunmalı'));

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    expect((container.querySelector('#delivery-assignee') as HTMLSelectElement).value).toBe('staff-2');
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).value).toBe('2');
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
    expect((container.querySelector('#delivery-note') as HTMLTextAreaElement).value).toBe('Başarı sonrası korunmalı');
    expect(api.createProductDelivery).not.toHaveBeenCalled();
  });

  it('keeps a newly-created customer selected without any catalog fetch', async () => {
    crm.listCustomers.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    await act(async () => root.render(view(staffUser)));
    await settleCustomerSearch();

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    changeInput(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    // The created record is pinned: visible immediately, no full-list load.
    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
    expect(crm.listCustomers.mock.calls.every(
      (call) => ((call[0] as { limit: number }).limit ?? 0) <= 20,
    )).toBe(true);
    await openCustomerSearchDropdown(container, 'delivery-customer');
    await settleCustomerSearch();
    expect(customerOptionTitles().join(' ')).toContain('Yeni Klinik');
  });

  it('keeps the delivery draft submittable when the initial page fails but a customer is created', async () => {
    crm.listCustomers.mockRejectedValue(new Error('İlk müşteri sayfası başarısız'));
    await act(async () => root.render(view(staffUser)));
    await settleCustomerSearch();
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    changeInput(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    await selectProduct(container);
    const submit = container.querySelector('.delivery-form .primary-button') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });

  it('prefers the server projection for a created id while keeping a single row', async () => {
    await act(async () => root.render(view(manager)));
    await settle();
    await act(async () => changeInput(container.querySelector('#delivery-note') as HTMLTextAreaElement, 'Canonical refresh notu'));
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    changeInput(container.querySelector('#customer-name') as HTMLInputElement, 'Snapshot Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    // A later search returns the canonical server projection for the same id.
    crm.listCustomers.mockResolvedValue({
      items: [{
        id: 'customer-created', organizationId: 'org-1', name: 'Canonical Klinik', customerType: 'clinic',
        taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
        assignedStaffUserId: 'staff-2', status: 'active', version: 2,
        assignedStaffName: 'Bora', primaryContact: null,
      }],
      total: 1, limit: 20, offset: 0,
    });
    await openCustomerSearchDropdown(container, 'delivery-customer');
    await searchCustomer(container, 'canonical');
    const titles = customerOptionTitles().join(' ');
    expect(titles).toContain('Canonical Klinik');
    expect(titles).not.toContain('Snapshot Klinik');
    expect(customerOptionTitles().filter((title) => title.includes('Canonical Klinik'))).toHaveLength(1);
    // The selection itself is stable: background pages never reselect or
    // re-derive the assignee from the created snapshot.
    expect((container.querySelector('#delivery-assignee') as HTMLSelectElement).value).toBe('');
    expect((container.querySelector('#delivery-note') as HTMLTextAreaElement).value).toBe('Canonical refresh notu');
  });
});

describe('Delivery create ambiguous attempt contract', () => {
  let root: Root; let container: HTMLDivElement;
  beforeEach(() => {
    vi.clearAllMocks();
    stubMatchMedia();
    scheduling.isoInstantToLocalDateTime.mockImplementation(() => '2026-08-10T09:30');
    jobs.findAvailableSlots.mockResolvedValue({ slots: [] });
    scheduling.defaultScheduledLocalValue.mockReturnValue('2026-07-17T14:30');
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    crm.listCustomers.mockResolvedValue({ items: customers, total: customers.length, limit: 20, offset: 0 });
    crm.createCustomer.mockResolvedValue({
      id: 'customer-created', organizationId: 'org-1', name: 'Yeni Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, assignedStaffName: null, status: 'prospect', version: 1, primaryContact: null,
    });
    crm.createContact.mockResolvedValue({});
    people.listStaff.mockResolvedValue([profile('staff-1', 'Ayşe'), profile('staff-2', 'Bora')]);
    productsApi.listProducts.mockResolvedValue({ items: [product, secondProduct], total: 2, limit: 6, offset: 0 });
    api.createProductDelivery.mockResolvedValue({ jobCardId: 'job-1', version: 2 });
    preview.useCustomerSchedulePreview.mockReturnValue({ evaluation: null, previewing: false });
    container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.querySelectorAll('.ant-select-dropdown').forEach((node) => node.remove());
    vi.unstubAllGlobals();
  });

  async function fillValidForm() {
    await act(async () => root.render(view(staffUser))); await settle();
    await openCustomerSearchDropdown(container, 'delivery-customer');
    await settleCustomerSearch();
    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '2'));
  }

  it('freezes the ambiguous request, retries the exact original, then starts a fresh edited intent', async () => {
    let keySeq = 0;
    api.createProductDelivery.mockReset();
    api.createProductDelivery.mockImplementation((request: { clientActionId: string }) => {
      if (keySeq === 0) { keySeq += 1; return Promise.reject(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true)); }
      if (keySeq === 1) { keySeq += 1; return Promise.resolve({ jobCardId: 'job-1', version: 2 }); }
      return Promise.resolve({ jobCardId: 'job-2', version: 1 });
    });
    await fillValidForm();
    expect(api.createProductDelivery).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledTimes(1);
    const originalRequest = api.createProductDelivery.mock.calls[0]![0];
    expect(originalRequest).toMatchObject({ customerId: 'customer-a', items: [{ productId: 'product-1', quantity: 2 }] });
    expect(container.querySelector('[data-original-retry]')).not.toBeNull();
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('#delivery-quantity-product-1') as HTMLInputElement).disabled).toBe(true);
    expect((container.querySelector('[data-selected-product-id="product-1"] button') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledTimes(2);
    expect(api.createProductDelivery.mock.calls[1]![0]).toEqual(originalRequest);
    expect(container.querySelector('[data-original-retry]')).toBeNull();

    // Fresh edited intent after reconciliation: new key, new payload.
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '4'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledTimes(3);
    expect(api.createProductDelivery.mock.calls[2]![0].clientActionId)
      .not.toBe(originalRequest.clientActionId);
    expect(api.createProductDelivery.mock.calls[2]![0]).toMatchObject({
      customerId: 'customer-a', items: [{ productId: 'product-1', quantity: 4 }],
    });
  });

  it('resolves the attempt on a definitive response and permits a corrected new submission', async () => {
    api.createProductDelivery.mockReset();
    // Definitive 409 the server can actually emit for a delivery (Staff
    // double-booking); visit-frequency codes no longer exist.
    api.createProductDelivery.mockRejectedValueOnce(new ApiError(409, 'CALENDAR_CONFLICT', 'Çakışma', false))
      .mockResolvedValueOnce({ jobCardId: 'job-3', version: 1 });
    await fillValidForm();
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-original-retry]')).toBeNull();
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).disabled).toBe(false);

    await act(async () => changeInput(container.querySelector('#delivery-scheduled-at') as HTMLInputElement, '2026-07-20T10:00'));
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit()); await settle();
    expect(api.createProductDelivery).toHaveBeenCalledTimes(2);
    expect(api.createProductDelivery.mock.calls[1]![0].clientActionId)
      .not.toBe(api.createProductDelivery.mock.calls[0]![0].clientActionId);
  });

  it('gates customer preview for STAFF, shows 30 dk quick controls, and shifts past start to future from acknowledgement drawer', async () => {
    await act(async () => root.render(view(staffUser)));
    await settle();
    expect(preview.useCustomerSchedulePreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    expect(container.querySelector('.schedule-duration-preview')?.textContent).toContain('(30 dk)');

    await pickCustomerByName(container, 'delivery-customer', 'A Klinik');
    await selectProduct(container);
    await act(async () => changeInput(container.querySelector('#delivery-quantity-product-1') as HTMLInputElement, '1'));

    const quickChip = container.querySelector('.schedule-quick-chip') as HTMLButtonElement;
    expect(quickChip).not.toBeNull();
    await act(async () => quickChip.click());
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).not.toBe('');

    api.createProductDelivery.mockRejectedValueOnce(
      new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'),
    );
    await act(async () => (container.querySelector('.delivery-form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(container.querySelector('form.past-start-acknowledgement-form')).not.toBeNull();

    scheduling.defaultScheduledLocalValue.mockReturnValueOnce('2026-08-20T14:00');
    const shiftBtn = Array.from(container.querySelectorAll('form.past-start-acknowledgement-form button'))
      .find((b) => b.textContent === 'Saati şimdiye / geleceğe al') as HTMLButtonElement;
    expect(shiftBtn).toBeTruthy();
    await act(async () => shiftBtn.click());
    expect(container.querySelector('form.past-start-acknowledgement-form')).toBeNull();
    expect((container.querySelector('#delivery-scheduled-at') as HTMLInputElement).value).toBe('2026-08-20T14:00');
  });
});
