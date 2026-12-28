/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { guardDialog, renderInGuardedRouter } from './unsaved-guard-router';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SalesMeetingCreateScreen } from '../src/SalesMeetingCreate';
import { ApiError, type CurrentUser } from '../src/services/api';
import { stubMatchMedia } from './helpers/match-media';
import { setCustomerPhone } from './helpers/customer-phone';
import {
  customerOptionTitles,
  openCustomerSearchDropdown,
  pickCustomerByName,
  searchCustomer,
  settleCustomerSearch,
  stubMissingFollowUpReader,
} from './customer-search-select-harness';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const jobs = vi.hoisted(() => ({ createJobCard: vi.fn(), findAvailableSlots: vi.fn() }));
const crm = vi.hoisted(() => ({ listCustomers: vi.fn(), getCustomer: vi.fn(), createCustomer: vi.fn(), createContact: vi.fn() }));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));
const scheduling = vi.hoisted(() => {
  return {
    defaultScheduledLocalValue: vi.fn(() => '2026-08-01T12:30'),
    isoInstantToLocalDateTime: vi.fn(() => '2026-08-10T09:30'),
    localDateTimeToIso: vi.fn((value: string) => value === '2026-08-01T12:30'
      ? '2026-08-01T09:30:00.000Z' : value === '2026-08-01T13:30'
        ? '2026-08-01T10:30:00.000Z' : value === '2026-08-10T09:30'
        ? '2026-08-10T06:30:00.000Z' : value === '2026-08-10T10:30'
          ? '2026-08-10T07:30:00.000Z' : '2026-08-01T09:30:00.000Z'),
  };
});
const preview = vi.hoisted(() => ({ useCustomerSchedulePreview: vi.fn() }));

vi.mock('../src/jobs/jobs-api', async (original) => ({
  ...await original<typeof import('../src/jobs/jobs-api')>(), ...jobs,
}));
vi.mock('../src/services/crm-api', async (original) => ({
  ...await original<typeof import('../src/services/crm-api')>(), ...crm,
}));
vi.mock('../src/services/people-api', async (original) => ({
  ...await original<typeof import('../src/services/people-api')>(), ...people,
}));
vi.mock('../src/jobs/scheduling', async (original) => ({
  ...await original<typeof import('../src/jobs/scheduling')>(), ...scheduling,
}));
vi.mock('../src/jobs/useCustomerSchedulePreview', () => preview);

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Murat Yönetici', email: 'm@test.local',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: true },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};
const staffUser: CurrentUser = { ...manager, id: 'staff-1', role: 'STAFF' };
const customer = {
  id: 'customer-1', organizationId: 'org-1', name: 'ABC Klinik', customerType: 'clinic',
  taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
  assignedStaffUserId: null, status: 'active', version: 1,
  assignedStaffName: null, primaryContact: null,
};
const profile = {
  id: 'profile-2', user: { id: 'staff-2', organizationId: 'org-1', name: 'Bora Personel',
    email: 'b@test.local', role: 'STAFF', mustChangePassword: false, isActive: true,
    version: 1, lastLoginAt: null, createdAt: '', updatedAt: '' },
  title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
};

function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement
    ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function flush() {
  await act(async () => { await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function resizeTo(width: number) {
  stubMatchMedia({ narrow: width < 1024 });
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
}

describe('Sales Meeting create page (AAP create-time parity)', () => {
  let root: Root;
  let host: HTMLDivElement;
  let onCreated: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    stubMissingFollowUpReader();
    vi.clearAllMocks();
    resizeTo(1024);
    scheduling.isoInstantToLocalDateTime.mockImplementation(() => '2026-08-10T09:30');
    let action = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true, value: vi.fn(() => `action-${++action}`),
    });
    jobs.createJobCard.mockResolvedValue({ id: 'job-1', version: 1 });
    jobs.findAvailableSlots.mockResolvedValue({ slots: [] });
    crm.listCustomers.mockResolvedValue({ items: [customer], total: 1, limit: 20, offset: 0 });
    crm.getCustomer.mockRejectedValue(new Error('bulunamadı'));
    crm.createCustomer.mockResolvedValue({
      id: 'customer-created', organizationId: 'org-1', name: 'Yeni Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, status: 'prospect', version: 1,
    });
    crm.createContact.mockResolvedValue({});
    people.listStaff.mockResolvedValue([profile]);
    preview.useCustomerSchedulePreview.mockReturnValue({ evaluation: null, previewing: false });
    onCreated = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    document.querySelectorAll('.ant-select-dropdown').forEach((node) => node.remove());
    vi.unstubAllGlobals();
  });

  async function render(user = manager) {
    await act(async () => root.render(<MemoryRouter>
      <SalesMeetingCreateScreen user={user} onCancel={() => {}} onCreated={onCreated} />
    </MemoryRouter>));
    await flush();
  }

  it('renders and commits the compact wheel trigger without a form name', async () => {
    resizeTo(390);
    await render(staffUser);
    const trigger = host.querySelector<HTMLButtonElement>('#meeting-scheduled-at')!;
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.hasAttribute('name')).toBe(false);
    const before = trigger.textContent;
    await act(async () => trigger.click());
    const hour = document.querySelector<HTMLElement>('[role="spinbutton"][aria-label="Saat"]')!;
    await act(async () => {
      hour.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    const ok = [...document.querySelectorAll<HTMLButtonElement>('.wheel-sheet-actions button')]
      .find((button) => button.textContent === 'Tamam')!;
    await act(async () => ok.click());
    expect(trigger.textContent).not.toBe(before);
    expect(document.body.style.overflow).toBe('');
  });

  function selectedCustomerLabel() {
    const select = host.querySelector('#meeting-customer')?.closest('.ant-select');
    return select?.querySelector('.ant-select-content')?.textContent ?? '';
  }

  async function fillAndSubmit() {
    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Kontrol görüşmesi');
    change(host.querySelector('#meeting-engagement-kind') as HTMLSelectElement, 'SALES_MEETING');
    await pickCustomerByName(host, 'meeting-customer', 'ABC Klinik');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
  }

  it('JOB-010 2b: asks for the past-start acknowledgement on 409 and replays the create with it', async () => {
    jobs.createJobCard
      .mockRejectedValueOnce(new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'))
      .mockResolvedValueOnce({ id: 'job-1', version: 1 });
    const router = await renderInGuardedRouter(root, '/jobs/new-meeting',
      <SalesMeetingCreateScreen user={manager} onCancel={() => {}} onCreated={onCreated} />);
    onCreated.mockImplementation((id: string) => { void router.navigate('/jobs/' + id); });
    await flush();
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    await flush();

    const acknowledgementForm = host.querySelector(
      'form.past-start-acknowledgement-form',
    ) as HTMLFormElement;
    expect(acknowledgementForm).not.toBeNull();
    expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
    // The planned start already passed, so the page confirms the customer
    // situation instead of showing a validation error.
    expect(host.querySelector('.form-error')).toBeNull();

    change(host.querySelector('#past-start-ack-code') as HTMLSelectElement, 'CUSTOMER_WAITING');
    change(host.querySelector('#past-start-ack-text') as HTMLTextAreaElement, '  Müşteri bekliyor.  ');
    await act(async () => acknowledgementForm.requestSubmit());
    await flush();

    expect(jobs.createJobCard).toHaveBeenCalledTimes(2);
    const retried = jobs.createJobCard.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(retried).toMatchObject({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      pastStartAcknowledgement: { code: 'CUSTOMER_WAITING', text: 'Müşteri bekliyor.' },
    });
    expect(retried.clientActionId).toEqual(expect.any(String));
    expect(host.querySelector('form.past-start-acknowledgement-form')).toBeNull();
    expect(guardDialog()).toBeNull();
    expect(router.state.location.pathname).toBe('/jobs/job-1');
    expect(onCreated).toHaveBeenCalledWith('job-1');
  });

  it.each([false, true])('recovers the original manager receipt after a conflicting confirmation (lost %s)', async lost => {
    jobs.createJobCard.mockReset().mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'));
    if (lost) jobs.createJobCard.mockRejectedValueOnce(new Error('offline'));
    jobs.createJobCard.mockRejectedValueOnce(new ApiError(409, 'CLIENT_ACTION_REUSED', 'Farklı işlem.'))
      .mockRejectedValueOnce(new ApiError(401, 'UNAUTHENTICATED', 'Oturum doğrulanamadı.'))
      .mockResolvedValueOnce({ id: 'job-1', version: 1 });
    await render(manager);
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-original-retry]')!.click());
    const form = host.querySelector<HTMLFormElement>('.past-start-acknowledgement-form')!;
    change(form.querySelector('select')!, 'CUSTOMER_WAITING');
    change(form.querySelector('textarea')!, 'Müşteri bekliyor.');
    await act(async () => form.requestSubmit());
    if (lost) await act(async () => form.requestSubmit());
    expect(form.textContent).toContain('İlk işlemi tekrar dene');
    expect(form.querySelector('button[type=button]:enabled,select:enabled,textarea:enabled')).toBeNull();
    await act(async () => form.requestSubmit());
    expect(onCreated).not.toHaveBeenCalled();
    await act(async () => form.requestSubmit());
    expect(jobs.createJobCard.mock.calls.slice(-2)).toEqual(Array(2).fill(jobs.createJobCard.mock.calls[0]));
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it('checks the original without acknowledgement after repeated challenges and access errors', async () => {
    const challenge = new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.');
    jobs.createJobCard.mockReset().mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(challenge).mockRejectedValueOnce(challenge)
      .mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'Erişim yok.'))
      .mockResolvedValueOnce({ id: 'job-1', version: 1 });
    await render(manager);
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-original-retry]')!.click());
    const form = host.querySelector<HTMLFormElement>('.past-start-acknowledgement-form')!;
    for (let i = 0; i < 3; i++) {
      expect(onCreated).not.toHaveBeenCalled();
      const check = form.querySelector<HTMLButtonElement>('button[type=button]:enabled')!;
      expect(check.textContent).toBe('İlk işlemi tekrar dene');
      await act(async () => check.click());
    }
    expect(jobs.createJobCard.mock.calls).toEqual(Array(5).fill(jobs.createJobCard.mock.calls[0]));
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it('keeps the same request when a lost ordinary attempt later requires acknowledgement', async () => {
    jobs.createJobCard.mockReset().mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'))
      .mockResolvedValueOnce({ id: 'job-1', version: 1 });
    await render(staffUser);
    await fillAndSubmit();
    await flush();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-original-retry]')!.click());
    const form = host.querySelector<HTMLFormElement>('.past-start-acknowledgement-form')!;
    expect(form.querySelector('button[type=button]:enabled')?.textContent).toBe('İlk işlemi tekrar dene');
    expect(jobs.createJobCard.mock.calls[1]).toEqual(jobs.createJobCard.mock.calls[0]);
    change(form.querySelector('select')!, 'CUSTOMER_WAITING');
    change(form.querySelector('textarea')!, 'Müşteri bekliyor.');
    await act(async () => form.requestSubmit());
    await flush();
    const { pastStartAcknowledgement, ...original } = jobs.createJobCard.mock.calls[2][0];
    expect(original).toEqual(jobs.createJobCard.mock.calls[0][0]);
    expect(pastStartAcknowledgement.text).toBe('Müşteri bekliyor.');
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it.each([400, 401])('keeps an ordinary lost request frozen after a later %i', async status => {
    jobs.createJobCard.mockReset().mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new ApiError(status, 'REQUEST_REJECTED', 'İstek reddedildi.'))
      .mockResolvedValueOnce({ id: 'job-1', version: 1 });
    await render(staffUser);
    await fillAndSubmit();
    await flush();
    const retry = () => host.querySelector<HTMLButtonElement>('[data-original-retry]');
    await act(async () => retry()!.click());
    expect(retry()).not.toBeNull();
    expect(onCreated).not.toHaveBeenCalled();
    await act(async () => retry()!.click());
    expect(jobs.createJobCard.mock.calls[2]).toEqual(jobs.createJobCard.mock.calls[0]);
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it.each(['lost', 'invalid', 'definitive', 'lost-then-401', 'lost-then-400'])('protects the exact past-start acknowledgement after %s', async result => {
    const error = result.startsWith('lost') ? new Error('offline') : result === 'invalid'
      ? new ApiError(0, 'INVALID_RESPONSE', 'Yanıt alınamadı.', false)
      : new ApiError(400, 'VALIDATION_ERROR', 'Açıklamayı kontrol edin.');
    jobs.createJobCard.mockReset()
      .mockRejectedValueOnce(new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'))
      .mockRejectedValueOnce(error);
    const blocked = result.startsWith('lost-then-');
    if (blocked) jobs.createJobCard.mockRejectedValueOnce(new ApiError(
      result.endsWith('401') ? 401 : 400, 'REQUEST_REJECTED', 'İstek reddedildi.'));
    jobs.createJobCard.mockResolvedValueOnce({ id: 'job-1', version: 1 });
    await render(manager);
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    await flush();
    const form = host.querySelector<HTMLFormElement>('.past-start-acknowledgement-form')!;
    const code = form.querySelector('select')!;
    const note = form.querySelector('textarea')!;
    change(code, 'CUSTOMER_WAITING');
    change(note, '  Müşteri bekliyor.  ');
    await act(async () => form.requestSubmit());
    await flush();
    const { pastStartAcknowledgement, ...initial } = jobs.createJobCard.mock.calls[1][0];
    expect(initial).toEqual(jobs.createJobCard.mock.calls[0][0]);
    expect(pastStartAcknowledgement.text).toBe('Müşteri bekliyor.');
    const locked = result !== 'definitive';
    expect(code.disabled).toBe(locked);
    expect(note.disabled).toBe(locked);
    expect([...form.querySelectorAll<HTMLButtonElement>('button[type=button]')].every(b => b.disabled === locked)).toBe(true);
    if (locked) {
      expect(form.textContent).toContain('Aynı işlemi tekrar dene');
      await act(async () => host.querySelector('form')!.requestSubmit());
      expect(jobs.createJobCard).toHaveBeenCalledTimes(2);
    } else change(note, 'Müşteri beklediğini bildirdi.');
    await act(async () => form.requestSubmit());
    await flush();
    expect(jobs.createJobCard).toHaveBeenCalledTimes(3);
    if (blocked) {
      expect(note.disabled).toBe(true);
      expect(code.disabled).toBe(true);
      expect(onCreated).not.toHaveBeenCalled();
      await act(async () => form.requestSubmit());
      await flush();
      expect(jobs.createJobCard.mock.calls[3]).toEqual(jobs.createJobCard.mock.calls[1]);
    }
    if (locked) expect(jobs.createJobCard.mock.calls[2]).toEqual(jobs.createJobCard.mock.calls[1]);
    else expect(jobs.createJobCard.mock.calls[2][0].pastStartAcknowledgement.text).toBe('Müşteri beklediğini bildirdi.');
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it('AAP-19: submits only the chosen start and leaves canonical duration to the server', async () => {
    await render(staffUser);
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    expect(host.querySelector('#meeting-scheduled-ends-at')).toBeNull();
    await fillAndSubmit();
    expect(jobs.createJobCard).toHaveBeenCalledTimes(1);
    expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({
      clientActionId: 'action-1', type: 'SALES_MEETING', engagementKind: 'SALES_MEETING',
      title: 'Kontrol görüşmesi', customerId: 'customer-1', assignedTo: 'staff-1',
      scheduledAt: '2026-08-01T09:30:00.000Z',
    }));
    expect(onCreated).toHaveBeenCalledWith('job-1');
  });

  it('offers a joint slot and moves only the start when selected', async () => {
    jobs.findAvailableSlots.mockResolvedValue({ slots: [{
      startsAt: '2026-08-10T06:30:00.000Z',
      endsAt: '2026-08-10T07:30:00.000Z',
    }] });
    scheduling.isoInstantToLocalDateTime.mockImplementation((value: string) => (
      value.endsWith('06:30:00.000Z') ? '2026-08-10T09:30' : '2026-08-10T10:30'
    ));
    await render(manager);
    change(host.querySelector('#meeting-engagement-kind') as HTMLSelectElement, 'SALES_MEETING');
    await pickCustomerByName(host, 'meeting-customer', 'ABC Klinik');
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await flush();

    const slotButton = host.querySelector('button[data-available-slot]') as HTMLButtonElement;
    expect(slotButton).toBeTruthy();
    await act(async () => slotButton.click());
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T09:30');
    expect(host.querySelector('#meeting-scheduled-ends-at')).toBeNull();
  });

  it('offers a joint slot when the Calendar module is off', async () => {
    jobs.findAvailableSlots.mockResolvedValue({ slots: [{
      startsAt: '2026-08-10T06:30:00.000Z',
      endsAt: '2026-08-10T07:30:00.000Z',
    }] });
    scheduling.isoInstantToLocalDateTime.mockImplementation((value: string) => (
      value.endsWith('06:30:00.000Z') ? '2026-08-10T09:30' : '2026-08-10T10:30'
    ));
    await render({
      ...manager,
      capabilities: { overviewDashboard: true, calendar: false, messaging: true },
    });
    change(host.querySelector('#meeting-engagement-kind') as HTMLSelectElement, 'SALES_MEETING');
    await pickCustomerByName(host, 'meeting-customer', 'ABC Klinik');
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await flush();

    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SALES_MEETING', customerId: 'customer-1', assignedTo: 'staff-2',
    }));
    const slotButton = host.querySelector('button[data-available-slot]') as HTMLButtonElement;
    expect(slotButton).toBeTruthy();
    await act(async () => slotButton.click());
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T09:30');
  });

  it('AAP-22: STAFF sees only the generic conflict message, never conflict details', async () => {
    jobs.createJobCard.mockRejectedValue(new ApiError(
      409, 'CALENDAR_CONFLICT', 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.',
      false, {
        conflicts: [{
          source: 'JOB', id: 'job-x', title: 'Gizli plan', startsAt: '2026-08-01T09:00:00.000Z',
          endsAt: '2026-08-01T10:00:00.000Z',
          assignedUser: { id: 'staff-1', name: 'Ayşe' }, relatedJobPath: '/jobs/job-x',
        }],
      },
    ));
    await render(staffUser);
    await fillAndSubmit();
    expect(host.textContent).toContain('Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.');
    expect(host.textContent).not.toContain('Gizli plan');
    expect(host.textContent).not.toContain('/jobs/job-x');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('AAP-23: MANAGER sees the canonical message plus rich same-org conflict details', async () => {
    jobs.createJobCard.mockRejectedValue(new ApiError(
      409, 'CALENDAR_CONFLICT', 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.',
      false, {
        conflicts: [{
          source: 'JOB', id: 'job-x', title: 'Klinik teslimi', startsAt: '2026-08-01T09:00:00.000Z',
          endsAt: '2026-08-01T10:00:00.000Z',
          assignedUser: { id: 'staff-2', name: 'Bora' }, relatedJobPath: '/jobs/job-x',
        }],
      },
    ));
    await render(manager);
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    expect(host.textContent).toContain('Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.');
    expect(host.textContent).toContain('Klinik teslimi');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('AAP-24: same-day advisory never blocks the Staff submit', async () => {
    // Same Customer + same day is advisory only: no blocking notice appears
    // for Staff and the submit reaches the server unchanged.
    preview.useCustomerSchedulePreview.mockReturnValue({
      evaluation: {
        level: 'WARNING',
        safeMessage: 'Bu plan dahil, müşteriyle 14 günlük yakın dönem içinde 4 saha teması planlandı veya gerçekleştirildi.',
        conflicts: [], recentVisit: null,
        suggestedAlternativeAt: null,
      },
      previewing: false,
    });
    await render(staffUser);
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    expect(host.querySelector('.customer-schedule-notice')).toBeNull();
    expect(host.querySelector('button.compact-button')).toBeNull();
    await fillAndSubmit();
    expect(jobs.createJobCard).toHaveBeenCalledWith(expect.objectContaining({
      scheduledAt: '2026-08-01T09:30:00.000Z',
    }));
  });

  it('AAP-25: authoritative duplicate retains the draft and permits a corrected retry', async () => {
    jobs.createJobCard.mockRejectedValue(new ApiError(
      409, 'CUSTOMER_VISIT_DUPLICATE', 'Aynı müşteri için aynı saatte benzer bir ziyaret zaten planlanmış.',
      false, { conflicts: [], suggestedAlternativeAt: '2026-08-10T09:30:00.000Z' },
    ));
    await render(staffUser);
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    await fillAndSubmit();
    expect(host.textContent).toContain('Aynı müşteri için aynı saatte benzer bir ziyaret zaten planlanmış.');
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-10T09:30');
    expect(host.querySelector('#meeting-scheduled-ends-at')).toBeNull();
    jobs.createJobCard.mockResolvedValue({ id: 'job-2', version: 1 });
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createJobCard).toHaveBeenLastCalledWith(expect.objectContaining({
      scheduledAt: '2026-08-10T06:30:00.000Z',
    }));
    expect(onCreated).toHaveBeenCalledWith('job-2');
  });

  it('keeps the meeting draft mounted while the embedded customer flow is open', async () => {
    await render(manager);
    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Taslak görüşme');
    change(host.querySelector('#meeting-engagement-kind') as HTMLSelectElement, 'SALES_MEETING');
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');

    const addCustomer = Array.from(host.querySelectorAll('button'))
      .find((button) => button.textContent === 'Yeni müşteri ekle');
    expect(addCustomer).toBeInstanceOf(HTMLButtonElement);
    await act(async () => { (addCustomer as HTMLButtonElement).click(); });

    expect(host.querySelector('[data-servora-form-drawer="true"]')).not.toBeNull();
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('Taslak görüşme');
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
  });

  it('creates and selects a customer without resetting the meeting draft or creating a JobCard', async () => {
    await render(manager);
    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Taslak görüşme');
    change(host.querySelector('#meeting-engagement-kind') as HTMLSelectElement, 'SALES_MEETING');
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    change(host.querySelector('#meeting-description') as HTMLTextAreaElement, 'Klinik ihtiyaçlarını görüş');
    change(host.querySelector('#meeting-priority') as HTMLSelectElement, 'high');

    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(host.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(host, '05321234567');
    await act(async () => (host.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('Taslak görüşme');
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
    expect((host.querySelector('#meeting-description') as HTMLTextAreaElement).value).toBe('Klinik ihtiyaçlarını görüş');
    expect((host.querySelector('#meeting-priority') as HTMLSelectElement).value).toBe('high');
    expect(jobs.createJobCard).not.toHaveBeenCalled();
  });

  it('cancels the customer side flow without resetting the meeting draft', async () => {
    await render(manager);
    change(host.querySelector('#meeting-title') as HTMLInputElement, 'İptal edilecek görüşme');
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    await act(async () => {
      (host.querySelector('[data-servora-form-drawer="true"] .customer-form button[type="button"]') as HTMLButtonElement).click();
    });

    expect(host.querySelector('[data-servora-form-drawer="true"]')).toBeNull();
    expect(crm.createCustomer).not.toHaveBeenCalled();
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('İptal edilecek görüşme');
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
  });

  it('keeps the meeting draft mounted when customer creation returns an API error', async () => {
    crm.createCustomer.mockRejectedValueOnce(new Error('Müşteri servisi 503'));
    await render(manager);
    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Hata sonrası görüşme');
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-08-01T12:30');
    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(host.querySelector('#customer-name') as HTMLInputElement, 'Hatalı Klinik');
    await setCustomerPhone(host, '05321234567');
    await act(async () => (host.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(host.querySelector('[data-servora-form-drawer="true"]')).not.toBeNull();
    expect(host.querySelector('[data-servora-form-drawer="true"] [role="alert"]')?.textContent).toContain('Müşteri servisi 503');
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('Hata sonrası görüşme');
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T12:30');
    expect(jobs.createJobCard).not.toHaveBeenCalled();
  });

  it('keeps a newly-created customer selected without any catalog fetch', async () => {
    crm.listCustomers.mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 });
    await render(staffUser);

    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Taslak görüşme');
    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(host.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(host, '05321234567');
    await act(async () => (host.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    expect(crm.listCustomers.mock.calls.every(
      (call) => ((call[0] as { limit: number }).limit ?? 0) <= 20,
    )).toBe(true);
    await openCustomerSearchDropdown(host, 'meeting-customer');
    await settleCustomerSearch();
    expect(customerOptionTitles().join(' ')).toContain('Yeni Klinik');
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('Taslak görüşme');
    expect(crm.createCustomer).toHaveBeenCalledTimes(1);
  });

  it('keeps the meeting draft submittable when the initial page fails but a customer is created', async () => {
    crm.listCustomers.mockRejectedValue(new Error('İlk müşteri sayfası başarısız'));
    await render(staffUser);
    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(host.querySelector('#customer-name') as HTMLInputElement, 'Yeni Klinik');
    await setCustomerPhone(host, '05321234567');
    await act(async () => (host.querySelector('.customer-form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(selectedCustomerLabel()).toContain('Yeni Klinik');
    // The failed list keeps its retry path, but the created selection makes
    // the draft submittable.
    expect(host.textContent ?? '').toContain('Tekrar dene');
    const submit = host.querySelector('form .primary-button') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });

  it('shows the server projection for a created id without duplicating rows', async () => {
    const create = deferred<Awaited<ReturnType<typeof crm.createCustomer>>>();
    const canonical = {
      ...customer,
      id: 'customer-created',
      name: 'Canonical Klinik',
      assignedStaffName: 'Canonical Sorumlu',
      primaryContact: { id: 'contact-canonical', name: 'Dr. Canonical', title: 'Doktor' },
      version: 2,
    };
    crm.createCustomer.mockReturnValueOnce(create.promise);
    await render(staffUser);

    change(host.querySelector('#meeting-title') as HTMLInputElement, 'Canonical refresh taslağı');
    await act(async () => {
      (Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Yeni müşteri ekle') as HTMLButtonElement).click();
    });
    change(host.querySelector('#customer-name') as HTMLInputElement, 'Snapshot Klinik');
    await setCustomerPhone(host, '05321234567');
    await act(async () => (host.querySelector('.customer-form') as HTMLFormElement).requestSubmit());

    await act(async () => {
      create.resolve({
        id: 'customer-created', organizationId: 'org-1', name: 'Snapshot Klinik', customerType: 'clinic',
        taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
        assignedStaffUserId: null, status: 'prospect', version: 1,
      });
    });
    await flush();

    crm.listCustomers.mockResolvedValue({ items: [canonical], total: 1, limit: 20, offset: 0 });
    await openCustomerSearchDropdown(host, 'meeting-customer');
    await searchCustomer(host, 'canonical');
    const titles = customerOptionTitles().join(' ');
    expect(titles).toContain('Canonical Klinik');
    expect(titles).not.toContain('Snapshot Klinik');
    expect(customerOptionTitles().filter((title) => title.includes('Canonical Klinik'))).toHaveLength(1);
    expect((host.querySelector('#meeting-title') as HTMLInputElement).value).toBe('Canonical refresh taslağı');
  });

  it('triggers available-slot search before engagementKind is chosen and gates customer preview for STAFF', async () => {
    await render(staffUser);
    await pickCustomerByName(host, 'meeting-customer', 'ABC Klinik');
    expect(preview.useCustomerSchedulePreview).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    await flush();
    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SALES_MEETING', customerId: 'customer-1', assignedTo: 'staff-1',
    }));
  });

  it('auto-fills active responsible staff on customer pick without overwriting manual selection or wiping on null', async () => {
    const profile1 = {
      ...profile,
      id: 'profile-1',
      user: { ...profile.user, id: 'staff-1', name: 'Ayşe Personel' },
    };
    const staffPromise = deferred<typeof profile[]>();
    people.listStaff.mockReturnValueOnce(staffPromise.promise);
    const assignedCustomer = {
      ...customer,
      id: 'customer-assigned',
      name: 'Atamalı Klinik',
      assignedStaffUserId: 'staff-1',
      assignedStaffName: 'Ayşe Personel',
    };
    crm.listCustomers.mockResolvedValue({
      items: [assignedCustomer, customer], total: 2, limit: 20, offset: 0,
    });

    await render(manager);
    // Customer picked before active staff resolves: resolves async once staff arrives
    await pickCustomerByName(host, 'meeting-customer', 'Atamalı Klinik');
    expect((host.querySelector('#meeting-assignee') as HTMLSelectElement).value).toBe('');
    await act(async () => staffPromise.resolve([profile1, profile]));
    await flush();
    expect((host.querySelector('#meeting-assignee') as HTMLSelectElement).value).toBe('staff-1');

    // Switching to a customer with assignedStaffUserId === null does not wipe existing assignee
    await pickCustomerByName(host, 'meeting-customer', 'ABC Klinik');
    expect((host.querySelector('#meeting-assignee') as HTMLSelectElement).value).toBe('staff-1');

    // Manual selection is never overwritten by a later customer pick
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await pickCustomerByName(host, 'meeting-customer', 'Atamalı Klinik');
    expect((host.querySelector('#meeting-assignee') as HTMLSelectElement).value).toBe('staff-2');
  });

  it('renders quick schedule controls (60 dk preview, advisory hints) and shifts past start to future from acknowledgement drawer', async () => {
    jobs.createJobCard.mockRejectedValueOnce(
      new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'),
    );
    await render(manager);
    expect(host.querySelector('.schedule-duration-preview')?.textContent).toContain('(60 dk)');
    const quickChip = host.querySelector('.schedule-quick-chip') as HTMLButtonElement;
    expect(quickChip).not.toBeNull();
    await act(async () => quickChip.click());
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).not.toBe('');

    // Non-blocking Sunday advisory hint
    change(host.querySelector('#meeting-scheduled-at') as HTMLInputElement, '2026-07-19T10:00');
    const hints = Array.from(host.querySelectorAll('.schedule-advisory-hint[role="status"]'))
      .map((el) => el.textContent);
    expect(hints.some((t) => t?.includes('Pazar günü çalışma günü dışıdır'))).toBe(true);

    // 409 opens drawer with shift-to-future shortcut
    change(host.querySelector('#meeting-assignee') as HTMLSelectElement, 'staff-2');
    await fillAndSubmit();
    await flush();
    expect(host.querySelector('form.past-start-acknowledgement-form')).not.toBeNull();

    scheduling.defaultScheduledLocalValue.mockReturnValueOnce('2026-08-15T11:00');
    const shiftBtn = Array.from(host.querySelectorAll('form.past-start-acknowledgement-form button'))
      .find((b) => b.textContent === 'Saati şimdiye / geleceğe al') as HTMLButtonElement;
    expect(shiftBtn).toBeTruthy();
    await act(async () => shiftBtn.click());
    expect(host.querySelector('form.past-start-acknowledgement-form')).toBeNull();
    expect((host.querySelector('#meeting-scheduled-at') as HTMLInputElement).value).toBe('2026-08-15T11:00');
  });
});
