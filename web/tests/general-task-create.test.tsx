/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GeneralTaskCreateScreen } from '../src/GeneralTaskCreate';
import { localDateTimeToIso } from '../src/jobs/scheduling';
import { ApiError, type CurrentUser } from '../src/services/api';
import { setCustomerPhone } from './helpers/customer-phone';
import {
  clearCustomerSelection, customerOptionTitles, openCustomerSearchDropdown,
  pickCustomerByName, searchCustomer, selectCustomerOption, settleCustomerSearch,
  stubMatchMedia as stubHarnessMatchMedia,
} from './customer-search-select-harness';
import { stubMatchMedia } from './helpers/match-media';
import { clickGuard, GUARD_ELSEWHERE, guardDialog, leave, renderInGuardedRouter } from './unsaved-guard-router';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let uuidSeq = 0;

const jobs = vi.hoisted(() => ({ createJobCard: vi.fn() }));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));
const crm = vi.hoisted(() => ({
  listCustomers: vi.fn(), getCustomer: vi.fn(), listContacts: vi.fn(), createCustomer: vi.fn(), createContact: vi.fn(),
}));
const scheduling = vi.hoisted(() => ({
  defaultScheduledLocalValue: vi.fn(() => '2026-07-17T14:30'),
  localDateTimeToIso: (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
    if (!match) throw new Error(value);
    return new Date(
      Number(match[1]), Number(match[2]) - 1, Number(match[3]),
      Number(match[4]), Number(match[5]), 0, 0,
    ).toISOString();
  },
}));
vi.mock('../src/jobs/jobs-api', async (original) => ({
  ...await original<typeof import('../src/jobs/jobs-api')>(), ...jobs,
}));
vi.mock('../src/services/people-api', async (original) => ({
  ...await original<typeof import('../src/services/people-api')>(), ...people,
}));
vi.mock('../src/services/crm-api', async (original) => ({
  ...await original<typeof import('../src/services/crm-api')>(), ...crm,
}));
vi.mock('../src/jobs/scheduling', async (original) => ({
  ...await original<typeof import('../src/jobs/scheduling')>(), ...scheduling,
}));

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Murat Yönetici', email: 'm@test.local',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
};
const staff: CurrentUser = { ...manager, id: 'staff-1', name: 'Ayşe Personel', role: 'STAFF' };
const profile = (id: string, name: string, isActive = true) => ({
  id: `profile-${id}`, user: { id, organizationId: 'org-1', name, email: `${id}@test.local`,
    role: 'STAFF', mustChangePassword: false, isActive, version: 1,
    lastLoginAt: null, createdAt: '', updatedAt: '' },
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
  const prototype = element instanceof HTMLSelectElement
    ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

function resizeTo(width: number) {
  stubMatchMedia({ narrow: width < 1024 });
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
}

describe('General Task quick create', () => {
  let root: Root; let container: HTMLDivElement; let onCreated: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.clearAllMocks();
    resizeTo(1024);
    stubHarnessMatchMedia();
    scheduling.defaultScheduledLocalValue.mockReturnValue('2026-07-17T14:30');
    uuidSeq = 0; Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: vi.fn(() => `action-${++uuidSeq}`) });
    people.listStaff.mockResolvedValue([profile('staff-1', 'Ayşe'), profile('staff-2', 'Bora')]);
    crm.listCustomers.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    crm.listContacts.mockResolvedValue({ items: [], total: 0, limit: 200, offset: 0 });
    crm.createCustomer.mockResolvedValue({
      id: 'customer-created', organizationId: 'org-1', name: 'Yeni Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, assignedStaffName: null, status: 'prospect', version: 1, primaryContact: null,
    });
    crm.createContact.mockResolvedValue({});
    jobs.createJobCard.mockResolvedValue({ id: 'job-task-1', version: 1 });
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
    const select = container.querySelector('#task-customer')?.closest('.ant-select');
    return select?.querySelector('.ant-select-content')?.textContent ?? '';
  }

  function openOptional() {
    const details = container.querySelector('details')!;
    details.open = true;
    return act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
  }

  it('keeps Staff ownership fixed and starts with an empty planned time until explicitly set', async () => {
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    expect(people.listStaff).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Ayşe Personel');
    expect(container.querySelector('#task-assignee')).toBeNull();
    expect(scheduling.defaultScheduledLocalValue).not.toHaveBeenCalled();
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('');
    change(container.querySelector('#task-title') as HTMLInputElement, '  Doktoru ara  ');
    change(container.querySelector('#task-description') as HTMLTextAreaElement, '  Randevu durumunu sor  ');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-17T14:30');

    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());

    expect(jobs.createJobCard).toHaveBeenCalledWith({
      clientActionId: 'action-1', type: 'GENERAL_TASK', title: 'Doktoru ara',
      assignedTo: 'staff-1', description: 'Randevu durumunu sor', priority: 'normal',
      dueDate: null, scheduledAt: localDateTimeToIso('2026-07-17T14:30'),
      customerId: null, contactId: null,
    });
    expect(onCreated).toHaveBeenCalledWith('job-task-1');
  });

  it('renders and commits the compact wheel trigger without adding a form name', async () => {
    resizeTo(390);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));

    const trigger = container.querySelector<HTMLButtonElement>('#task-scheduled-at')!;
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.hasAttribute('name')).toBe(false);
    expect(trigger.textContent).toContain('Seçin');
    await act(async () => trigger.click());
    const hour = document.querySelector<HTMLElement>('[role="spinbutton"][aria-label="Saat"]')!;
    await act(async () => {
      hour.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    const ok = [...document.querySelectorAll<HTMLButtonElement>('.wheel-sheet-actions button')]
      .find((button) => button.textContent === 'Tamam')!;
    await act(async () => ok.click());
    expect(trigger.textContent).not.toContain('Seçin');
    expect(document.body.style.overflow).toBe('');
  });

  it('submits scheduledAt null by default and supports quick schedule chips', async () => {
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    change(container.querySelector('#task-title') as HTMLInputElement, 'Takip et');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({
      scheduledAt: null, dueDate: null,
    }));

    const quickChip = container.querySelector('.schedule-quick-chip') as HTMLButtonElement;
    expect(quickChip).not.toBeNull();
    await act(async () => quickChip.click());
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).not.toBe('');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenLastCalledWith(expect.objectContaining({
      scheduledAt: null, dueDate: null,
    }));
  });

  it('preserves a user-edited planned time across validation errors and staff retry', async () => {
    people.listStaff.mockRejectedValueOnce(new Error('Bağlantı yok'))
      .mockResolvedValueOnce([profile('staff-1', 'Ayşe'), profile('staff-2', 'Bora')]);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-08-10T08:30');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).not.toHaveBeenCalled();
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T08:30');
    await act(async () => (container.querySelector('[data-retry-staff]') as HTMLButtonElement).click());
    await settle();
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T08:30');
    expect(scheduling.defaultScheduledLocalValue).not.toHaveBeenCalled();
  });

  describe('UI-GUARD-001 phase 5: leaving an unsent task', () => {
    const path = '/jobs/new/task';
    async function renderGuarded(created: (id: string) => void = onCreated) {
      const router = await renderInGuardedRouter(root, path,
        <GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={created} />);
      await settle();
      return router;
    }

    it('lets an untouched form leave and holds a leave after a typed title', async () => {
      const router = await renderGuarded();
      await leave(router);
      expect(guardDialog()).toBeNull();
      await act(async () => { void router.navigate(path); });
      await settle();
      await act(async () => change(container.querySelector('#task-title') as HTMLInputElement, 'Doktoru ara'));
      await leave(router);
      expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
      await clickGuard('Düzenlemeye devam et');
      expect(router.state.location.pathname).toBe(path);
    });

    it('counts a value held only in component state, such as a quick schedule chip', async () => {
      const router = await renderGuarded();
      const chip = container.querySelector('.schedule-quick-chip') as HTMLButtonElement;
      await act(async () => {
        chip.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        chip.click();
      });
      await leave(router);
      expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
    });

    it('releases the guard for the post-create navigation', async () => {
      let router: Awaited<ReturnType<typeof renderGuarded>> | null = null;
      router = await renderGuarded((id) => { void router!.navigate(`/jobs/${id}`); });
      await act(async () => change(container.querySelector('#task-title') as HTMLInputElement, 'Doktoru ara'));
      await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
      await settle();
      expect(guardDialog()).toBeNull();
      expect(router.state.location.pathname).toBe('/jobs/job-task-1');
    });

    it('holds a leave with the unconfirmed copy after an unknown-outcome create', async () => {
      jobs.createJobCard.mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true));
      const router = await renderGuarded();
      await act(async () => change(container.querySelector('#task-title') as HTMLInputElement, 'Doktoru ara'));
      await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
      await settle();
      await leave(router);
      expect(guardDialog()?.textContent).toContain('Kaydın sonucu doğrulanamadı');
      await clickGuard('Yine de ayrıl');
      expect(router.state.location.pathname).toBe(GUARD_ELSEWHERE);
    });
  });

  it('uses the existing design-system border token for optional fields', () => {
    const styles = readFileSync(`${process.cwd()}/src/styles.css`, 'utf8');

    expect(styles).toContain('.task-optional');
    expect(styles).not.toContain('var(--border)');
  });

  it('loads only active Staff and offers an inline retry after failure', async () => {
    people.listStaff.mockRejectedValueOnce(new Error('Bağlantı yok'))
      .mockResolvedValueOnce([profile('staff-1', 'Ayşe'), profile('inactive', 'Pasif', false)]);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    expect(container.textContent).toContain('Personel listesi yüklenemedi');

    await act(async () => (container.querySelector('[data-retry-staff]') as HTMLButtonElement).click());
    await settle();

    expect(people.listStaff).toHaveBeenCalledTimes(2);
    const options = Array.from((container.querySelector('#task-assignee') as HTMLSelectElement).options)
      .map((option) => option.text);
    expect(options).toContain('Ayşe');
    expect(options).not.toContain('Pasif');
  });

  it('submits the exact manager body with optional operational context', async () => {
    crm.listCustomers.mockResolvedValue({
      items: [customer('c1', 'A Klinik')], total: 1, limit: 20, offset: 0,
    });
    crm.listContacts.mockResolvedValue({
      items: [contact('c1', 'contact-1', 'Dr. Ayşe')], total: 1, limit: 200, offset: 0,
    });
    await act(async () => root.render(
      <MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>,
    ));
    await settle();
    const details = container.querySelector('details')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();

    await act(async () => {
      change(container.querySelector('#task-title') as HTMLInputElement, 'Klinik dönüşünü takip et');
      change(container.querySelector('#task-description') as HTMLTextAreaElement, 'Teklif yanıtını öğren');
      change(container.querySelector('#task-assignee') as HTMLSelectElement, 'staff-2');
      change(container.querySelector('#task-priority') as HTMLSelectElement, 'high');
      change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-20T14:00');
    });
    await pickCustomerByName(container, 'task-customer', 'A Klinik');
    await act(async () => change(container.querySelector('#task-contact') as HTMLSelectElement, 'contact-1'));
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());

    expect(jobs.createJobCard).toHaveBeenCalledWith({
      clientActionId: 'action-1', type: 'GENERAL_TASK', title: 'Klinik dönüşünü takip et',
      assignedTo: 'staff-2', description: 'Teklif yanıtını öğren', priority: 'high',
      dueDate: null, scheduledAt: localDateTimeToIso('2026-07-20T14:00'),
      customerId: 'c1', contactId: 'contact-1',
    });
    expect(onCreated).toHaveBeenCalledWith('job-task-1');
  });

  it('offers an explicit cancel action', async () => {
    const onCancel = vi.fn();
    await act(async () => root.render(
      <MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={onCancel} onCreated={onCreated} /></MemoryRouter>,
    ));
    await act(async () => (container.querySelector('[data-cancel-task]') as HTMLButtonElement).click());
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('guides detailed customer-independent operational work for every creator role', async () => {
    for (const creator of [staff, manager]) {
      await act(async () => root.render(
        <MemoryRouter><GeneralTaskCreateScreen user={creator} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>,
      ));
      await settle();
      const intro = container.querySelector('.page-header-description')?.textContent ?? '';
      expect(intro).toContain('Yapılacak işi ve sorumlusunu belirleyin.');
      expect(intro).toContain('Müşteri bağlantısı isteğe bağlıdır.');
      expect(container.textContent).not.toContain('Takip edilmesi gereken işi kısa ve açık biçimde kaydedin.');

      const title = container.querySelector<HTMLInputElement>('#task-title')!;
      expect(title.getAttribute('placeholder')).toBe('Örn. Klinik eğitim materyallerini hazırla');

      const description = container.querySelector<HTMLTextAreaElement>('#task-description')!;
      expect(description.getAttribute('placeholder')).toBe(
        "Örn. Cuma günkü ürün eğitimi için sunumu ve broşürleri hazırla.",
      );
      expect(description.getAttribute('rows')).toBe('3');
      expect(description.getAttribute('aria-describedby')).toBe('task-description-help');
      const helper = container.querySelector('#task-description-help');
      expect(helper?.textContent).toBe(
        'Görevin nerede ve nasıl yapılacağını, varsa dikkat edilecek noktaları yazın.',
      );
      await act(async () => root.unmount());
      container = document.createElement('div'); document.body.append(container);
      root = createRoot(container);
    }
  });

  it('keeps disclosure labels and moves focus to an associated error summary', async () => {
    await act(async () => root.render(
      <MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>,
    ));
    const disclosure = container.querySelector('details.task-optional')!;
    expect(disclosure.querySelector('summary')?.textContent).toContain('Müşteri ve öncelik');
    // The optional scheduling field starts empty outside the optional disclosure.
    expect(container.querySelector('#task-scheduled-at')?.closest('details')).toBeNull();
    expect(container.querySelector<HTMLInputElement>('#task-scheduled-at')?.value).toBe('');
    for (const label of ['Başlık', 'Açıklama (isteğe bağlı)', 'Öncelik', 'Planlanan zaman (isteğe bağlı)',
      'Müşteri (isteğe bağlı)', 'İlgili kişi (isteğe bağlı)']) {
      expect(container.textContent).toContain(label);
    }

    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    const summary = container.querySelector<HTMLElement>('.form-error')!;
    const title = container.querySelector<HTMLInputElement>('#task-title')!;
    expect(summary.getAttribute('role')).toBe('alert');
    expect(summary.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(summary);
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(title.getAttribute('aria-describedby')).toBe('task-title-error');
    expect(container.querySelector('#task-title-error')?.textContent)
      .toContain('Başlık 1 ile 255 karakter arasında olmalıdır');
  });

  it('bounds optional Customer search pages and clears stale Contact state', async () => {
    crm.listCustomers.mockImplementation(({ q, offset }: { q?: string; offset: number }) => Promise.resolve(
      q === 'B'
        ? { items: [customer('c2', 'B Klinik')], total: 1, limit: 20, offset: 0 }
        : offset === 0
          ? { items: [customer('c1', 'A Klinik')], total: 3, limit: 20, offset: 0 }
          : { items: [], total: 0, limit: 20, offset },
    ));
    const first = deferred<unknown>();
    crm.listContacts.mockImplementation((id: string, { offset }: { offset: number }) => {
      if (id === 'c1') return first.promise;
      return Promise.resolve(offset === 0
        ? { items: [contact('c2', 'b1', 'Dr. Bora')], total: 2, limit: 200, offset: 0 }
        : { items: [contact('c2', 'b2', 'Selin')], total: 2, limit: 200, offset: 1 });
    });
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details')!; details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    // The selector loads only the bounded first page; no full-catalog loop.
    expect(crm.listCustomers.mock.calls.map((call) => call[0].offset)).toEqual([0]);
    expect(crm.listCustomers.mock.calls.every((call) => (call[0].limit ?? 0) <= 20)).toBe(true);

    await pickCustomerByName(container, 'task-customer', 'A Klinik');
    await clearCustomerSelection(container, 'task-customer');
    await openCustomerSearchDropdown(container, 'task-customer');
    await searchCustomer(container, 'B');
    await selectCustomerOption(0);
    await settle();
    expect(crm.listCustomers.mock.calls.every((call) => (call[0].limit ?? 0) <= 20)).toBe(true);
    expect(crm.listContacts.mock.calls.filter((call) => call[0] === 'c2').map((call) => call[1].offset))
      .toEqual([0, 1]);

    // The stale c1 response resolved after the switch must not win.
    await act(async () => first.resolve({ items: [contact('c1', 'old', 'Dr. Eski')], total: 1, limit: 200, offset: 0 }));
    const contactSelect = container.querySelector('#task-contact') as HTMLSelectElement;
    expect(contactSelect.textContent).toContain('Dr. Bora');
    expect(contactSelect.textContent).not.toContain('Dr. Eski');
    await clearCustomerSelection(container, 'task-customer');
    expect(contactSelect.value).toBe('');
    expect(contactSelect.disabled).toBe(true);
  });

  it('allows context-free submit after optional CRM loading fails', async () => {
    crm.listCustomers.mockRejectedValue(new Error('CRM yok'));
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details')!; details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    expect(container.textContent).toContain('Müşteriler yüklenemedi');
    change(container.querySelector('#task-title') as HTMLInputElement, 'Takip et');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({ customerId: null, contactId: null }));
  });

  it('auto-selects Customer and loads Contacts when initialCustomerId resolves directly', async () => {
    crm.listCustomers.mockResolvedValue({
      items: [customer('c2', 'B Klinik')], total: 1, limit: 20, offset: 0,
    });
    crm.getCustomer.mockResolvedValue(customer('c1', 'A Klinik'));
    crm.listContacts.mockResolvedValue({
      items: [contact('c1', 'ct1', 'Dr. Ayşe')], total: 1, limit: 200, offset: 0,
    });
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} initialCustomerId="c1" /></MemoryRouter>));
    const details = container.querySelector('details')!; details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    const customerSelect = container.querySelector('#task-customer')?.closest('.ant-select');
    expect(customerSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('A Klinik');
    expect(container.querySelector('#task-contact')?.textContent).toContain('Dr. Ayşe');
    // The direct initial resolution never prefetches the whole catalog.
    expect(crm.listCustomers.mock.calls.every((call) => (call[0].limit ?? 0) <= 20)).toBe(true);
  });

  it('shows an embedded create-customer action when the customer list is empty', async () => {
    crm.listCustomers.mockResolvedValue({ items: [], total: 0, limit: 200, offset: 0 });
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details')!; details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Yeni müşteri ekle')).toBe(true);
  });

  it('keeps the embedded create-customer action available when customers already exist', async () => {
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details')!; details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Yeni müşteri ekle')).toBe(true);
  });

  it('creates and selects a customer while preserving task fields and clearing only Contact', async () => {
    crm.listCustomers.mockResolvedValue({
      items: [customer('c1', 'Eski Klinik')], total: 1, limit: 20, offset: 0,
    });
    crm.listContacts.mockImplementation((id: string) => Promise.resolve(id === 'c1'
      ? { items: [contact('c1', 'contact-1', 'Dr. Eski')], total: 1, limit: 200, offset: 0 }
      : { items: [], total: 0, limit: 200, offset: 0 }));
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    change(container.querySelector('#task-title') as HTMLInputElement, 'Taslak görev');
    change(container.querySelector('#task-description') as HTMLTextAreaElement, 'Açıklama korunmalı');
    change(container.querySelector('#task-assignee') as HTMLSelectElement, 'staff-2');
    change(container.querySelector('#task-priority') as HTMLSelectElement, 'high');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-22T13:00');
    await pickCustomerByName(container, 'task-customer', 'Eski Klinik');
    await act(async () => change(container.querySelector('#task-contact') as HTMLSelectElement, 'contact-1'));

    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    const createdSelect = container.querySelector('#task-customer')?.closest('.ant-select');
    expect(createdSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('Yeni Klinik');
    expect((container.querySelector('#task-contact') as HTMLSelectElement).value).toBe('');
    expect((container.querySelector('#task-title') as HTMLInputElement).value).toBe('Taslak görev');
    expect((container.querySelector('#task-description') as HTMLTextAreaElement).value).toBe('Açıklama korunmalı');
    expect((container.querySelector('#task-assignee') as HTMLSelectElement).value).toBe('staff-2');
    expect((container.querySelector('#task-priority') as HTMLSelectElement).value).toBe('high');
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-07-22T13:00');
    expect(jobs.createJobCard).not.toHaveBeenCalled();
  });

  it('cancels the customer side flow without resetting the task draft', async () => {
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    change(container.querySelector('#task-title') as HTMLInputElement, 'İptal edilecek görev');
    change(container.querySelector('#task-description') as HTMLTextAreaElement, 'Taslak açıklama');
    change(container.querySelector('#task-assignee') as HTMLSelectElement, 'staff-2');
    change(container.querySelector('#task-priority') as HTMLSelectElement, 'urgent');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-22T13:00');
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-servora-form-drawer="true"] .customer-form button[type="button"]') as HTMLButtonElement).click();
    });

    expect(container.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    expect(crm.createCustomer).not.toHaveBeenCalled();
    expect((container.querySelector('#task-title') as HTMLInputElement).value).toBe('İptal edilecek görev');
    expect((container.querySelector('#task-description') as HTMLTextAreaElement).value).toBe('Taslak açıklama');
    expect((container.querySelector('#task-assignee') as HTMLSelectElement).value).toBe('staff-2');
    expect((container.querySelector('#task-priority') as HTMLSelectElement).value).toBe('urgent');
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-07-22T13:00');
  });

  it('keeps the task draft mounted when customer creation returns an API error', async () => {
    crm.createCustomer.mockRejectedValueOnce(new Error('Müşteri servisi 503'));
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    await settle();
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();
    change(container.querySelector('#task-title') as HTMLInputElement, 'Hata sonrası görev');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-22T13:00');
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Hatalı Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    expect(container.querySelector('[data-servora-form-drawer="true"]')).not.toBeNull();
    expect(container.querySelector('[data-servora-form-drawer="true"] [role="alert"]')?.textContent).toContain('Müşteri servisi 503');
    expect((container.querySelector('#task-title') as HTMLInputElement).value).toBe('Hata sonrası görev');
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-07-22T13:00');
    expect(jobs.createJobCard).not.toHaveBeenCalled();
  });

  it('keeps a newly-created Customer selected when the optional list resolves late', async () => {
    const initial = deferred<{ items: ReturnType<typeof customer>[]; total: number; limit: number; offset: number }>();
    crm.listCustomers.mockReturnValueOnce(initial.promise);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));

    change(container.querySelector('#task-title') as HTMLInputElement, 'Taslak görev');
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();

    const pinnedSelect = container.querySelector('#task-customer')?.closest('.ant-select');
    expect(pinnedSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('Yeni Klinik');
    initial.resolve({ items: [customer('customer-1', 'Eski Klinik')], total: 1, limit: 20, offset: 0 });
    await settle();

    expect(pinnedSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('Yeni Klinik');
    await openCustomerSearchDropdown(container, 'task-customer');
    await settleCustomerSearch();
    expect(customerOptionTitles().join(' ')).toContain('Yeni Klinik');
    expect(container.querySelector('#task-title')).toHaveProperty('value', 'Taslak görev');
    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
  });

  it('keeps the optional Customer reference usable when its initial list fails after creation', async () => {
    const initial = deferred<{ items: ReturnType<typeof customer>[]; total: number; limit: number; offset: number }>();
    crm.listCustomers.mockReturnValueOnce(initial.promise);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await settle();
    initial.reject(new Error('İlk müşteri listesi başarısız'));
    await settle();

    const failedSelect = container.querySelector('#task-customer')?.closest('.ant-select');
    expect(failedSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('Yeni Klinik');
    // The failed first page keeps its retry path while the pinned selection stays usable.
    expect(container.textContent).toContain('Tekrar dene');
  });

  it('uses a later same-ID canonical Customer without resetting the task draft or Contact dependency', async () => {
    const create = deferred<Awaited<ReturnType<typeof crm.createCustomer>>>();
    const canonical = {
      ...customer('customer-created', 'Canonical Klinik'),
      assignedStaffName: 'Canonical Sorumlu',
      primaryContact: { id: 'contact-canonical', name: 'Dr. Canonical', title: 'Doktor' },
      version: 2,
    };
    crm.listCustomers
      .mockRejectedValueOnce(new Error('İlk müşteri listesi başarısız'))
      .mockResolvedValueOnce({ items: [canonical], total: 1, limit: 20, offset: 0 });
    crm.createCustomer.mockReturnValueOnce(create.promise);
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    const details = container.querySelector('details.task-optional')!;
    details.open = true;
    await act(async () => details.dispatchEvent(new Event('toggle', { bubbles: true })));
    await settle();

    const retry = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Tekrar dene') as HTMLButtonElement;
    change(container.querySelector('#task-title') as HTMLInputElement, 'Canonical refresh görevi');
    await act(async () => {
      (Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(container.querySelector('#customer-name') as HTMLInputElement, 'Snapshot Klinik');
    await setCustomerPhone(container, '05321234567');
    await act(async () => (container.querySelector('.customer-form') as HTMLFormElement).requestSubmit());

    await act(async () => {
      create.resolve({
        id: 'customer-created', organizationId: 'org-1', name: 'Snapshot Klinik', customerType: 'clinic',
        taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
        assignedStaffUserId: null, status: 'prospect', version: 1,
      });
      await Promise.resolve();
      await Promise.resolve();
      retry.click();
    });
    await settle();

    await openCustomerSearchDropdown(container, 'task-customer');
    await settleCustomerSearch();
    const titles = customerOptionTitles().join(' ');
    expect(titles).toContain('Canonical Klinik');
    expect(titles).not.toContain('Snapshot Klinik');
    expect(customerOptionTitles().filter((title) => title.includes('Canonical Klinik'))).toHaveLength(1);
    const canonicalSelect = container.querySelector('#task-customer')?.closest('.ant-select');
    expect(canonicalSelect?.querySelector('.ant-select-content')?.textContent ?? '').toContain('Canonical Klinik');
    expect((container.querySelector('#task-title') as HTMLInputElement).value).toBe('Canonical refresh görevi');
    expect(crm.listContacts).toHaveBeenCalledTimes(1);
  });

  it('locks duplicate submit and retains action ID, values, and error focus for retry', async () => {
    const pending = deferred<never>(); jobs.createJobCard.mockReturnValueOnce(pending.promise)
      .mockRejectedValueOnce(Object.assign(new Error('Bağlantı kesildi'), { retryable: true }));
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    change(container.querySelector('#task-title') as HTMLInputElement, 'Değeri koru');
    change(container.querySelector('#task-scheduled-at') as HTMLInputElement, '2026-07-22T13:00');
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => form.requestSubmit());
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-cancel-task]') as HTMLButtonElement).disabled).toBe(true);
    form.requestSubmit(); expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(Object.assign(new Error('Bağlantı kesildi'), { retryable: true })));
    expect((container.querySelector('#task-title') as HTMLInputElement).value).toBe('Değeri koru');
    expect((container.querySelector('#task-scheduled-at') as HTMLInputElement).value).toBe('2026-07-22T13:00');
    expect(document.activeElement).toBe(container.querySelector('.form-error'));
    await act(async () => form.requestSubmit());
    expect(jobs.createJobCard.mock.calls[1]![0].clientActionId).toBe('action-1');
    expect(jobs.createJobCard.mock.calls[1]![0].scheduledAt).toBe(localDateTimeToIso('2026-07-22T13:00'));
  });

  it('freezes the ambiguous request, retries its original body, then starts a fresh edited intent', async () => {
    const first = deferred<never>();
    jobs.createJobCard.mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ id: 'job-1', version: 1 })
      .mockResolvedValueOnce({ id: 'job-2', version: 1 });
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    change(container.querySelector('#task-title')!, 'Özgün görev');
    change(container.querySelector('#task-scheduled-at')!, '2026-07-22T13:00');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => first.reject(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi', true)));
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();
    expect(container.querySelector('[data-cancel-task]')).toHaveProperty('disabled', true);
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(jobs.createJobCard.mock.calls[1]![0]).toMatchObject({
      clientActionId: jobs.createJobCard.mock.calls[0]![0].clientActionId,
      title: 'Özgün görev', scheduledAt: localDateTimeToIso('2026-07-22T13:00'),
    });
    await settle();
    change(container.querySelector('#task-title')!, 'Yeni görev');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard.mock.calls[2]![0].clientActionId).not.toBe(jobs.createJobCard.mock.calls[0]![0].clientActionId);
    expect(jobs.createJobCard.mock.calls[2]![0].title).toBe('Yeni görev');
  });

  it('uses the shared page-header and form-actions contract (T4A)', async () => {
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={() => {}} /></MemoryRouter>));
    await settle();
    expect(container.querySelector('.page-header')).toBeTruthy();
    expect(container.querySelector('.delivery-heading')).toBeNull();
    const actions = container.querySelector('.form-actions');
    expect(actions).toBeTruthy();
    // Heading must not contain the cancel button.
    expect(container.querySelector('.page-header [data-cancel-task]')).toBeNull();
    // Action footer contains both buttons with expected hooks.
    expect(actions!.querySelectorAll('.secondary-button').length).toBe(1);
    expect(actions!.querySelectorAll('.primary-button').length).toBe(1);
    expect(actions!.querySelector('[data-cancel-task]')).toBeTruthy();
    expect(actions!.querySelector('[type="submit"]')).toBeTruthy();
    // DOM order: secondary cancel first, primary submit second.
    const buttons = actions!.querySelectorAll('button');
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[0]?.textContent).toBe('Vazgeç');
    expect(buttons[1]?.classList.contains('primary-button')).toBe(true);
  });


  it('freezes the attempt when a committed success response cannot be parsed, then exact-retries', async () => {
    // Committed server-side + malformed successful body: the parser raises
    // ApiError(0, INVALID_RESPONSE, retryable=false) — the attempt MUST stay.
    let keySeq = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true, value: vi.fn(() => `action-${++keySeq}`),
    });
    const first = deferred<never>();
    jobs.createJobCard.mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({ id: 'job-1', version: 1 })
      .mockResolvedValueOnce({ id: 'job-2', version: 1 });
    await act(async () => root.render(<MemoryRouter><GeneralTaskCreateScreen user={staff} onCancel={() => {}} onCreated={onCreated} /></MemoryRouter>));
    change(container.querySelector('#task-title')!, 'Özgün görev');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => first.reject(new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz yanıt alındı.', false)));
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();
    expect((container.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-cancel-task]') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(jobs.createJobCard.mock.calls[1]![0]).toMatchObject({
      clientActionId: jobs.createJobCard.mock.calls[0]![0].clientActionId,
      title: 'Özgün görev',
    });
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeNull();

    change(container.querySelector('#task-title')!, 'Yeni görev');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard.mock.calls[2]![0].clientActionId)
      .not.toBe(jobs.createJobCard.mock.calls[0]![0].clientActionId);
  });
});
