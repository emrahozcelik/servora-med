/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FollowUpCreatePage } from '../src/jobs/FollowUpCreatePage';
import { stubMatchMedia } from './helpers/match-media';
import { CUSTOMERLESS_FOLLOW_UP_EXPLANATION } from '../src/jobs/follow-up-presentation';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { JobCard } from '../src/jobs/jobs-api';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const jobs = vi.hoisted(() => ({
  getJobCard: vi.fn(), getMeetingDetails: vi.fn(), getFollowUpSuggestion: vi.fn(),
  createFollowUp: vi.fn(), findAvailableSlots: vi.fn(),
}));
const people = vi.hoisted(() => ({ listStaff: vi.fn() }));
const crm = vi.hoisted(() => ({ listContacts: vi.fn() }));
const products = vi.hoisted(() => ({ listProducts: vi.fn() }));
const scheduling = vi.hoisted(() => ({
  defaultScheduledLocalValue: vi.fn(() => '2026-08-01T12:30'),
  isoInstantToLocalDateTime: vi.fn((value: string) => value === '2026-08-17T10:00:00.000Z'
    ? '2026-08-17T13:00'
    : value === '2026-08-08T10:00:00.000Z' ? '2026-08-08T13:00' : '2026-08-10T09:30'),
  localDateTimeToIso: vi.fn((value: string) => value === '2026-08-10T09:30'
    ? '2026-08-10T06:30:00.000Z'
    : value === '2026-08-08T13:00' ? '2026-08-08T10:00:00.000Z'
      : value === '2026-08-01T13:16' ? '2026-08-01T10:16:00.000Z'
        : '2026-08-01T09:30:00.000Z'),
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
vi.mock('../src/services/products-api', async (original) => ({
  ...await original<typeof import('../src/services/products-api')>(), ...products,
}));
vi.mock('../src/jobs/scheduling', async (original) => ({
  ...await original<typeof import('../src/jobs/scheduling')>(), ...scheduling,
}));

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Murat Yönetici', email: 'm@test.local',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: true },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};
const staffUser: CurrentUser = { ...manager, id: 'staff-1', role: 'STAFF' };
const source: JobCard = {
  id: '11111111-1111-4111-8111-111111111111', organizationId: 'org-1',
  type: 'SALES_MEETING', status: 'COMPLETED', version: 7,
  title: 'Kaynak görüşme', description: 'SOURCE_OPERATIONAL_NOTE_MARKER',
  customerId: 'customer-1', contactId: 'contact-1', assignedTo: 'staff-1', createdBy: 'manager-1',
  priority: 'normal', dueDate: null, scheduledAt: '2026-08-01T09:00:00.000Z',
  engagementKind: 'CUSTOMER_VISIT', assignee: { id: 'staff-1', name: 'Source Staff Marker' },
  customer: { id: 'customer-1', name: 'Çok Uzun İsimli Klinik' },
  contact: { id: 'contact-1', name: 'Dr. Deniz' },
  workflowContext: {
    ...workflowContext,
    allowedCommands: [],
    lifecycle: { ...workflowContext.lifecycle, approvedAt: '2026-08-01T10:00:00.000Z' },
  },
  followUpContext: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
};
const profile = {
  id: 'profile-2', user: { id: 'staff-2', organizationId: 'org-1', name: 'Bora Personel',
    email: 'b@test.local', role: 'STAFF', mustChangePassword: false, isActive: true,
    version: 1, lastLoginAt: null, createdAt: '', updatedAt: '' },
  title: null, phone: null, region: null, managerUserId: null, managerName: null, version: 1,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
};
const sourceProfile = {
  ...profile,
  id: 'profile-1',
  user: { ...profile.user, id: 'staff-1', name: 'Aylin Personel', email: 'a@test.local' },
};
const nextSourceProfile = {
  ...profile,
  id: 'profile-3',
  user: { ...profile.user, id: 'staff-3', name: 'Cem Personel', email: 'c@test.local' },
};
const contact = {
  id: 'contact-1', organizationId: 'org-1', customerId: 'customer-1', name: 'Dr. Deniz',
  title: null, phone: null, email: null, isPrimary: true, isActive: true, version: 1,
};
const product = {
  id: 'product-1', organizationId: 'org-1', name: 'Greft Seti', sku: 'GRF-1',
  brand: 'Dünya Dental', category: null, model: 'M1', unit: 'adet', referencePrice: null,
  isActive: true, version: 1, createdAt: '2026-07-13T08:00:00.000Z',
  updatedAt: '2026-07-13T08:00:00.000Z',
};

function productSearchButton(container: HTMLElement) {
  return Array.from(container.querySelectorAll('button'))
    .find((button) => button.textContent === 'Ürün ara') as HTMLButtonElement;
}

async function addSelectedProduct(container: HTMLElement) {
  const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
  await act(async () => change(field, 'greft'));
  await act(async () => productSearchButton(container).click());
  await flush();
  await act(async () => (container.querySelector('[data-product-id="product-1"]') as HTMLButtonElement).click());
}

async function addProductById(container: HTMLElement, productId: string) {
  const field = container.querySelector('.product-select input[type="search"]') as HTMLInputElement;
  await act(async () => change(field, productId));
  await act(async () => productSearchButton(container).click());
  await flush();
  await act(async () => (container.querySelector(`[data-product-id="${productId}"]`) as HTMLButtonElement).click());
}

function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement
    ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

async function flush() {
  await act(async () => { await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}

function resizeTo(width: number) {
  stubMatchMedia({ narrow: width < 1024 });
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
}

async function waitForAvailableSlotSearch() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); await Promise.resolve(); });
}

describe('Follow-up create page', () => {
  let root: Root;
  let host: HTMLDivElement;
  let onCreated: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    resizeTo(1024);
    let action = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true, value: vi.fn(() => `action-${++action}`),
    });
    jobs.getJobCard.mockResolvedValue(source);
    jobs.getMeetingDetails.mockResolvedValue({
      jobCardId: source.id, meetingAt: '2026-08-01T09:15:00.000Z',
      outcome: 'FOLLOW_UP_REQUIRED', meetingSummary: 'MEETING_SUMMARY_MARKER',
      nextFollowUpAt: '2026-08-10T06:30:00.000Z', jobCardVersion: 7,
    });
    jobs.getFollowUpSuggestion.mockResolvedValue({
      scheduledAt: '2026-08-08T10:00:00.000Z', type: 'SALES_MEETING', assignedTo: 'staff-1',
      followUpInstructions: 'Takip: Kaynak görüşme',
      evaluation: {
        level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
        suggestedAlternativeAt: null,
      },
    });
    jobs.createFollowUp.mockResolvedValue({ ...source, id: 'created-1', followUpContext: {
      sourceJobCardId: source.id, followUpInstructions: 'Yeni talimat', sourceAccess: 'FULL',
      sourceJobPath: `/jobs/${source.id}`, sourceSummary: {
        sourceType: source.type, sourcePlannedAt: source.scheduledAt,
        sourceOccurredAt: '2026-08-01T09:15:00.000Z',
        sourceCompletedAt: '2026-08-01T10:00:00.000Z', customer: source.customer,
        contact: source.contact, outcome: 'FOLLOW_UP_REQUIRED',
      },
    } });
    jobs.findAvailableSlots.mockResolvedValue({
      slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
    });
    people.listStaff.mockResolvedValue([profile]);
    crm.listContacts.mockResolvedValue({ items: [contact], total: 1, limit: 200, offset: 0 });
    products.listProducts.mockResolvedValue({ items: [product], total: 1, limit: 8, offset: 0 });
    onCreated = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });

  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  async function render(user = manager, card = source) {
    jobs.getJobCard.mockResolvedValue(card);
    await act(async () => root.render(<FollowUpCreatePage sourceId={card.id} user={user}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
  }

  it('renders and commits the compact wheel trigger for the planned follow-up time', async () => {
    resizeTo(390);
    await render();
    const trigger = host.querySelector<HTMLButtonElement>('#follow-up-scheduled-at')!;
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

  it('does not load or expose an operational form to Staff', async () => {
    await render(staffUser);
    expect(host.textContent).toContain('Takip işlerini yalnız yöneticiler oluşturabilir');
    expect(host.querySelector('form')).toBeNull();
    expect(jobs.getJobCard).not.toHaveBeenCalled();
  });

  it('does not offer a generic follow-up form for a completed Sale deep link', async () => {
    await render(manager, { ...source, type: 'SALE', engagementKind: null });
    expect(host.textContent).toContain('Satış kaydı takip işi kaynağı değildir.');
    expect(host.querySelector('form')).toBeNull();
    expect(jobs.createFollowUp).not.toHaveBeenCalled();
  });

  it('rejects a source that is no longer completed', async () => {
    await render(manager, { ...source, status: 'IN_PROGRESS' });
    expect(host.textContent).toContain('Yalnız tamamlanmış bir işten');
    expect(host.querySelector('form')).toBeNull();
  });

  it('shows the canonical unavailable surface when the source cannot be reached', async () => {
    jobs.getJobCard.mockRejectedValue(new ApiError(404, 'JOB_CARD_NOT_FOUND', 'not found'));
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    expect(host.textContent).toContain('Kaynak iş bulunamadı');
    expect(host.textContent).not.toContain('SOURCE_OPERATIONAL_NOTE_MARKER');
    expect(host.querySelector('form')).toBeNull();
  });

  it('uses Sales Meeting proposal/engagement defaults without loading Contact or copying free text', async () => {
    await render();
    expect((host.querySelector('#follow-up-type') as HTMLSelectElement).value).toBe('SALES_MEETING');
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value).toBe('2026-08-10T09:30');
    expect(host.querySelector('#follow-up-contact')).toBeNull();
    expect(crm.listContacts).not.toHaveBeenCalled();
    expect((host.querySelector('#follow-up-engagement-kind') as HTMLSelectElement).value).toBe('CUSTOMER_VISIT');
    expect((host.querySelector('#follow-up-instructions') as HTMLTextAreaElement).value).toBe('');
    expect((host.querySelector('#follow-up-title') as HTMLInputElement).value).toBe('Takip: Kaynak görüşme');
    expect(host.textContent).not.toContain('SOURCE_OPERATIONAL_NOTE_MARKER');
    expect(host.textContent).not.toContain('MEETING_SUMMARY_MARKER');
    expect(host.querySelector('form')?.textContent).not.toContain('Source Staff Marker');
    expect(jobs.getFollowUpSuggestion).not.toHaveBeenCalled();
  });

  it('renders the source context immediately visible without a disclosure', async () => {
    await render();
    expect(host.querySelector('details.follow-up-create-source-disclosure')).toBeNull();
    const sourceContext = host.querySelector('.follow-up-create-source-summary');
    expect(sourceContext).not.toBeNull();
    expect(sourceContext?.textContent).toContain('Kaynak iş');
    expect(sourceContext?.textContent).toContain('Kaynak görüşme');
    expect(host.querySelector('form')).not.toBeNull();
  });

  it('shows the source summary content without blocking the create form', async () => {
    await render();
    const sourceContext = host.querySelector('.follow-up-create-source-summary')!;
    expect(sourceContext.textContent).toContain('Çok Uzun İsimli Klinik');
    expect(sourceContext.textContent).toContain('Sorumlu personel');
    expect(sourceContext.textContent).toContain('Source Staff Marker');
    expect(sourceContext.textContent).not.toContain('İlgili kişi');
    expect(host.querySelector('form')).not.toBeNull();
  });

  it('uses a safe fallback when the source assignee is unavailable', async () => {
    await render(manager, { ...source, assignee: null as unknown as JobCard['assignee'] });
    const sourceContext = host.querySelector('.follow-up-create-source-summary')!;
    expect(sourceContext.textContent).toContain('Sorumlu personel');
    expect(sourceContext.textContent).toContain('Belirtilmedi');
  });

  it('renders the source context once without a second source request', async () => {
    await render();
    expect(jobs.getJobCard).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.follow-up-create-source-summary')).not.toBeNull();
  });

  it('defaults the assignee to the active eligible source assignee', async () => {
    people.listStaff.mockResolvedValue([sourceProfile, profile]);

    await render();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-1');
  });

  it('preserves a user-selected replacement when the same source is refetched', async () => {
    people.listStaff.mockResolvedValue([sourceProfile, profile]);
    await render();
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    const admin = { ...manager, role: 'ADMIN' as const };
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={admin}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();

    expect(jobs.getJobCard).toHaveBeenCalledTimes(2);
    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-2');
  });

  it('derives the source default again after a fresh remount', async () => {
    people.listStaff.mockResolvedValue([sourceProfile, profile]);
    await render();
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    await act(async () => root.unmount());
    root = createRoot(host);
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-1');
  });

  it('leaves the assignee blank when the source assignee is inactive or offboarded', async () => {
    people.listStaff.mockResolvedValue([
      { ...sourceProfile, user: { ...sourceProfile.user, isActive: false } },
      profile,
    ]);

    await render();

    const assignee = host.querySelector('#follow-up-assignee') as HTMLSelectElement;
    expect(assignee.value).toBe('');
    expect(Array.from(assignee.options).map((option) => option.value)).not.toContain('staff-1');
  });

  it('reinitializes the assignee from the next source identity', async () => {
    people.listStaff.mockResolvedValue([sourceProfile, profile, nextSourceProfile]);
    await render();
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    const nextSource = {
      ...source,
      id: '22222222-2222-4222-8222-222222222222',
      assignedTo: 'staff-3',
      assignee: { id: 'staff-3', name: 'Cem Personel' },
    };
    jobs.getJobCard.mockResolvedValue(nextSource);
    await act(async () => root.render(<FollowUpCreatePage sourceId={nextSource.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-3');
  });

  it('initializes when eligible Staff resolves before the source', async () => {
    const sourceRequest = deferred<JobCard>();
    const staffRequest = deferred<typeof sourceProfile[]>();
    jobs.getJobCard.mockReturnValue(sourceRequest.promise);
    people.listStaff.mockReturnValue(staffRequest.promise);

    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));

    expect(people.listStaff).toHaveBeenCalledWith('active');
    await act(async () => staffRequest.resolve([sourceProfile]));
    await act(async () => sourceRequest.resolve(source));
    await flush();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-1');
  });

  it('initializes when the source resolves before eligible Staff', async () => {
    const sourceRequest = deferred<JobCard>();
    const staffRequest = deferred<typeof sourceProfile[]>();
    jobs.getJobCard.mockReturnValue(sourceRequest.promise);
    people.listStaff.mockReturnValue(staffRequest.promise);

    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await act(async () => sourceRequest.resolve(source));
    expect(host.querySelector('#follow-up-assignee')).toBeNull();
    await act(async () => staffRequest.resolve([sourceProfile]));
    await flush();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-1');
  });

  it('ignores a late response from the previous source', async () => {
    const firstSourceRequest = deferred<JobCard>();
    const nextSource = {
      ...source,
      id: '22222222-2222-4222-8222-222222222222',
      assignedTo: 'staff-3',
      assignee: { id: 'staff-3', name: 'Cem Personel' },
    };
    jobs.getJobCard.mockImplementation((id: string) => id === source.id
      ? firstSourceRequest.promise
      : Promise.resolve(nextSource));
    people.listStaff.mockResolvedValue([sourceProfile, profile, nextSourceProfile]);

    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await act(async () => root.render(<FollowUpCreatePage sourceId={nextSource.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-3');

    await act(async () => firstSourceRequest.resolve(source));
    await flush();

    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('staff-3');
  });

  it('clears form state and action identity when the source changes on the same route', async () => {
    await render();
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Klinik A talimatı');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Klinik A özel kapsamı');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    change(host.querySelector('#follow-up-priority') as HTMLSelectElement, 'urgent');

    const nextSource = {
      ...source, id: '22222222-2222-4222-8222-222222222222', type: 'GENERAL_TASK' as const,
      customerId: null, contactId: null, customer: null, contact: null, engagementKind: null,
    };
    jobs.getJobCard.mockResolvedValue(nextSource);
    await act(async () => root.render(<FollowUpCreatePage sourceId={nextSource.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();

    expect((host.querySelector('#follow-up-title') as HTMLInputElement).value).toBe('Takip: Kaynak görüşme');
    expect((host.querySelector('#follow-up-instructions') as HTMLTextAreaElement).value).toBe('');
    expect((host.querySelector('#follow-up-assignee') as HTMLSelectElement).value).toBe('');
    expect((host.querySelector('#follow-up-priority') as HTMLSelectElement).value).toBe('normal');
    expect(host.querySelector('#follow-up-contact')).toBeNull();
    expect(host.textContent).toContain(CUSTOMERLESS_FOLLOW_UP_EXPLANATION);
  });

  it('forces customerless sources to GENERAL_TASK with the exact explanation', async () => {
    await render(manager, {
      ...source, type: 'GENERAL_TASK', customerId: null, contactId: null,
      customer: null, contact: null, engagementKind: null,
    });
    expect((host.querySelector('#follow-up-type') as HTMLSelectElement).value).toBe('GENERAL_TASK');
    const options = host.querySelectorAll('#follow-up-type option');
    expect((options[1] as HTMLOptionElement).disabled).toBe(true);
    expect((options[2] as HTMLOptionElement).disabled).toBe(true);
    expect(host.textContent).toContain(CUSTOMERLESS_FOLLOW_UP_EXPLANATION);
    expect(host.querySelector('#follow-up-contact')).toBeNull();
  });

  it('defaults a Product Delivery source to a Sales Meeting follow-up type', async () => {
    await render(manager, { ...source, type: 'PRODUCT_DELIVERY', engagementKind: null });
    expect((host.querySelector('#follow-up-type') as HTMLSelectElement).value).toBe('SALES_MEETING');
  });

  it('uses the server-owned target for a completed Product Delivery and anchors slot search there', async () => {
    const productDelivery = { ...source, type: 'PRODUCT_DELIVERY' as const, engagementKind: null };
    await render(manager, productDelivery);

    expect(jobs.getMeetingDetails).not.toHaveBeenCalled();
    expect(jobs.getFollowUpSuggestion).toHaveBeenCalledWith(productDelivery.id);
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value)
      .toBe('2026-08-08T13:00');
    expect(host.textContent).toContain('7 günlük hedefi başlangıç önerisi');
    expect(scheduling.defaultScheduledLocalValue).not.toHaveBeenCalled();

    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await waitForAvailableSlotSearch();
    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SALES_MEETING', customerId: 'customer-1', assignedTo: 'staff-2',
      scheduledAt: '2026-08-08T10:00:00.000Z',
    }));
  });

  it('keeps the form usable without inserting a misleading now-based time when suggestion loading fails', async () => {
    jobs.getFollowUpSuggestion.mockRejectedValueOnce(new Error('suggestion unavailable'));
    await render(manager, { ...source, type: 'PRODUCT_DELIVERY', engagementKind: null });

    expect(host.querySelector('form')).not.toBeNull();
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value).toBe('');
    expect(host.textContent).toContain('Önerilen takip zamanı yüklenemedi');
    expect(scheduling.defaultScheduledLocalValue).not.toHaveBeenCalled();
  });

  it('allows choosing an earlier time after the suggested target', async () => {
    await render(manager, { ...source, type: 'PRODUCT_DELIVERY', engagementKind: null });
    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Erken takip');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Erken arama');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(jobs.createFollowUp).toHaveBeenCalledWith(source.id, expect.objectContaining({
      scheduledAt: '2026-08-01T10:16:00.000Z',
    }));
  });

  it('keeps a General Task source default type as General Task', async () => {
    await render(manager, { ...source, type: 'GENERAL_TASK', engagementKind: null });
    expect((host.querySelector('#follow-up-type') as HTMLSelectElement).value).toBe('GENERAL_TASK');
  });

  it('preserves the existing now-based default for a completed General Task follow-up', async () => {
    await render(manager, { ...source, type: 'GENERAL_TASK', engagementKind: null });

    expect((host.querySelector('#follow-up-type') as HTMLSelectElement).value).toBe('GENERAL_TASK');
    expect(jobs.getFollowUpSuggestion).not.toHaveBeenCalled();
    expect(scheduling.defaultScheduledLocalValue).toHaveBeenCalledTimes(1);
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value)
      .toBe('2026-08-01T12:30');
    expect(host.textContent).not.toContain('7 günlük hedefi');
    expect(host.querySelector('form')).not.toBeNull();
  });

  it('prefills the title with the Takip: prefix and keeps a user edit across a re-render', async () => {
    await render();
    const titleInput = host.querySelector('#follow-up-title') as HTMLInputElement;
    expect(titleInput.value).toBe('Takip: Kaynak görüşme');
    change(titleInput, 'Özel başlık');
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    expect((host.querySelector('#follow-up-title') as HTMLInputElement).value).toBe('Özel başlık');
  });

  it('caps a very long generated title to the 255 code-point domain limit', async () => {
    await render(manager, { ...source, title: 'İ'.repeat(300) });
    const value = (host.querySelector('#follow-up-title') as HTMLInputElement).value;
    expect(value.startsWith('Takip: ')).toBe(true);
    expect(Array.from(value).length).toBe(255);
  });

  it('organizes the create form into purpose-layered sections with read-only customer context', async () => {
    await render();
    expect(Array.from(host.querySelectorAll('[data-follow-up-section] h2')).map((heading) => heading.textContent))
      .toEqual(['Takip işi', 'Atama', 'Planlama']);
    const customerContext = host.querySelector('[data-follow-up-customer-readonly]');
    expect(customerContext).not.toBeNull();
    expect(customerContext?.querySelector('input, select, textarea')).toBeNull();
    expect(customerContext?.textContent).toContain('Çok Uzun İsimli Klinik');
    expect(customerContext?.textContent).toContain('değiştirilemez');
  });

  it('uses shared available slots and applies a selected slot to the planned start', async () => {
    await render();
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await waitForAvailableSlotSearch();
    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SALES_MEETING', customerId: 'customer-1', assignedTo: 'staff-2',
    }));
    expect(host.querySelector('.available-slots-notice')).not.toBeNull();
    const salesSlot = host.querySelector<HTMLButtonElement>('[data-available-slot]')!;
    await act(async () => { salesSlot.click(); });
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value)
      .toBe('2026-08-17T13:00');

    jobs.findAvailableSlots.mockClear();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    await waitForAvailableSlotSearch();
    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'PRODUCT_DELIVERY', customerId: 'customer-1', assignedTo: 'staff-2',
    }));
    expect(host.querySelector('.available-slots-notice')).not.toBeNull();
  });

  it('searches and renders available slots when the Calendar module is off', async () => {
    await render({
      ...manager,
      capabilities: { overviewDashboard: true, calendar: false, messaging: true },
    });
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await waitForAvailableSlotSearch();
    expect(jobs.findAvailableSlots).toHaveBeenCalledWith(expect.objectContaining({
      type: 'SALES_MEETING', customerId: 'customer-1', assignedTo: 'staff-2',
    }));
    expect(host.querySelector('.available-slots-notice')).not.toBeNull();
    expect(host.querySelector('[data-available-slot]')).not.toBeNull();
  });

  it('does not search for or render available slots for a General Task follow-up', async () => {
    await render(manager, {
      ...source, type: 'GENERAL_TASK', customerId: null, contactId: null,
      customer: null, contact: null, engagementKind: null,
    });
    await waitForAvailableSlotSearch();
    expect(jobs.findAvailableSlots).not.toHaveBeenCalled();
    expect(host.querySelector('.available-slots-notice')).toBeNull();
  });

  it('validates instructions and submits exactly once on a double submit', async () => {
    const pending = deferred<JobCard>();
    jobs.createFollowUp.mockReturnValue(pending.promise);
    await render();
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(host.textContent).toContain('Yeni takip işinin kapsamını yazın');
    expect(jobs.createFollowUp).not.toHaveBeenCalled();

    change(host.querySelector('#follow-up-title') as HTMLInputElement, '  Yeni görüşme  ');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, '  Yeni talimat  ');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await act(async () => {
      (host.querySelector('form') as HTMLFormElement).requestSubmit();
      (host.querySelector('form') as HTMLFormElement).requestSubmit();
      await Promise.resolve();
    });
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(1);
    expect(jobs.createFollowUp).toHaveBeenCalledWith(source.id, {
      clientActionId: 'action-1', type: 'SALES_MEETING', title: 'Yeni görüşme',
      followUpInstructions: 'Yeni talimat', scheduledAt: '2026-08-10T06:30:00.000Z',
      assignedTo: 'staff-2', priority: 'normal', dueDate: null,
      contactId: null, engagementKind: 'CUSTOMER_VISIT',
    });
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('customerId');
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('scheduledEndsAt');
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('sourceJobCardId');
    await act(async () => pending.resolve({ ...source, id: 'created-1' }));
    expect(onCreated).toHaveBeenCalledWith('created-1');
  });

  it('submits the existing request contract with the eligible source default', async () => {
    people.listStaff.mockResolvedValue([sourceProfile, profile]);
    await render();
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Yeni talimat');

    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(jobs.createFollowUp).toHaveBeenCalledWith(source.id, expect.objectContaining({
      assignedTo: 'staff-1',
    }));
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('sourceAssigneeId');
  });

  it('removes Contact from a Product Delivery follow-up and submits null with its initial batch', async () => {
    await render();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    expect(host.querySelector('#follow-up-contact')).toBeNull();
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni teslim');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Ürünü teslim et.');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await addSelectedProduct(host);
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
    expect(jobs.createFollowUp).toHaveBeenCalledWith(source.id, expect.objectContaining({
      type: 'PRODUCT_DELIVERY',
      contactId: null,
      items: [{ productId: 'product-1', quantity: 1 }],
    }));
  });

  it('shows the shared product selection only for a Product Delivery follow-up', async () => {
    await render();
    expect(host.querySelector('[data-follow-up-delivery-items]')).toBeNull();
    expect(host.querySelector('#follow-up-delivery-purpose')).toBeNull();

    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    const block = host.querySelector('[data-follow-up-delivery-items]')!;
    expect(block).not.toBeNull();
    expect(block.textContent).toContain('Ürünler ve miktarlar');
    expect(block.textContent).toContain('Arama yaparak ürün seçin.');
    expect((host.querySelector('#follow-up-delivery-purpose') as HTMLSelectElement).value).toBe('SALE');
    expect(Array.from((host.querySelector('#follow-up-delivery-purpose') as HTMLSelectElement).options)
      .map((option) => option.textContent)).toEqual(['Satış', 'Numune', 'Konsinye', 'İade', 'Diğer']);
    // Selecting a product keeps the follow-up section structure unchanged.
    await addSelectedProduct(host);
    expect(host.querySelector('[data-selected-product-id="product-1"]')).not.toBeNull();
    // Same active-catalog loader as the normal delivery create; the picker
    // carries no data class any more.
    expect(products.listProducts).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active' }),
    );
    for (const [filters] of products.listProducts.mock.calls) expect(filters).not.toHaveProperty('dataClass');

    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'GENERAL_TASK');
    expect(host.querySelector('[data-follow-up-delivery-items]')).toBeNull();
  });

  it('caps the initial delivery batch at the server limit of 25 products', async () => {
    const manyProducts = Array.from({ length: 26 }, (_, index) => ({
      ...product,
      id: `product-${index + 1}`,
      name: `Ürün ${index + 1}`,
    }));
    products.listProducts.mockResolvedValue({ items: manyProducts, total: 26, limit: 26, offset: 0 });
    await render();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni teslim');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Toplu teslim.');
    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    for (let index = 1; index <= 25; index += 1) await addProductById(host, `product-${index}`);
    expect(host.querySelectorAll('[data-selected-product-id]')).toHaveLength(25);

    // The 26th selection is blocked with a visible, product-area message.
    await addProductById(host, 'product-26');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('En fazla 25 ürün eklenebilir.');
    expect(host.querySelectorAll('[data-selected-product-id]')).toHaveLength(25);
    expect(host.querySelector('[data-selected-product-id="product-26"]')).toBeNull();
    expect(host.textContent).not.toContain('Ürün 26');

    // The full 25-line batch is still accepted and sent unchanged.
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
    const payload = jobs.createFollowUp.mock.calls[0]?.[1] as {
      items: Array<{ productId: string; quantity: number }>;
    };
    expect(payload.items).toHaveLength(25);
    expect(payload.items.map((item) => item.productId)).not.toContain('product-26');
  });

  it('requires at least one valid delivery line before creating a Product Delivery follow-up', async () => {
    await render();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni teslim');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Ürünü teslim et.');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(host.textContent).toContain('En az bir ürün seçin.');
    expect(jobs.createFollowUp).not.toHaveBeenCalled();

    await addSelectedProduct(host);
    change(host.querySelector('#follow-up-delivery-quantity-product-1') as HTMLInputElement, '0');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(host.textContent).toContain('Greft Seti için 1–999999999 arasında tam sayı adet girin.');
    expect(jobs.createFollowUp).not.toHaveBeenCalled();

    change(host.querySelector('#follow-up-delivery-quantity-product-1') as HTMLInputElement, '1.5');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(host.textContent).toContain('Greft Seti için 1–999999999 arasında tam sayı adet girin.');
    expect(jobs.createFollowUp).not.toHaveBeenCalled();
  });

  it('submits the initial delivery batch with purpose and note', async () => {
    await render();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni teslim');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Numune bırakılacak.');
    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    await addSelectedProduct(host);
    change(host.querySelector('#follow-up-delivery-quantity-product-1') as HTMLInputElement, '3');
    change(host.querySelector('#follow-up-delivery-purpose') as HTMLSelectElement, 'SAMPLE');
    change(host.querySelector('#follow-up-delivery-note') as HTMLTextAreaElement, '  Klinik deposuna bırakılacak.  ');

    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();

    expect(jobs.createFollowUp).toHaveBeenCalledWith(source.id, {
      clientActionId: 'action-1',
      type: 'PRODUCT_DELIVERY',
      title: 'Yeni teslim',
      followUpInstructions: 'Numune bırakılacak.',
      scheduledAt: '2026-08-01T10:16:00.000Z',
      assignedTo: 'staff-2',
      priority: 'normal',
      dueDate: null,
      contactId: null,
      deliveryPurpose: 'SAMPLE',
      deliveryNote: 'Klinik deposuna bırakılacak.',
      items: [{ productId: 'product-1', quantity: 3 }],
    });
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('engagementKind');
    expect(jobs.createFollowUp.mock.calls[0]?.[1]).not.toHaveProperty('customerId');
  });

  it('resets the delivery batch when the source changes', async () => {
    await render();
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    await addSelectedProduct(host);
    change(host.querySelector('#follow-up-delivery-note') as HTMLTextAreaElement, 'Eski not');

    const nextSource = { ...source, id: '22222222-2222-4222-8222-222222222222' };
    jobs.getJobCard.mockResolvedValue(nextSource);
    await act(async () => root.render(<FollowUpCreatePage sourceId={nextSource.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();

    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    expect(host.querySelector('[data-selected-product-id="product-1"]')).toBeNull();
    expect((host.querySelector('#follow-up-delivery-note') as HTMLTextAreaElement).value).toBe('');
  });

  it('counts Unicode code points and rejects instructions above 4000', async () => {
    await render();
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni görüşme');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, '😀'.repeat(4_001));
    expect(host.textContent).toContain('4001/4000 karakter');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(host.textContent).toContain('en fazla 4000 karakter');
    expect(jobs.createFollowUp).not.toHaveBeenCalled();
  });

  it('keeps one action id for ACTION_IN_PROGRESS retry; an edited payload cannot silently replace it', async () => {
    jobs.createFollowUp
      .mockRejectedValueOnce(new ApiError(409, 'ACTION_IN_PROGRESS', 'busy', true))
      .mockRejectedValueOnce(new ApiError(409, 'ACTION_IN_PROGRESS', 'busy', true))
      .mockResolvedValueOnce({ ...source, id: 'created-2' });
    await render();
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni görüşme');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Yeni talimat');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createFollowUp.mock.calls[0]?.[1].clientActionId).toBe('action-1');
    expect(jobs.createFollowUp.mock.calls[1]?.[1].clientActionId).toBe('action-1');
    expect(host.textContent).toContain('Kısa bir süre bekleyip');

    // Remediation-3: ambiguity freezes the form; the edited payload B cannot
    // abandon the unresolved attempt, only the exact original can be retried.
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Değişen görüşme');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(jobs.createFollowUp.mock.calls[2]?.[1].clientActionId).toBe('action-1');
    expect(jobs.createFollowUp.mock.calls[2]?.[1].title).toBe('Yeni görüşme');
    expect(onCreated).toHaveBeenCalledWith('created-2');
  });

  it('keeps the same action id when a committed response is invalid', async () => {
    jobs.createFollowUp
      .mockRejectedValueOnce(new ApiError(0, 'INVALID_RESPONSE', 'invalid response'))
      .mockResolvedValueOnce({ ...source, id: 'created-3' });
    await render();
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Yeni görüşme');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Yeni talimat');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');

    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());

    expect(jobs.createFollowUp.mock.calls[0]?.[1].clientActionId).toBe('action-1');
    expect(jobs.createFollowUp.mock.calls[1]?.[1].clientActionId).toBe('action-1');
    expect(onCreated).toHaveBeenCalledWith('created-3');
  });

  it('hides the follow-up counter above 500 remaining and reveals it within the threshold', async () => {
    await render();
    const textarea = host.querySelector<HTMLTextAreaElement>('#follow-up-instructions')!;
    expect(host.textContent).not.toContain('karakter');
    const setDraft = async (value: string) => {
      change(textarea, value);
      await act(async () => { await Promise.resolve(); });
    };
    await setDraft('a'.repeat(3_500));
    expect(host.textContent).toContain('3500/4000 karakter');
    await setDraft('a'.repeat(3_900));
    expect(host.querySelector('[data-follow-up-instructions-counter]')!.getAttribute('data-counter-state'))
      .toBe('attention');
  });

  it('preserves user-edited scheduledLocal on same-source reload and supports quick controls + shift-to-future', async () => {
    await render();
    expect(host.textContent).toContain('Zamanı belirleyin ve personelin uygun saatlerini gözden geçirin.');
    expect(host.textContent).not.toContain('müşteri-personel ortak uygunluğunu');
    expect(host.querySelector('.schedule-duration-preview')?.textContent).toContain('(60 dk)');

    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    const admin = { ...manager, role: 'ADMIN' as const };
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={admin}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value).toBe('2026-08-01T13:16');

    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'PRODUCT_DELIVERY');
    expect(host.querySelector('.schedule-duration-preview')?.textContent).toContain('(30 dk)');

    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'GENERAL_TASK');
    expect(host.querySelector('.schedule-duration-preview')).toBeNull();

    // Shift to future from past-start acknowledgement drawer
    change(host.querySelector('#follow-up-type') as HTMLSelectElement, 'SALES_MEETING');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Takip kapsamı');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    jobs.createFollowUp.mockRejectedValueOnce(
      new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç saati geçti.'),
    );
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
    expect(host.querySelector('form.past-start-acknowledgement-form')).not.toBeNull();

    scheduling.defaultScheduledLocalValue.mockReturnValueOnce('2026-08-18T10:30');
    const shiftBtn = Array.from(host.querySelectorAll('form.past-start-acknowledgement-form button'))
      .find((b) => b.textContent === 'Saati şimdiye / geleceğe al') as HTMLButtonElement;
    expect(shiftBtn).toBeTruthy();
    await act(async () => shiftBtn.click());
    expect(host.querySelector('form.past-start-acknowledgement-form')).toBeNull();
    expect((host.querySelector('#follow-up-scheduled-at') as HTMLInputElement).value).toBe('2026-08-18T10:30');
  });
});

describe('Follow-up create ambiguous attempt contract', () => {
  let root: Root;
  let host: HTMLDivElement;
  let onCreated: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    resizeTo(1024);
    let action = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true, value: vi.fn(() => `fu-action-${++action}`),
    });
    jobs.getJobCard.mockResolvedValue(source);
    jobs.getMeetingDetails.mockResolvedValue({
      jobCardId: source.id, meetingAt: '2026-08-01T09:15:00.000Z',
      outcome: 'FOLLOW_UP_REQUIRED', meetingSummary: 'MEETING_SUMMARY_MARKER',
      nextFollowUpAt: '2026-08-10T06:30:00.000Z', jobCardVersion: 7,
    });
    jobs.getFollowUpSuggestion.mockResolvedValue({
      scheduledAt: '2026-08-08T10:00:00.000Z', type: 'SALES_MEETING', assignedTo: 'staff-1',
      followUpInstructions: 'Takip: Kaynak görüşme',
      evaluation: { level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null },
    });
    jobs.createFollowUp.mockResolvedValue({ ...source, id: 'created-1', followUpContext: {
      sourceJobCardId: source.id, followUpInstructions: 'Yeni talimat', sourceAccess: 'FULL',
      sourceJobPath: `/jobs/${source.id}`, sourceSummary: {
        sourceType: source.type, sourcePlannedAt: source.scheduledAt,
        sourceOccurredAt: '2026-08-01T09:15:00.000Z',
        sourceCompletedAt: '2026-08-01T10:00:00.000Z', customer: source.customer,
        contact: source.contact, outcome: 'FOLLOW_UP_REQUIRED',
      },
    } });
    jobs.findAvailableSlots.mockResolvedValue({ slots: [] });
    people.listStaff.mockResolvedValue([profile]);
    crm.listContacts.mockResolvedValue({ items: [contact], total: 1, limit: 200, offset: 0 });
    onCreated = vi.fn();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  });

  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  async function renderAmbiguously() {
    jobs.getJobCard.mockResolvedValue({ ...source, type: 'PRODUCT_DELIVERY', engagementKind: null });
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Özgün takip');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Özgün kapsam');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    jobs.createFollowUp.mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true));
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
  }

  it('removes the fingerprint escape: an edited payload cannot create a new key while ambiguous', async () => {
    await renderAmbiguously();
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(1);
    const firstCall = jobs.createFollowUp.mock.calls[0];
    expect(firstCall![0]).toBe(source.id);
    expect(firstCall![1]).toMatchObject({ title: 'Özgün takip', clientActionId: 'fu-action-1' });
    expect(host.querySelector('[data-original-retry]')).not.toBeNull();
    expect((host.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true);
    expect((host.querySelector('[type="submit"]') as HTMLButtonElement).disabled).toBe(true);

    // Editing is frozen; even a forced change must not authorize a new key.
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Değiştirilemez');
    await act(async () => (host.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    await flush();
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(2);
    expect(jobs.createFollowUp.mock.calls[1]![0]).toBe(source.id);
    expect(jobs.createFollowUp.mock.calls[1]![1]).toEqual(firstCall![1]);
    expect(host.querySelector('[data-original-retry]')).toBeNull();
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it('resolves the attempt on a definitive response and permits corrected new intent', async () => {
    jobs.getJobCard.mockResolvedValue({ ...source, type: 'PRODUCT_DELIVERY', engagementKind: null });
    await act(async () => root.render(<FollowUpCreatePage sourceId={source.id} user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    change(host.querySelector('#follow-up-scheduled-at') as HTMLInputElement, '2026-08-01T13:16');
    change(host.querySelector('#follow-up-title') as HTMLInputElement, 'Özgün takip');
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Özgün kapsam');
    change(host.querySelector('#follow-up-assignee') as HTMLSelectElement, 'staff-2');
    jobs.createFollowUp
      .mockRejectedValueOnce(new ApiError(400, 'FOLLOW_UP_INSTRUCTIONS_REQUIRED', 'kapsam yazın', false))
      .mockResolvedValueOnce({ ...source, id: 'created-4', followUpContext: {
        sourceJobCardId: source.id, followUpInstructions: 'Düzeltilmiş kapsam', sourceAccess: 'FULL',
        sourceJobPath: `/jobs/${source.id}`, sourceSummary: {
          sourceType: source.type, sourcePlannedAt: source.scheduledAt,
          sourceOccurredAt: '2026-08-01T09:15:00.000Z',
          sourceCompletedAt: '2026-08-01T10:00:00.000Z', customer: source.customer,
          contact: source.contact, outcome: 'FOLLOW_UP_REQUIRED',
        },
      } });
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
    // Definitive validation failure: the attempt resolved, the form is editable.
    expect(host.querySelector('[data-original-retry]')).toBeNull();
    expect(host.querySelector('form')).not.toBeNull();
    change(host.querySelector('#follow-up-instructions') as HTMLTextAreaElement, 'Düzeltilmiş kapsam');
    await act(async () => (host.querySelector('form') as HTMLFormElement).requestSubmit());
    await flush();
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(2);
    expect(jobs.createFollowUp.mock.calls[1]![1].clientActionId).toBe('fu-action-2');
    expect(jobs.createFollowUp.mock.calls[1]![1].followUpInstructions).toBe('Düzeltilmiş kapsam');
  });

  it('abandons the attempt when the source changes without replaying it against the new source', async () => {
    await renderAmbiguously();
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(1);
    await act(async () => root.render(<FollowUpCreatePage sourceId="22222222-2222-4222-8222-222222222222" user={manager}
      onCancel={() => {}} onCreated={onCreated} />));
    await flush();
    expect(jobs.createFollowUp).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-original-retry]')).toBeNull();
  });

  it('renders PageHeader h1 even on early-return access and load error states', async () => {
    await act(async () => root.render(
      <FollowUpCreatePage
        sourceId={source.id}
        user={{ ...manager, role: 'STAFF' }}
        onCancel={() => {}}
        onCreated={onCreated}
      />,
    ));
    expect(host.querySelector('h1')?.textContent).toBe('Takip işi planla');
    expect(host.textContent).toContain('Erişim yetkiniz yok');
  });
});
