/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SalesMeetingCreateScreen } from '../src/SalesMeetingCreate';
import { localDateTimeToIso } from '../src/jobs/scheduling';
import { ApiError, type CurrentUser } from '../src/services/api';
import {
  clearCustomerSelection,
  pickCustomerByName,
  settleCustomerSearch,
  stubMatchMedia,
  stubMissingFollowUpReader,
} from './customer-search-select-harness';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let uuidSeq = 0;

const jobs = vi.hoisted(() => ({ createJobCard: vi.fn() }));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));
const crm = vi.hoisted(() => ({ listCustomers: vi.fn(), getCustomer: vi.fn(), listContacts: vi.fn() }));
const scheduling = vi.hoisted(() => {
  return {
    defaultScheduledLocalValue: vi.fn(() => '2026-07-17T14:30'),
    isoInstantToLocalDateTime: (value: string) => new Date(value).toISOString().slice(0, 16),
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

vi.mock('../src/jobs/jobs-api', async (original) => ({
  ...await original<typeof import('../src/jobs/jobs-api')>(), ...jobs,
}));
vi.mock('../src/services/people-api', async (original) => ({
  ...await original<typeof import('../src/services/people-api')>(), ...people,
}));
vi.mock('../src/services/crm-api', async (original) => ({
  ...await original<typeof import('../src/services/crm-api')>(), ...crm,
}));
vi.mock('../src/jobs/scheduling', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/jobs/scheduling')>()),
  ...scheduling,
}));
vi.mock('../src/jobs/useCustomerSchedulePreview', () => preview);
vi.mock('../src/jobs/CustomerScheduleNotice', () => ({
  CustomerScheduleNotice: () => null,
}));

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Murat Yönetici', email: 'm@test.local',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
};
const staff: CurrentUser = { ...manager, id: 'staff-1', name: 'Ayşe Personel', role: 'STAFF' };
const profile = (id: string, name: string, isActive = true) => ({
  id: `profile-${id}`, user: { ...staff, id, name, isActive, email: `${id}@test.local` },
  title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
});
const customer = (id: string, name: string) => ({
  id, organizationId: 'org-1', name, customerType: 'clinic', taxNumber: null, phone: null,
  email: null, city: null, district: null, address: null, assignedStaffUserId: null,
  assignedStaffName: null, status: 'active', version: 1, primaryContact: null,
});
const contact = (customerId: string, id: string, name: string) => ({
  id, organizationId: 'org-1', customerId, name, title: null, phone: null, email: null,
  isPrimary: false, isActive: true, version: 1,
});
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function settle() { await act(async () => { await Promise.resolve(); }); }
function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

describe('Sales Meeting planning flow (preserved regression contracts)', () => {
  let root: Root; let container: HTMLDivElement; let onCreated: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    stubMissingFollowUpReader();
    vi.clearAllMocks();
    stubMatchMedia();
    scheduling.defaultScheduledLocalValue.mockReturnValue('2026-07-17T14:30');
    uuidSeq = 0; Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: vi.fn(() => `action-${++uuidSeq}`) });
    people.listStaff.mockResolvedValue([profile('staff-1', 'Ayşe'), profile('staff-2', 'Bora')]);
    crm.listCustomers.mockResolvedValue({ items: [customer('c1', 'A Klinik')], total: 1, limit: 20, offset: 0 });
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    crm.listContacts.mockResolvedValue({ items: [contact('c1', 'ct1', 'Dr. Ayşe')], total: 1, limit: 200, offset: 0 });
    jobs.createJobCard.mockResolvedValue({ id: 'meeting-1', version: 1 });
    preview.useCustomerSchedulePreview.mockReturnValue({ evaluation: null, previewing: false });
    onCreated = vi.fn(); container = document.createElement('div'); document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.querySelectorAll('.ant-select-dropdown').forEach((node) => node.remove());
    vi.unstubAllGlobals();
  });

  function selectedCustomerLabel() {
    const select = container.querySelector('#meeting-customer')?.closest('.ant-select');
    return select?.querySelector('.ant-select-content')?.textContent ?? '';
  }

  function retryCustomerLoad() {
    const retry = Array.from(container.querySelectorAll('.inline-action'))
      .find((node) => node.textContent === 'Tekrar dene') as HTMLButtonElement;
    return retry;
  }

  it('keeps Staff ownership fixed and submits start-only scheduling without dueDate', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(people.listStaff).not.toHaveBeenCalled();
    expect(container.querySelector('#meeting-assignee')).toBeNull();
    expect(container.textContent).toContain('Planlanan görüşme zamanı');
    expect((container.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-07-17T14:30');
    expect(container.textContent).toContain('Görüşme / ziyaret planla');
    change(container.querySelector('#meeting-title')!, '  İmplant değerlendirme görüşmesi  ');
    change(container.querySelector('#meeting-engagement-kind')!, 'CUSTOMER_VISIT');
    await pickCustomerByName(container, 'meeting-customer', 'A Klinik'); await settle();
    change(container.querySelector('#meeting-scheduled-at')!, '2026-07-01T10:00');
    expect(container.querySelector('#meeting-scheduled-ends-at')).toBeNull();
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenCalledWith({
      clientActionId: 'action-1', type: 'SALES_MEETING', engagementKind: 'CUSTOMER_VISIT',
      title: 'İmplant değerlendirme görüşmesi', customerId: 'c1', assignedTo: 'staff-1',
      scheduledAt: localDateTimeToIso('2026-07-01T10:00'),
      description: null, contactId: null, priority: 'normal',
    });
    expect(onCreated).toHaveBeenCalledWith('meeting-1');
  });

  it('initializes planned time once and preserves edits across Customer reload and validation', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(scheduling.defaultScheduledLocalValue).toHaveBeenCalledTimes(1);
    const scheduled = container.querySelector('#meeting-scheduled-at') as HTMLInputElement;
    change(scheduled, '2026-08-05T15:00');
    expect(container.querySelector('#meeting-scheduled-ends-at')).toBeNull();
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).not.toHaveBeenCalled();
    expect(scheduled.value).toBe('2026-08-05T15:00');
    await settleCustomerSearch();
    expect((container.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-05T15:00');
    expect(scheduling.defaultScheduledLocalValue).toHaveBeenCalledTimes(1);
  });

  it('blocks submit while the bounded customer page loads and recovers through retry', async () => {
    crm.listCustomers.mockRejectedValueOnce(new Error('CRM yok'));
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settleCustomerSearch();
    expect(container.textContent).toContain('Müşteriler yüklenemedi');
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { retryCustomerLoad().click(); });
    await settleCustomerSearch();
    expect(crm.listCustomers).toHaveBeenCalledTimes(2);
    expect((container.querySelector('#meeting-assignee') as HTMLSelectElement).textContent).toContain('Bora');
  });

  it('requires title, Customer, scheduled time, and manager assignee with accessible errors', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    change(container.querySelector('#meeting-scheduled-at')!, '');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).not.toHaveBeenCalled();
    expect(container.querySelector('.form-error')).toBe(document.activeElement);
    for (const id of ['meeting-title', 'meeting-customer', 'meeting-scheduled-at', 'meeting-assignee']) {
      const control = container.querySelector(`#${id}`);
      expect(control?.getAttribute('aria-invalid')).toBe('true');
      const errorId = control?.getAttribute('aria-describedby');
      expect(errorId).toBe(`${id}-error`);
      expect(container.querySelector(`#${errorId}`)?.textContent).not.toBe('');
    }
  });

  it('CUX-5: omits the Contact selector and never loads Contacts for it', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(container.querySelector('#meeting-contact')).toBeNull();
    expect(container.textContent).not.toContain('Görüşülecek kişi');
    expect(container.textContent).not.toContain('Kişi seçilmedi');
    expect(container.textContent).not.toContain('muhatap');
    await pickCustomerByName(container, 'meeting-customer', 'A Klinik');
    await settle();
    expect(crm.listContacts).not.toHaveBeenCalled();
    change(container.querySelector('#meeting-title')!, 'Görüşme');
    change(container.querySelector('#meeting-engagement-kind')!, 'SALES_MEETING');
    change(container.querySelector('#meeting-scheduled-at')!, '2025-01-01T09:00');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({
      contactId: null,
      engagementKind: 'SALES_MEETING',
      scheduledAt: localDateTimeToIso('2025-01-01T09:00'),
    }));
    expect(crm.listContacts).not.toHaveBeenCalled();
  });

  it('resolves the initial customer through direct lookup without a catalog loop', async () => {
    crm.getCustomer.mockResolvedValue(customer('c1', 'A Klinik'));
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} initialCustomerId="c1" /></MemoryRouter>));
    await settle();
    await settleCustomerSearch();
    expect(crm.getCustomer).toHaveBeenCalledWith('c1');
    expect(selectedCustomerLabel()).toContain('A Klinik');
    // Bounded pages only: no full-catalog pagination loop.
    expect(crm.listCustomers.mock.calls.every(
      (call) => ((call[0] as { limit: number }).limit ?? 0) <= 20,
    )).toBe(true);
    expect(crm.listContacts).not.toHaveBeenCalled();
  });

  it('clears an unknown initialCustomerId instead of keeping a stale id', async () => {
    crm.getCustomer.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Bulunamadı.'));
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} initialCustomerId="c404" /></MemoryRouter>));
    await settle();
    await settleCustomerSearch();
    expect(crm.getCustomer).toHaveBeenCalledWith('c404');
    expect(selectedCustomerLabel()).not.toContain('A Klinik');
    expect(crm.listContacts).not.toHaveBeenCalled();
  });

  it('shows an embedded action to create a new Customer when the customer list is empty', async () => {
    crm.listCustomers.mockResolvedValue({ items: [], total: 0, limit: 200, offset: 0 });
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Yeni müşteri ekle')).toBe(true);
  });

  it('keeps the embedded create-customer action available when customers already exist', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Yeni müşteri ekle')).toBe(true);
  });

  it('locks double submit and reuses the action ID after a retryable error', async () => {
    const pending = deferred<never>(); jobs.createJobCard.mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi', true));
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle(); change(container.querySelector('#meeting-title')!, 'Görüşme');
    change(container.querySelector('#meeting-engagement-kind')!, 'PRODUCT_DEMO');
    await pickCustomerByName(container, 'meeting-customer', 'A Klinik'); await settle();
    change(container.querySelector('#meeting-scheduled-at')!, '2026-07-15T11:00');
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => form.requestSubmit()); form.requestSubmit();
    expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi', true)));
    await act(async () => form.requestSubmit());
    expect(jobs.createJobCard.mock.calls[1]![0].clientActionId).toBe('action-1');
    expect((container.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-07-15T11:00');
    expect(container.querySelector('#meeting-scheduled-ends-at')).toBeNull();
  });

  it('freezes the ambiguous meeting request and uses a fresh key after the original succeeds', async () => {
    const first = deferred<never>();
    jobs.createJobCard.mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ id: 'job-1', version: 1 })
      .mockResolvedValueOnce({ id: 'job-2', version: 1 });
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle(); change(container.querySelector('#meeting-title')!, 'Özgün görüşme');
    change(container.querySelector('#meeting-engagement-kind')!, 'PRODUCT_DEMO');
    await pickCustomerByName(container, 'meeting-customer', 'A Klinik'); await settle();
    change(container.querySelector('#meeting-scheduled-at')!, '2026-07-15T11:00');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => first.reject(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi', true)));
    await settle();
    expect(container.querySelector('[data-original-retry]')?.textContent).toBe('Aynı işlemi tekrar dene');
    expect(container.textContent).toContain('Görüşmenin planlanıp planlanmadığını doğrulayamadık.');
    expect(container.querySelector('[data-cancel-meeting]')).toHaveProperty('disabled', true);
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(jobs.createJobCard.mock.calls[1]![0]).toMatchObject({
      clientActionId: jobs.createJobCard.mock.calls[0]![0].clientActionId,
      title: 'Özgün görüşme', scheduledAt: localDateTimeToIso('2026-07-15T11:00'),
    });
    await settle(); change(container.querySelector('#meeting-title')!, 'Yeni görüşme');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard.mock.calls[2]![0].clientActionId).not.toBe(jobs.createJobCard.mock.calls[0]![0].clientActionId);
    expect(jobs.createJobCard.mock.calls[2]![0].title).toBe('Yeni görüşme');
  });

  it('uses the shared page-header and form-actions contract (T4A)', async () => {
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={() => {}} /></MemoryRouter>));
    await settle();
    expect(container.querySelector('.page-header')).toBeTruthy();
    expect(container.querySelector('.delivery-heading')).toBeNull();
    const actions = container.querySelector('.form-actions');
    expect(actions).toBeTruthy();
    // Heading must not contain the cancel button.
    expect(container.querySelector('.page-header [data-cancel-meeting]')).toBeNull();
    // Action footer contains both buttons with expected hooks.
    expect(actions!.querySelectorAll('.secondary-button').length).toBe(1);
    expect(actions!.querySelectorAll('.primary-button').length).toBe(1);
    expect(actions!.querySelector('[data-cancel-meeting]')).toBeTruthy();
    expect(actions!.querySelector('[type="submit"]')).toBeTruthy();
    // DOM order: secondary cancel first, primary submit second.
    const buttons = actions!.querySelectorAll('button');
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[0]?.textContent).toBe('Vazgeç');
    expect(buttons[1]?.classList.contains('primary-button')).toBe(true);
  });

  it('freezes the attempt when a committed success response cannot be parsed, then exact-retries', async () => {
    let keySeq = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true, value: vi.fn(() => `action-${++keySeq}`),
    });
    const first = deferred<never>();
    jobs.createJobCard.mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ id: 'meeting-1', version: 1 })
      .mockResolvedValueOnce({ id: 'meeting-2', version: 1 });
    await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    change(container.querySelector('#meeting-title')!, 'Özgün görüşme');
    change(container.querySelector('#meeting-engagement-kind')!, 'PRODUCT_DEMO');
    await pickCustomerByName(container, 'meeting-customer', 'A Klinik'); await settle();
    change(container.querySelector('#meeting-scheduled-at')!, '2026-07-15T11:00');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => first.reject(new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz yanıt alındı.', false)));
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-cancel-meeting]') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(jobs.createJobCard.mock.calls[1]![0]).toMatchObject({
      clientActionId: jobs.createJobCard.mock.calls[0]![0].clientActionId,
      title: 'Özgün görüşme',
    });
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeNull();

    change(container.querySelector('#meeting-title')!, 'Yeni görüşme');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard.mock.calls[2]![0].clientActionId)
      .not.toBe(jobs.createJobCard.mock.calls[0]![0].clientActionId);
  });

  describe('ENG-UI-C · existing customer follow-ups', () => {
    const plan = {
      id: 'card-a', title: 'İmplant takibi', version: 8, status: 'ACCEPTED', followUpInstructions: 'Ölçüleri görüşün.',
      assignedTo: staff.id, assigneeName: staff.name, source: 'ACTIVE_MEMBER', visitCycle: { id: 'cycle', version: 3 },
      scheduledAt: '2099-05-21T10:00:00.000Z', scheduledEndsAt: '2099-05-21T11:00:00.000Z', nextStep: 'REVIEW_EARLIER_TIME',
    };
    const other = { ...plan, id: 'card-b', title: 'Cihaz takibi', source: 'NON_ROUTINE', visitCycle: null,
      scheduledAt: '2099-06-21T10:00:00.000Z', scheduledEndsAt: '2099-06-21T11:00:00.000Z' };
    const page = (rows: unknown[], enabled = true) => Response.json({ items: rows, total: rows.length, offset: 0, limit: 6 },
      { headers: enabled ? { 'X-Bring-Forward-Enabled': 'true' } : {} });
    const api = vi.fn();
    const choices = () => [...container.querySelectorAll<HTMLButtonElement>('.meeting-follow-ups li button')];
    const move = () => container.querySelector<HTMLFormElement>('#earlier-follow-up')!.closest('form')!;
    const earlier = '2099-05-11T10:00';
    const scheduledAt = localDateTimeToIso(earlier);
    const receipt = { jobCardId: plan.id, jobCardVersion: 9, visitCycle: plan.visitCycle,
      previousScheduledAt: plan.scheduledAt, previousScheduledEndsAt: plan.scheduledEndsAt,
      scheduledAt, scheduledEndsAt: localDateTimeToIso('2099-05-11T11:00') };
    async function show(id = 'c1', user = staff) {
      await act(async () => root.render(<MemoryRouter><SalesMeetingCreateScreen user={user}
        onCancel={() => {}} onCreated={onCreated} initialCustomerId={id} /></MemoryRouter>));
      await settle();
    }
    async function choose(index = 0) {
      await act(async () => choices()[index]!.click());
      await act(async () => change(container.querySelector('#earlier-follow-up')!, earlier));
    }
    beforeEach(() => {
      crm.getCustomer.mockImplementation(async id => customer(id, 'A Klinik'));
      api.mockReset();
      vi.stubGlobal('fetch', (url: string, init: RequestInit) => url.endsWith('/available-slots')
        ? Promise.resolve(Response.json({}, { status: 503 })) : api(url, init));
    });

    const separate = () => container.querySelector<HTMLButtonElement>('.meeting-follow-ups > button')!;
    const create = () => container.querySelector<HTMLFormElement>('form')!;
    const primary = () => create().querySelector<HTMLButtonElement>('button[type=submit]')!;
    const time = () => container.querySelector<HTMLInputElement>('#earlier-follow-up')!;
    async function prepareDraft() {
      await act(async () => {
        change(container.querySelector('#meeting-title')!, 'Eğitim');
        change(container.querySelector('#meeting-engagement-kind')!, 'TRAINING');
        change(container.querySelector('#meeting-scheduled-at')!, earlier);
      });
    }

    it('gates keyboard and button creation on explicit choice, including a pending reread', async () => {
      const delayed = deferred<Response>();
      api.mockResolvedValueOnce(page([plan])).mockReturnValueOnce(delayed.promise);
      await show();
      expect(primary()?.disabled ?? true).toBe(true);
      await act(async () => separate().click());
      await prepareDraft();
      await act(async () => container.querySelector<HTMLButtonElement>('.field-group > .inline-action')!.click());
      await act(async () => create().requestSubmit());
      expect(jobs.createJobCard).not.toHaveBeenCalled();
      await act(async () => delayed.resolve(page([{ ...other, nextStep: 'OPEN_JOB' }])));
      expect(choices()).toHaveLength(0);
      expect(primary()?.disabled ?? true).toBe(true);
      await act(async () => create().requestSubmit());
      expect(jobs.createJobCard).not.toHaveBeenCalled();
      await act(async () => separate().click());
      expect(document.activeElement?.id).toBe('meeting-engagement-kind');
      await act(async () => create().requestSubmit());
      expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
      expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'c1', title: 'Eğitim' }));
    });

    it.each(['empty', 'legacy'])('permits ordinary creation on %s discovery without a separate decision', async kind => {
      api.mockResolvedValueOnce(kind === 'empty' ? page([]) : Response.json({}, { status: 404 }));
      await show();
      await prepareDraft();
      await act(async () => create().requestSubmit());
      expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
    });

    it('drops a separate decision on a new customer or session', async () => {
      api.mockImplementation(async () => page([plan]));
      await show();
      await act(async () => separate().click());
      crm.listCustomers.mockResolvedValue({ items: [customer('c2', 'B Klinik')], total: 1, limit: 20, offset: 0 });
      await clearCustomerSelection(container, 'meeting-customer');
      await pickCustomerByName(container, 'meeting-customer', 'B Klinik');
      await settle();
      expect(api.mock.calls.at(-1)![0]).toContain('/customers/c2/follow-up-plans?');
      expect(primary()?.disabled ?? true).toBe(true);
      await act(async () => separate().click());
      await show('c1', manager);
      expect(primary()?.disabled ?? true).toBe(true);
      expect(separate()).toBeTruthy();
    });

    it('keeps a valid time only for the same card, rechecks it and submits new versions on explicit confirmation', async () => {
      const updated = { ...plan, version: 10, visitCycle: { ...plan.visitCycle, version: 4 },
        scheduledAt: '2099-05-18T10:00:00.000Z', scheduledEndsAt: '2099-05-18T11:00:00.000Z' };
      api.mockResolvedValueOnce(page([plan])).mockResolvedValueOnce(Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }))
        .mockResolvedValueOnce(page([other, updated])).mockResolvedValueOnce(Response.json({ ...receipt,
          jobCardVersion: 11, visitCycle: updated.visitCycle, previousScheduledAt: updated.scheduledAt,
          previousScheduledEndsAt: updated.scheduledEndsAt }));
      await show();
      await choose();
      await act(async () => move().requestSubmit());
      await act(async () => move().querySelector<HTMLButtonElement>('.secondary-button')!.click());
      await act(async () => choices()[1]!.click());
      expect(time().value).toBe(earlier);
      expect(api).toHaveBeenCalledTimes(3);
      await act(async () => move().requestSubmit());
      const body = JSON.parse(api.mock.calls[3]![1].body);
      expect(body).toMatchObject({ expectedVersion: 10, expectedVisitCycle: updated.visitCycle, scheduledAt });
      expect(body.clientActionId).not.toBe(JSON.parse(api.mock.calls[1]![1].body).clientActionId);
      expect(container.textContent).toContain('Takip öne alındı');
    });

    it.each(['other card', 'earlier schedule', 'customer', 'actor'])('does not reuse stale time for %s', async scenario => {
      const refreshed = scenario === 'other card' ? other : scenario === 'earlier schedule'
        ? { ...plan, scheduledAt: '2099-05-10T10:00:00.000Z' } : plan;
      api.mockResolvedValueOnce(page([plan])).mockResolvedValueOnce(Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }))
        .mockImplementation(async () => page([refreshed]));
      await show();
      await choose();
      await act(async () => move().requestSubmit());
      await act(async () => move().querySelector<HTMLButtonElement>('.secondary-button')!.click());
      if (scenario === 'customer') await show('c2');
      if (scenario === 'actor') await show('c1', manager);
      await act(async () => choices()[0]!.click());
      expect(time().value).toBe('');
    });

    it.each(['MANAGER', 'ADMIN', 'STAFF'] as const)('shows the acceptance effect before and after an accepted move for %s', async role => {
      api.mockResolvedValueOnce(page([plan])).mockResolvedValueOnce(Response.json(receipt));
      await show('c1', role === 'STAFF' ? staff : { ...manager, role });
      await choose();
      expect(container.textContent!.includes('işi yeniden kabul etmeli')).toBe(role !== 'STAFF');
      await act(async () => move().requestSubmit());
      expect(container.textContent!.includes('kabulü kaldırıldı')).toBe(role !== 'STAFF');
      expect(container.textContent!.includes('yeniden kabul')).toBe(role !== 'STAFF');
    });

    it('never promises an acceptance reset for a new offer', async () => {
      api.mockResolvedValueOnce(page([{ ...plan, status: 'NEW' }])).mockResolvedValueOnce(Response.json(receipt));
      await show('c1', manager);
      await choose();
      expect(container.textContent).not.toContain('işi yeniden kabul etmeli');
      await act(async () => move().requestSubmit());
      expect(container.textContent).not.toContain('kabulü kaldırıldı');
    });

    it('does not convert a missing route or a failed request into a verified empty result', async () => {
      api.mockResolvedValueOnce(Response.json({}, { status: 404 }))
        .mockResolvedValueOnce(Response.json({}, { status: 503 })).mockResolvedValueOnce(page([]));
      await show();
      expect(container.textContent).not.toContain('açık takip yok');
      expect(container.querySelector('#meeting-title')).toBeTruthy();
      await show('c2');
      expect(container.textContent).toContain('Açık takipler doğrulanamadı');
      await act(async () => container.querySelector<HTMLButtonElement>('.field-error button')!.click());
      expect(container.textContent).toContain('Görüntüleyebileceğiniz açık takip yok');
    });

    it('offers no move to a manager on a discovery-only server and distinguishes read-only reasons', async () => {
      api.mockResolvedValueOnce(page([plan], false));
      await show('c1', manager);
      expect(choices()).toHaveLength(0);
      expect(container.textContent).toContain('yalnızca görüntülenebilir');
      api.mockResolvedValueOnce(page(['OPEN_JOB', 'REVIEW_TIMING', 'REVIEW_ASSIGNMENT', 'CONTACT_MANAGEMENT']
        .map((nextStep, i) => ({ ...other, id: String(i), nextStep, source: 'UNKNOWN_LEGACY' }))));
      await show('c2');
      expect(choices()).toHaveLength(0);
      for (const text of ['Atama durumunu', 'Karttaki planı', 'yöneticinizle', 'İş kartından', 'bağlantısı doğrulanamadı']) {
        expect(container.textContent).toContain(text);
      }
      expect(container.textContent).not.toContain('Rutin ziyaret sürüyor');
    });

    it('discards late pages and clears the selected plan across customer and actor changes', async () => {
      const late = deferred<Response>();
      api.mockReturnValueOnce(late.promise).mockResolvedValueOnce(page([other])).mockResolvedValueOnce(page([]));
      await show();
      await show('c2');
      await act(async () => late.resolve(page([plan])));
      expect(container.textContent).not.toContain(plan.title);
      await choose();
      expect(container.textContent).toContain(other.title);
      await show('c2', manager);
      expect(container.textContent).not.toContain(other.title);
      expect(container.querySelector('#earlier-follow-up')).toBeNull();
    });

    it('keeps the independent create draft, never preselects and sends only the chosen one-off identity', async () => {
      api.mockResolvedValueOnce(page([plan, other])).mockResolvedValueOnce(page([plan, other]))
        .mockResolvedValueOnce(page([plan, other])).mockResolvedValueOnce(Response.json({}, { status: 409 }));
      await show();
      expect(api.mock.calls[0]![0]).toBe('/api/job-cards/customers/c1/follow-up-plans?limit=6&offset=0');
      expect(container.textContent).toContain('Tek seferlik takip');
      expect(container.querySelector('#earlier-follow-up')).toBeNull();
      await act(async () => container.querySelector<HTMLButtonElement>('.meeting-follow-ups > button')!.click());
      expect(document.activeElement?.id).toBe('meeting-engagement-kind');
      expect(choices()).toHaveLength(0);
      await prepareDraft();
      await act(async () => container.querySelector<HTMLButtonElement>('.field-group > .inline-action')!.click());
      await act(async () => choices()[1]!.click());
      expect((container.querySelector('#earlier-follow-up') as HTMLInputElement).value).toBe(earlier);
      await act(async () => move().querySelector<HTMLButtonElement>('.secondary-button')!.click());
      await choose(1);
      await act(async () => move().requestSubmit());
      expect(api.mock.calls[3]![0]).toBe('/api/job-cards/card-b/bring-forward');
      expect(JSON.parse(api.mock.calls[3]![1].body)).toEqual({ clientActionId: expect.any(String), customerId: 'c1',
        expectedVersion: 8, expectedVisitCycle: null, type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', scheduledAt });
      expect(container.textContent).toContain('Takipleri yenileyip güncel takibi seçin');
      const refresh = move().querySelector<HTMLButtonElement>('.secondary-button')!;
      expect(refresh.textContent).toBe('Takipleri yenile');
      api.mockResolvedValueOnce(page([plan]));
      await act(async () => refresh.click());
      expect(choices()).toHaveLength(1);
      expect(container.textContent).not.toContain(other.title);
      await act(async () => separate().click());
      expect(container.querySelector<HTMLInputElement>('#meeting-title')!.value).toBe('Eğitim');
      expect(jobs.createJobCard).not.toHaveBeenCalled();
    });

    it('separates first visits from active members and rejects contradictory membership evidence', async () => {
      api.mockResolvedValueOnce(page(['NEW', 'IN_PROGRESS', 'WAITING_APPROVAL'].map((status, i) =>
        ({ ...other, id: String(i), status, source: 'ROUTINE_ROOT' }))))
        .mockResolvedValueOnce(page([{ ...plan, visitCycle: null }]));
      await show();
      expect(choices()).toHaveLength(1);
      for (const label of ['İlk ziyaret planlandı', 'İlk ziyaret sürüyor', 'İlk ziyaret değerlendirmede']) {
        expect(container.textContent).toContain(label);
      }
      expect(container.textContent).not.toContain('Rutin ziyaret sürüyor');
      await show('c2');
      expect(container.textContent).toContain('Açık takipler doğrulanamadı');
      expect(choices()).toHaveLength(0);
    });

    it.each(['CALENDAR_CONFLICT', 'CUSTOMER_VISIT_DUPLICATE'])('corrects %s with a fresh command for the same card', async code => {
      api.mockResolvedValueOnce(page([plan]))
        .mockResolvedValueOnce(Response.json({ code, error: 'Dolu saat.' }, { status: 409 }))
        .mockResolvedValueOnce(Response.json(receipt));
      await show('c1', manager);
      await choose();
      await act(async () => change(container.querySelector('#earlier-follow-up')!, '2099-05-11T11:00'));
      await act(async () => move().requestSubmit());
      expect(container.textContent).toContain('Dolu saat.');
      await act(async () => change(container.querySelector('#earlier-follow-up')!, earlier));
      await act(async () => move().requestSubmit());
      const [first, second] = api.mock.calls.slice(1).map(call => JSON.parse(call[1].body));
      expect(second.clientActionId).not.toBe(first.clientActionId);
      expect(second).toEqual({ ...first, clientActionId: second.clientActionId, scheduledAt });
      expect(container.textContent).toContain('Takip öne alındı');
    });

    it.each(['lost', 'wrong card', 'wrong cycle', 'wrong time', 'skipped version'])('replays one unchanged attempt after %s', async reason => {
      const first = deferred<Response>();
      api.mockResolvedValueOnce(page([plan])).mockReturnValueOnce(first.promise).mockResolvedValueOnce(Response.json(receipt));
      await show();
      await act(async () => choices()[0]!.click());
      expect((container.querySelector('#earlier-follow-up') as HTMLInputElement).value).toBe('');
      await act(async () => change(container.querySelector('#earlier-follow-up')!, '2099-07-01T11:00'));
      await act(async () => move().requestSubmit());
      expect(document.activeElement?.id).toBe('move-error');
      expect(api).toHaveBeenCalledTimes(1);
      await act(async () => change(container.querySelector('#earlier-follow-up')!, earlier));
      await act(async () => { move().requestSubmit(); move().requestSubmit(); });
      expect(api).toHaveBeenCalledTimes(2);
      await act(async () => {
        if (reason === 'lost') first.reject(new Error('connection lost'));
        else first.resolve(Response.json({ ...receipt, ...(reason === 'wrong card' ? { jobCardId: 'other' }
          : reason === 'wrong cycle' ? { visitCycle: null }
          : reason === 'skipped version' ? { jobCardVersion: 10 } : { scheduledAt: plan.scheduledAt }) }));
      });
      expect(container.textContent).toContain('Aynı işlemi tekrar dene');
      await act(async () => move().requestSubmit());
      expect(api.mock.calls[2]).toEqual(api.mock.calls[1]);
      expect(JSON.parse(api.mock.calls[1]![1].body).expectedVisitCycle).toEqual(plan.visitCycle);
      expect(container.textContent).toContain('Takip öne alındı');
      expect(container.querySelector('a[href="/jobs/card-a"]')).toBeTruthy();
      expect(jobs.createJobCard).not.toHaveBeenCalled();
    });

    it.each([401, 403, 404])('removes plan details and replay on definitive access loss %i', async status => {
      api.mockResolvedValueOnce(page([plan])).mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(Response.json({}, { status }));
      await show();
      await choose();
      await act(async () => move().requestSubmit());
      await act(async () => move().requestSubmit());
      expect(container.textContent).toContain('Takip artık görüntülenemiyor');
      expect(container.textContent).not.toContain(plan.title);
      expect(container.textContent).not.toContain('Aynı işlemi tekrar dene');
    });
  });
});
