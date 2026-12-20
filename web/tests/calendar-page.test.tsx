/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PageCreateActionProvider, usePageCreateAction } from '../src/shell/page-create-action';
import { CalendarPage } from '../src/calendar/CalendarPage';
import { isoInstantToLocalDateTime } from '../src/jobs/scheduling';
import type { CurrentUser } from '../src/services/api';
import { ApiError } from '../src/services/api';
import { stubMatchMedia } from './helpers/match-media';

const calendarApi = vi.hoisted(() => ({
  listCalendar: vi.fn(),
  listCalendarAssignees: vi.fn(),
  getCalendarEvent: vi.fn(),
  createManualEvent: vi.fn(),
  patchManualEvent: vi.fn(),
  cancelManualEvent: vi.fn(),
}));
const jobsApi = vi.hoisted(() => ({ patchJobCard: vi.fn(), findAvailableSlots: vi.fn() }));
vi.mock('../src/services/calendar-api', () => calendarApi);
vi.mock('../src/jobs/jobs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/jobs/jobs-api')>()),
  ...jobsApi,
}));
const notificationsApi = vi.hoisted(() => ({ markNotificationsReadByEntity: vi.fn() }));
vi.mock('../src/services/notifications-api', () => notificationsApi);
vi.mock('../src/realtime/RealtimeProvider', () => ({
  useRealtimeInvalidation: vi.fn(),
}));
vi.mock('dayjs', () => {
  const actual = vi.importActual('dayjs') as Promise<Record<string, unknown>>;
  return actual;
});
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Fixed test date: 2026-07-29
const TEST_TODAY = new Date(2026, 6, 29, 10, 0, 0);

const staff: CurrentUser = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe Personel',
  email: 'staff@example.test', role: 'STAFF', mustChangePassword: false,
  isActive: true, version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Murat Yönetici',
  email: 'manager@example.test', role: 'MANAGER', mustChangePassword: false,
  isActive: true, version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const manualEvent = {
  id: 'event-1', source: 'MANUAL' as const, title: 'Klinik hazırlığı',
  description: null, startsAt: '2026-07-29T09:00:00.000Z',
  endsAt: '2026-07-29T10:00:00.000Z', timezone: 'Europe/Istanbul',
  assignedUser: { id: 'staff-1', name: 'Ayşe Personel' }, version: 1,
  status: 'ACTIVE' as const,
  createdBy: { id: 'manager-1', name: 'Murat Yönetici' },
  updatedBy: { id: 'manager-1', name: 'Murat Yönetici' },
  canEdit: true, canCancel: true,
};

const jobEvent = {
  id: 'job-event-1', source: 'JOB' as const, title: 'Ürün teslimi',
  startsAt: '2026-07-28T14:00:00.000Z', endsAt: '2026-07-28T16:00:00.000Z',
  timezone: 'Europe/Istanbul',
  assignedUser: { id: 'staff-1', name: 'Ayşe Personel' }, version: 2,
  jobCardId: 'job-1', jobType: 'PRODUCT_DELIVERY', jobStatus: 'NEW',
  priority: 'normal', customer: null, relatedJobPath: '/jobs/job-1',
  canEdit: true, canCancel: false,
};

const generalTaskEvent = {
  id: 'general-task-event-1', source: 'JOB' as const, title: 'Doktoru ara',
  startsAt: '2026-07-28T14:00:00.000Z', endsAt: null,
  timezone: 'Europe/Istanbul',
  assignedUser: { id: 'staff-1', name: 'Ayşe Personel' }, version: 2,
  jobCardId: 'general-task-1', jobType: 'GENERAL_TASK', jobStatus: 'NEW',
  priority: 'normal', customer: null, relatedJobPath: '/jobs/general-task-1',
  canEdit: true, canCancel: false,
};

/** Simulate user typing into a controlled input/textarea in React. */
function setReactValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    element.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype, 'value',
  )?.set;
  nativeSetter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Set viewport width and trigger resize. */
function resizeTo(width: number) {
  stubMatchMedia({ narrow: width < 1024 });
  Object.defineProperty(window, 'innerWidth', {
    writable: true, configurable: true, value: width,
  });
  window.dispatchEvent(new Event('resize'));
}

describe('CalendarPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TEST_TODAY);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    calendarApi.listCalendar.mockResolvedValue([manualEvent, jobEvent]);
    calendarApi.listCalendarAssignees.mockResolvedValue([
      { id: 'staff-1', name: 'Ayşe Personel' },
      { id: 'staff-2', name: 'Bora Personel' },
    ]);
    calendarApi.getCalendarEvent.mockImplementation(async (id: string) =>
      id === 'job-event-1' ? jobEvent : manualEvent);
    calendarApi.cancelManualEvent.mockResolvedValue(undefined);
    jobsApi.findAvailableSlots.mockResolvedValue({ slots: [] });
    // Reset viewport to desktop
    resizeTo(1024);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function render(user: CurrentUser = manager, path = '/calendar') {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={[path]}><CalendarPage user={user} /></MemoryRouter>);
    });
    await act(async () => {});
  }

  it('opens compact wheel triggers for a new manual plan', async () => {
    resizeTo(390);
    await render(staff);
    const newPlan = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Kişisel plan ekle')!;
    expect(newPlan).toBeTruthy();
    await act(async () => newPlan.click());

    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;
    const start = dialog.querySelector<HTMLButtonElement>('#calendar-event-starts-at')!;
    const end = dialog.querySelector<HTMLButtonElement>('#calendar-event-ends-at')!;
    expect(start.tagName).toBe('BUTTON');
    expect(end.tagName).toBe('BUTTON');
    expect(start.hasAttribute('name')).toBe(false);
    expect(end.hasAttribute('name')).toBe(false);
    const before = start.textContent;
    await act(async () => start.click());
    const day = document.querySelector<HTMLElement>('[role="spinbutton"][aria-label="Gün"]')!;
    await act(async () => {
      day.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    const ok = [...document.querySelectorAll<HTMLButtonElement>('.wheel-sheet-actions button')]
      .find((button) => button.textContent === 'Tamam')!;
    await act(async () => ok.click());
    expect(start.textContent).not.toBe(before);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('queries the visible month range (≤42 days)', async () => {
    await render();
    expect(calendarApi.listCalendar).toHaveBeenCalledTimes(1);
    const call = calendarApi.listCalendar.mock.calls[0][0] as Record<string, string>;
    const from = new Date(call.from);
    const to = new Date(call.to);
    const days = (to.valueOf() - from.valueOf()) / (24 * 60 * 60 * 1000);
    expect(days).toBeLessThanOrEqual(42);
    expect(days).toBeGreaterThanOrEqual(35);
  });

  it('scopes the first calendar read to the staff profile in the link', async () => {
    await render(manager, '/calendar?assignedTo=staff-2');
    expect(calendarApi.listCalendar).toHaveBeenCalledTimes(1);
    expect(calendarApi.listCalendar.mock.calls[0][0].assignedTo).toBe('staff-2');
    expect(container.querySelector<HTMLSelectElement>('#calendar-personnel-filter')?.value).toBe('staff-2');
  });

  it('ignores another assignee in calendar links for staff', async () => {
    await render(staff, '/calendar?assignedTo=staff-2');
    expect(calendarApi.listCalendar.mock.calls[0][0].assignedTo).toBeUndefined();
  });

  it('keeps both plan controls disabled for an unavailable assignee until a valid selection', async () => {
    function TopbarAction() {
      const action = usePageCreateAction();
      return action && <button id="topbar-plan" disabled={action.disabled}>{action.label}</button>;
    }
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/calendar?assignedTo=missing']}>
        <PageCreateActionProvider><TopbarAction /><CalendarPage user={manager} /></PageCreateActionProvider>
      </MemoryRouter>,
    ));
    const disabled = () => Array.from(container.querySelectorAll<HTMLButtonElement>(
      '#topbar-plan, .page-create-action',
    ), button => button.disabled);
    expect(disabled()).toEqual([true, true]);
    const select = container.querySelector<HTMLSelectElement>('#calendar-personnel-filter')!;
    await act(async () => {
      select.value = 'staff-1';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(disabled()).toEqual([false, false]);
  });

  it('shows the Manager staff filter', async () => {
    await render();
    const filter = container.querySelector<HTMLSelectElement>('.calendar-toolbar select')!;
    expect(filter).toBeTruthy();
    expect(filter.textContent).toContain('Tüm yetkili personel');
  });

  it('gives the staff filter a stable id and name with an explicit label association', async () => {
    await render();
    const filter = container.querySelector<HTMLSelectElement>('.calendar-toolbar select')!;
    expect(filter.id).toBe('calendar-personnel-filter');
    expect(filter.name).toBe('personnel');
    const label = container.querySelector<HTMLLabelElement>('label[for="calendar-personnel-filter"]');
    expect(label).toBeTruthy();
    expect(label?.textContent).toContain('Personel');
  });

  it('keeps Personnel filtering working with the identified select', async () => {
    await render();
    const filter = container.querySelector<HTMLSelectElement>('.calendar-toolbar select')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(filter, 'staff-1');
      filter.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    const latestCall = calendarApi.listCalendar.mock.calls.at(-1)?.[0] as Record<string, string>;
    expect(latestCall.assignedTo).toBe('staff-1');
  });

  it('hides the staff filter for STAFF role', async () => {
    await render(staff);
    expect(container.querySelector('.calendar-toolbar select')).toBeNull();
  });

  it('renders LoadingSkeleton during load', async () => {
    let resolveList: (v: unknown) => void;
    calendarApi.listCalendar.mockReturnValue(new Promise((r) => { resolveList = r; }));
    await render();
    const skeleton = container.querySelector('[data-servora-loading-skeleton]');
    expect(skeleton).toBeTruthy();
    expect(skeleton!.textContent).toContain('Takvim yükleniyor');
    (resolveList!)([]);
    await act(async () => {});
  });

  it('renders ResultState on error with retry', async () => {
    calendarApi.listCalendar.mockRejectedValue(new Error('Ağ hatası'));
    await render();
    const result = container.querySelector('[data-servora-result-state]');
    expect(result).toBeTruthy();
    expect(result!.textContent).toContain('Takvim yüklenemedi');
    const retryBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Tekrar dene'));
    expect(retryBtn).toBeTruthy();
  });

  it('renders EmptyState when selected day has no events', async () => {
    calendarApi.listCalendar.mockResolvedValue([]);
    await render();
    const empty = container.querySelector('[data-servora-empty-state]');
    expect(empty).toBeTruthy();
  });

  it('renders agenda cards with OperationalCard', async () => {
    await render();
    const card = container.querySelector('.servora-operational-card');
    expect(card).toBeTruthy();
    const source = container.querySelector('.calendar-source--manual');
    expect(source).toBeTruthy();
    expect(source!.textContent).toContain('Kişisel plan');
  });

  it('selected card gets selected tone', async () => {
    await render(manager, '/calendar?event=event-1');
    await act(async () => {});
    const selectedCard = container.querySelector('.servora-operational-card--selected');
    expect(selectedCard).toBeTruthy();
    const article = container.querySelector('article[aria-current="true"]');
    expect(article).toBeTruthy();
  });

  describe('custom header behavior', () => {
    it('renders header with prev/today/next', async () => {
      await render();
      const header = container.querySelector('.servora-calendar-header');
      expect(header).toBeTruthy();
      expect(header!.querySelector('[aria-label="Önceki ay"]')).toBeTruthy();
      expect(header!.querySelector('[aria-label="Sonraki ay"]')).toBeTruthy();
      const todayBtn = Array.from(header!.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Bugün'));
      expect(todayBtn).toBeTruthy();
    });

    it('prev month refreshes calendar with new range', async () => {
      await render();
      const prevBtn = container.querySelector<HTMLButtonElement>('[aria-label="Önceki ay"]')!;
      // listCalendar was called once during initial render
      expect(calendarApi.listCalendar).toHaveBeenCalledTimes(1);
      await act(async () => prevBtn.click());
      // After prev click, listCalendar is called again
      expect(calendarApi.listCalendar).toHaveBeenCalledTimes(2);
      // The second call should have a different range (previous month)
      const firstFrom = (calendarApi.listCalendar.mock.calls[0][0] as Record<string, string>).from;
      const secondFrom = (calendarApi.listCalendar.mock.calls[1][0] as Record<string, string>).from;
      const firstDate = new Date(firstFrom);
      const secondDate = new Date(secondFrom);
      expect(secondDate.valueOf()).toBeLessThan(firstDate.valueOf());
    });

    it('next month refreshes calendar with new range', async () => {
      await render();
      const nextBtn = container.querySelector<HTMLButtonElement>('[aria-label="Sonraki ay"]')!;
      const firstFrom = (calendarApi.listCalendar.mock.calls[0][0] as Record<string, string>).from;
      await act(async () => nextBtn.click());
      const secondFrom = (calendarApi.listCalendar.mock.calls[1][0] as Record<string, string>).from;
      expect(new Date(secondFrom).valueOf()).toBeGreaterThan(new Date(firstFrom).valueOf());
    });

    it('today button returns to current month and selects today', async () => {
      await render();
      const nextBtn = container.querySelector<HTMLButtonElement>('[aria-label="Sonraki ay"]')!;
      // Navigate to next month first
      await act(async () => nextBtn.click());
      await act(async () => {});
      const todayBtn = Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Bugün'))!;
      await act(async () => todayBtn.click());
      await act(async () => {});
      // After going to today, calendar calls listCalendar again
      // The range should now contain today (July 29, 2026)
      const lastCall = calendarApi.listCalendar.mock.calls[
        calendarApi.listCalendar.mock.calls.length - 1
      ][0] as Record<string, string>;
      const from = new Date(lastCall.from);
      const to = new Date(lastCall.to);
      const today = new Date(2026, 6, 29);
      expect(from.valueOf()).toBeLessThanOrEqual(today.valueOf());
      expect(to.valueOf()).toBeGreaterThan(today.valueOf());
    });
  });

  describe('reactive responsive behavior', () => {
    it('desktop shows event summaries, not compact count', async () => {
      resizeTo(1024);
      await render();
      expect(container.querySelector('.servora-calendar--compact')).toBeNull();
      // Event summaries should exist (manualEvent is today)
      expect(container.querySelector('.servora-calendar-event-summary')).toBeTruthy();
    });

    it('resize to 390 activates compact mode', async () => {
      resizeTo(1024);
      await render();
      expect(container.querySelector('.servora-calendar--compact')).toBeNull();
      // Resize to mobile
      resizeTo(390);
      await act(async () => {});
      expect(container.querySelector('.servora-calendar--compact')).toBeTruthy();
    });

    it('compact mode shows count instead of event summaries', async () => {
      resizeTo(390);
      await render();
      // Count badge should be visible
      expect(container.querySelector('.servora-calendar-count')).toBeTruthy();
      // Desktop event summaries should be hidden
      expect(container.querySelector('.servora-calendar-event-summary')).toBeNull();
    });

    it('keeps AntD native compact cell geometry while adding count decoration', async () => {
      resizeTo(390);
      await render();

      const calendar = container.querySelector('.servora-calendar--compact')!;
      expect(calendar.querySelector('.servora-calendar-root')).toBeTruthy();
      expect(calendar.querySelector('.servora-calendar-item')).toBeTruthy();
      expect(calendar.querySelector('.ant-picker-calendar-date')).toBeTruthy();
      expect(calendar.querySelector('.servora-calendar-cell')).toBeNull();
      expect(calendar.querySelector('.servora-calendar-count')).toBeTruthy();
    });

    it('leaves selected and today styling to AntD in compact mode', async () => {
      resizeTo(390);
      await render();

      const calendar = container.querySelector('.servora-calendar--compact')!;
      expect(calendar.querySelector('.ant-picker-cell-selected')).toBeTruthy();
      expect(calendar.querySelector('.ant-picker-calendar-date-today')).toBeTruthy();
      expect(calendar.querySelector('.servora-calendar-cell--selected')).toBeNull();
      expect(calendar.querySelector('.servora-calendar-cell--today')).toBeNull();
      expect(calendar.querySelector('.servora-calendar-date--selected')).toBeNull();
    });

    it('native compact date-cell selection updates the agenda', async () => {
      resizeTo(390);
      await render();

      const dateCell = Array.from(
        container.querySelectorAll<HTMLTableCellElement>('.ant-picker-cell-in-view'),
      ).find((cell) => cell.querySelector('.ant-picker-calendar-date-value')?.textContent?.trim() === '28');
      expect(dateCell).toBeTruthy();

      const agendaBefore = container.querySelector('.calendar-agenda-section')?.textContent ?? '';
      await act(async () => dateCell!.click());
      await act(async () => {});
      const agenda = container.querySelector('.calendar-agenda-section')?.textContent ?? '';
      expect(agenda).not.toBe(agendaBefore);
      expect(agenda).toContain('28 Temmuz');
      expect(agenda).toContain('Ürün teslimi');
    });

    it('renders a two-digit event count without replacing native compact content', async () => {
      calendarApi.listCalendar.mockResolvedValue(
        Array.from({ length: 12 }, (_, index) => ({ ...manualEvent, id: `manual-${index}` })),
      );
      resizeTo(390);
      await render();

      const count = container.querySelector('.servora-calendar-count');
      expect(count?.textContent).toBe('12');
      expect(count?.closest('.ant-picker-calendar-date-content')).toBeTruthy();
      expect(count?.closest('.ant-picker-calendar-date')?.querySelector('.ant-picker-calendar-date-value')).toBeTruthy();
    });

    it('does not render a count badge for an empty compact day set', async () => {
      calendarApi.listCalendar.mockResolvedValue([]);
      resizeTo(390);
      await render();

      const calendar = container.querySelector('.servora-calendar--compact')!;
      expect(calendar.querySelector('.ant-picker-calendar-date')).toBeTruthy();
      expect(calendar.querySelector('.servora-calendar-count')).toBeNull();
    });

    it('resize back to 1024 restores desktop mode', async () => {
      resizeTo(390);
      await render();
      expect(container.querySelector('.servora-calendar--compact')).toBeTruthy();
      // Resize back to desktop
      resizeTo(1024);
      await act(async () => {});
      expect(container.querySelector('.servora-calendar--compact')).toBeNull();
      expect(container.querySelector('.servora-calendar-event-summary')).toBeTruthy();
    });
  });

  it('opens the manual plan drawer when clicking Kişisel plan ekle', async () => {
    await render();
    const createBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Kişisel plan ekle'))!;
    expect(container.textContent).not.toContain('Yeni plan');
    await act(async () => createBtn.click());
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('Kişisel plan ekle');
  });

  it('creates a manual calendar record from the reconciled CTA without calling JobCard APIs', async () => {
    calendarApi.createManualEvent.mockResolvedValue({});
    await render();
    const createBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Kişisel plan ekle'))!;
    await act(async () => createBtn.click());
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    const title = dialog.querySelector('input[maxlength="200"]') as HTMLInputElement;
    await act(async () => {
      setReactValue(title, 'Depo sayımı');
      dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});
    expect(calendarApi.createManualEvent).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Depo sayımı',
    }));
    expect(jobsApi.patchJobCard).not.toHaveBeenCalled();
  });

  it('keeps a late manual save from closing a newly opened F36 panel', async () => {
    let finish!: () => void;
    calendarApi.createManualEvent.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({}); }));
    await render();
    const create = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Kişisel plan ekle'))!;
    await act(async () => create.click());
    const form = document.querySelector<HTMLFormElement>('form.calendar-form')!;
    await act(async () => setReactValue(form.querySelector('input[maxlength="200"]')!, 'Depo sayımı'));
    form.querySelector<HTMLButtonElement>('button[type=submit]')!.focus();
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(calendarApi.createManualEvent).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(form.querySelector('[data-saving-plan]'));
    await act(async () => form.querySelector<HTMLButtonElement>('.secondary-button')!.click());
    await act(async () => create.click());
    const next = document.querySelector<HTMLFormElement>('form.calendar-form')!;
    expect(next).not.toBe(form);
    const input = next.querySelector<HTMLInputElement>('input[maxlength="200"]')!;
    await act(async () => setReactValue(input, 'Plan B taslağı'));
    input.focus();
    const readsBeforeLateSuccess = calendarApi.listCalendar.mock.calls.length;
    calendarApi.listCalendar.mockResolvedValueOnce([{ ...manualEvent, title: 'Depo sayımı' }]);
    await act(async () => finish());
    expect(calendarApi.listCalendar.mock.calls.length).toBe(readsBeforeLateSuccess + 1);
    expect(container.querySelector('.calendar-workspace')?.textContent).toContain('Depo sayımı');
    expect(input.value).toBe('Plan B taslağı');
    expect(document.activeElement).toBe(input);
    expect(next.isConnected).toBe(true);
  });

  it('edits a General Task as a point without an end field or implicit duration', async () => {
    calendarApi.listCalendar.mockResolvedValue([generalTaskEvent]);
    calendarApi.getCalendarEvent.mockResolvedValue(generalTaskEvent);
    jobsApi.patchJobCard.mockResolvedValue({});
    await render(manager, '/calendar?event=general-task-event-1');

    const editButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Düzenle'));
    expect(editButton).toBeTruthy();
    await act(async () => editButton!.click());

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    expect(dialog.textContent).not.toContain('Bitiş');
    expect(dialog.querySelectorAll('input[type="datetime-local"]')).toHaveLength(1);

    await act(async () => {
      dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    expect(jobsApi.patchJobCard).toHaveBeenCalledWith('general-task-1', expect.objectContaining({
      expectedVersion: 2,
      scheduledAt: expect.any(String) as string,
    }));
    expect(jobsApi.patchJobCard.mock.calls[0]?.[1]).not.toHaveProperty('scheduledEndsAt');
  });

  it('keeps Product Delivery edits start-only so persisted duration remains authoritative', async () => {
    jobsApi.patchJobCard.mockResolvedValue({});
    await render(manager, '/calendar?event=job-event-1');

    const editButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Düzenle'));
    await act(async () => editButton!.click());

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    expect(dialog.querySelectorAll('input[type="datetime-local"]')).toHaveLength(1);
    await act(async () => {
      dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    expect(jobsApi.patchJobCard.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      scheduledAt: expect.any(String),
    }));
    expect(jobsApi.patchJobCard.mock.calls[0]?.[1]).not.toHaveProperty('scheduledEndsAt');
  });

  it('offers a joint slot for a customer-bound Product Delivery calendar edit', async () => {
    const customerEvent = {
      ...jobEvent,
      customer: { id: 'customer-1', name: 'Klinik' },
    };
    calendarApi.listCalendar.mockResolvedValue([customerEvent]);
    calendarApi.getCalendarEvent.mockResolvedValue(customerEvent);
    jobsApi.findAvailableSlots.mockResolvedValue({ slots: [{
      startsAt: '2026-07-29T10:00:00.000Z',
      endsAt: '2026-07-29T12:00:00.000Z',
    }] });
    await render(manager, '/calendar?event=job-event-1');
    const editButton = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Düzenle'))!;
    await act(async () => editButton.click());
    await act(async () => { vi.advanceTimersByTime(300); });
    await act(async () => { await Promise.resolve(); });

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    const slotButton = dialog.querySelector('button[data-available-slot]') as HTMLButtonElement;
    expect(slotButton).toBeTruthy();
    await act(async () => slotButton.click());
    expect(dialog.querySelectorAll('input[type="datetime-local"]')[0]).toHaveProperty(
      'value', isoInstantToLocalDateTime('2026-07-29T10:00:00.000Z'),
    );
  });

  it('deep-link selects the event', async () => {
    await render(manager, '/calendar?event=event-1');
    await act(async () => {});
    const selected = container.querySelector('.servora-operational-card--selected');
    expect(selected).toBeTruthy();
  });

  describe('manual event duration preservation', () => {
    function toLocalInputValue(date: Date) {
      const pad = (part: number) => String(part).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
        + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    async function openManualDrawer() {
      await render();
      const createBtn = Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('Kişisel plan ekle'))!;
      await act(async () => createBtn.click());
      const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
      const [startInput, endInput] = Array.from(
        dialog.querySelectorAll('input[type="datetime-local"]'),
      ) as HTMLInputElement[];
      return { dialog, startInput, endInput };
    }

    it('shifts the end when the start moves, preserving the default duration', async () => {
      const { startInput, endInput } = await openManualDrawer();
      const initialDurationMs = new Date(endInput.value).getTime()
        - new Date(startInput.value).getTime();
      expect(initialDurationMs).toBe(60 * 60_000);

      const movedStart = new Date(new Date(startInput.value).getTime() + 2 * 60 * 60_000);
      await act(async () => {
        setReactValue(startInput, toLocalInputValue(movedStart));
      });
      expect(new Date(endInput.value).getTime() - movedStart.getTime())
        .toBe(initialDurationMs);
    });

    it('preserves a user-customized duration across later start moves', async () => {
      const { startInput, endInput } = await openManualDrawer();
      const customEnd = new Date(new Date(startInput.value).getTime() + 90 * 60_000);
      await act(async () => {
        setReactValue(endInput, toLocalInputValue(customEnd));
      });
      const movedStart = new Date(new Date(startInput.value).getTime() + 2 * 60 * 60_000);
      await act(async () => {
        setReactValue(startInput, toLocalInputValue(movedStart));
      });
      expect(endInput.value).toBe(
        toLocalInputValue(new Date(movedStart.getTime() + 90 * 60_000)),
      );
    });

    it('preserves duration across midnight for cross-day intervals', async () => {
      const { startInput, endInput } = await openManualDrawer();
      const base = new Date(startInput.value);
      base.setHours(23, 30, 0, 0);
      await act(async () => {
        setReactValue(startInput, toLocalInputValue(base));
      });
      const crossDayEnd = new Date(base.getTime() + 90 * 60_000);
      await act(async () => {
        setReactValue(endInput, toLocalInputValue(crossDayEnd));
      });
      expect(crossDayEnd.getDate()).not.toBe(base.getDate());

      const movedStart = new Date(base.getTime() + 60 * 60_000);
      await act(async () => {
        setReactValue(startInput, toLocalInputValue(movedStart));
      });
      expect(new Date(endInput.value).getTime() - movedStart.getTime())
        .toBe(90 * 60_000);
    });

    it('blocks submit with a visible error when the end is not after the start', async () => {
      calendarApi.createManualEvent.mockResolvedValue({});
      const { dialog, startInput, endInput } = await openManualDrawer();
      await act(async () => {
        setReactValue(endInput, startInput.value);
        dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await act(async () => {});
      expect(dialog.textContent).toContain('Bitiş zamanı başlangıç zamanından sonra olmalıdır.');
      expect(calendarApi.createManualEvent).not.toHaveBeenCalled();
    });

    it('accepts a legitimate interval longer than 24 hours', async () => {
      calendarApi.createManualEvent.mockResolvedValue({});
      const { dialog, startInput, endInput } = await openManualDrawer();
      const longEnd = new Date(new Date(startInput.value).getTime() + 30 * 60 * 60_000);
      await act(async () => {
        setReactValue(endInput, toLocalInputValue(longEnd));
        dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await act(async () => {});
      expect(calendarApi.createManualEvent).toHaveBeenCalledWith(expect.objectContaining({
        endsAt: longEnd.toISOString(),
      }));
    });

    it('surfaces NON_WORKING_DAY verbatim and keeps the form usable (§26)', async () => {
      // The organization timezone lives on the server, so the browser cannot
      // predict the Sunday boundary. The frozen server message is surfaced
      // as-is and the drawer stays mounted and editable for a corrected pick.
      // The transport layer always raises ApiError for HTTP responses, so the
      // authoritative 400 rejection is definitive (a non-ApiError shape would
      // fail-safe to ambiguous instead).
      calendarApi.createManualEvent.mockRejectedValue(new ApiError(
        400,
        'NON_WORKING_DAY',
        'Pazar günleri planlama yapılamaz. Lütfen Cumartesi veya Pazartesi seçin.',
        false,
      ));
      const { dialog } = await openManualDrawer();
      await act(async () => {
        dialog.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await act(async () => {});
      expect(dialog.textContent)
        .toContain('Pazar günleri planlama yapılamaz. Lütfen Cumartesi veya Pazartesi seçin.');
      expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeTruthy();
      expect(dialog.querySelector('input[type="datetime-local"]')).toBeTruthy();
    });
  });

  describe('cancellation with ReasonDialog', () => {
    it('opens ReasonDialog instead of window.prompt', async () => {
      await render();
      const cancelBtns = Array.from(container.querySelectorAll('button'))
        .filter((b) => b.textContent?.includes('İptal et'));
      expect(cancelBtns.length).toBeGreaterThan(0);
      await act(async () => cancelBtns[0].click());
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const cancelDialog = Array.from(dialogs).find(
        (d) => d.textContent?.includes('Plan iptali'));
      expect(cancelDialog).toBeTruthy();
    });

    it('requires reason before confirming', async () => {
      await render();
      const cancelBtns = Array.from(container.querySelectorAll('button'))
        .filter((b) => b.textContent?.includes('İptal et'));
      await act(async () => cancelBtns[0].click());
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const cancelDialog = Array.from(dialogs).find(
        (d) => d.textContent?.includes('Plan iptali'));
      const form = cancelDialog!.querySelector('form');
      await act(async () => {
        form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      expect(calendarApi.cancelManualEvent).not.toHaveBeenCalled();
    });

    it('calls cancelManualEvent with correct payload', async () => {
      await render();
      const cancelBtns = Array.from(container.querySelectorAll('button'))
        .filter((b) => b.textContent?.includes('İptal et'));
      await act(async () => cancelBtns[0].click());
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const cancelDialog = Array.from(dialogs).find(
        (d) => d.textContent?.includes('Plan iptali'));
      const textarea = cancelDialog!.querySelector('textarea') as HTMLTextAreaElement;
      await act(async () => setReactValue(textarea, 'Artık gerekli değil'));
      const confirmBtn = Array.from(cancelDialog!.querySelectorAll('button'))
        .find((b) => b.textContent?.includes('İptal et'));
      await act(async () => confirmBtn!.click());
      await act(async () => {});
      expect(calendarApi.cancelManualEvent).toHaveBeenCalledWith('event-1', {
        clientActionId: expect.any(String) as string,
        expectedVersion: 1,
        cancelReason: expect.stringContaining('Artık gerekli değil') as string,
      });
    });
  });

  it('on cancel failure, dialog closes and error appears in card', async () => {
    // Authoritative HTTP rejections arrive as ApiError and are definitive;
    // unknown shapes fail-safe to the ambiguous retry path (covered in
    // calendar-client-retry.test.tsx).
    calendarApi.cancelManualEvent.mockRejectedValue(
      new ApiError(409, 'VERSION_CONFLICT', 'İptal başarısız', false),
    );
    await render();
    const cancelBtns = Array.from(container.querySelectorAll('button'))
      .filter((b) => b.textContent?.includes('İptal et'));
    await act(async () => cancelBtns[0].click());
    const dialogs = document.querySelectorAll('[role="dialog"]');
    const cancelDialog = Array.from(dialogs).find(
      (d) => d.textContent?.includes('Plan iptali'));
    const textarea = cancelDialog!.querySelector('textarea') as HTMLTextAreaElement;
    await act(async () => setReactValue(textarea, 'Neden'));
    const confirmBtn = Array.from(cancelDialog!.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('İptal et'));
    await act(async () => confirmBtn!.click());
    await act(async () => {});
    // Dialog should be gone
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // Error should appear in the card (EventItem)
    const eventError = container.querySelector('.form-error');
    expect(eventError).toBeTruthy();
    expect(eventError!.textContent).toContain('İptal başarısız');
  });

  it('does not use window.prompt or window.confirm', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    const confirmSpy = vi.spyOn(window, 'confirm');
    await render();
    const cancelBtns = Array.from(container.querySelectorAll('button'))
      .filter((b) => b.textContent?.includes('İptal et'));
    if (cancelBtns.length > 0) await act(async () => cancelBtns[0].click());
    expect(promptSpy).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
    confirmSpy.mockRestore();
  });

  it('names the event source in visible text, not only in colour', async () => {
    await render();
    const kinds = Array.from(container.querySelectorAll('.servora-calendar-event-kind'))
      .map((element) => element.textContent);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) {
      expect(['İş', 'Plan']).toContain(kind);
    }
    // The visible cue is inside the event button, so it is announced too.
    expect(container.querySelector('.servora-calendar-event-summary .servora-calendar-event-kind')).toBeTruthy();
    // The full source phrase stays in the accessible name for screen readers.
    expect(container.querySelector('.servora-calendar-event-summary')?.getAttribute('aria-label')).toMatch(/İş|Kişisel plan/);
  });

  describe('calendar keyboard accessibility', () => {
    it('renders each date cell as a focusable button with the date aria-label', async () => {
      await render();
      const dateButton = container.querySelector<HTMLButtonElement>('button[aria-label="2026-07-29"]');
      expect(dateButton).toBeTruthy();
      expect(dateButton!.type).toBe('button');
      await act(async () => dateButton!.focus());
      expect(document.activeElement).toBe(dateButton);
      expect(dateButton!.getAttribute('aria-pressed')).toBe('true');
    });

    it('date button activation selects the day and updates the agenda', async () => {
      await render();
      const dateButton = container.querySelector<HTMLButtonElement>('button[aria-label="2026-07-28"]')!;
      const agendaBefore = container.querySelector('.calendar-agenda-section')?.textContent ?? '';
      await act(async () => dateButton.click());
      await act(async () => {});
      const agenda = container.querySelector('.calendar-agenda-section')?.textContent ?? '';
      expect(agenda).not.toBe(agendaBefore);
      expect(agenda).toContain('28 Temmuz');
      expect(agenda).toContain('Ürün teslimi');
      expect(agenda).not.toContain('Klinik hazırlığı');
    });

    it('event summary is a button and Enter activation selects the event', async () => {
      await render();
      const eventButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button.servora-calendar-event-summary'));
      expect(eventButtons.length).toBeGreaterThan(0);
      const first = eventButtons[0]!;
      expect(first.type).toBe('button');
      await act(async () => first.focus());
      expect(document.activeElement).toBe(first);
      calendarApi.getCalendarEvent.mockClear();
      await act(async () => first.click());
      await act(async () => { await Promise.resolve(); });
      await act(async () => { await Promise.resolve(); });
      expect(calendarApi.getCalendarEvent).toHaveBeenCalledWith(first.getAttribute('data-event-id'));
      const selected = container.querySelector('.servora-operational-card--selected');
      expect(selected).toBeTruthy();
    });

    it('keeps native date cells and event counts available in compact/mobile mode', async () => {
      resizeTo(390);
      await render();
      expect(container.querySelector('.servora-calendar--compact')).toBeTruthy();
      expect(container.querySelector('.ant-picker-calendar-date')).toBeTruthy();
      expect(container.querySelector('.ant-picker-cell-selected')).toBeTruthy();
      expect(container.querySelector('.servora-calendar-count')).toBeTruthy();
    });
  });

  it('seeds new personal plan inputs from selectedDate when another day is chosen, and keeps rounded now for today', async () => {
    await render();
    const otherDayBtn = container.querySelector<HTMLButtonElement>('button[aria-label="2026-07-28"]')!;
    await act(async () => otherDayBtn.click());
    await act(async () => {});

    const createBtn = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Kişisel plan ekle'))!;
    await act(async () => createBtn.click());

    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    const [startInput, endInput] = Array.from(
      dialog.querySelectorAll('input[type="datetime-local"]'),
    ) as HTMLInputElement[];
    expect(startInput.value).toBe('2026-07-28T09:00');
    expect(endInput.value).toBe('2026-07-28T10:00');
    expect(new Date(endInput.value).getTime() - new Date(startInput.value).getTime()).toBe(60 * 60_000);

    const cancelBtn = Array.from(dialog.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Vazgeç'))!;
    await act(async () => cancelBtn.click());

    const todayBtn = container.querySelector<HTMLButtonElement>('button[aria-label="2026-07-29"]')!;
    await act(async () => todayBtn.click());
    await act(async () => createBtn.click());

    const todayDialog = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    const [todayStart, todayEnd] = Array.from(
      todayDialog.querySelectorAll('input[type="datetime-local"]'),
    ) as HTMLInputElement[];
    expect(todayStart.value).toBe('2026-07-29T10:00');
    expect(todayEnd.value).toBe('2026-07-29T11:00');
  });

  it('formats agenda and follow-up context timestamps with minute precision (no seconds)', async () => {
    const followUpJob = {
      ...jobEvent,
      id: 'job-follow-up-1',
      startsAt: '2026-07-29T09:00:00.000Z',
      endsAt: '2026-07-29T10:30:00.000Z',
      followUpContext: {
        sourceJobId: 'source-1',
        sourceJobPath: '/jobs/source-1',
        sourcePlannedAt: '2026-07-22T09:00:00.000Z',
        sourceOccurredAt: '2026-07-22T09:15:00.000Z',
        sourceCompletedAt: '2026-07-22T10:45:00.000Z',
      },
    };
    calendarApi.listCalendar.mockResolvedValue([manualEvent, followUpJob]);
    await render();

    const timeEls = Array.from(container.querySelectorAll('.calendar-event-time'));
    expect(timeEls.length).toBeGreaterThan(0);
    for (const el of timeEls) {
      expect(el.textContent).toMatch(/\d{2}:\d{2}/);
      expect(el.textContent).not.toMatch(/:\d{2}:\d{2}/);
    }

    const followUpTimes = Array.from(container.querySelectorAll('.calendar-follow-up-context dd'));
    expect(followUpTimes).toHaveLength(3);
    for (const dd of followUpTimes) {
      expect(dd.textContent).toMatch(/\d{2}:\d{2}/);
      expect(dd.textContent).not.toMatch(/:\d{2}:\d{2}/);
    }
  });

  it('opens PastStartAcknowledgementDrawer on JOB 409 PAST_START_ACKNOWLEDGEMENT_REQUIRED, keeps open on retry error, and closes both drawers on success', async () => {
    jobsApi.patchJobCard
      .mockRejectedValueOnce(new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç geçmişte.', false))
      .mockRejectedValueOnce(new ApiError(409, 'ASSIGNMENT_WINDOW_TOO_SHORT', 'Pencere kısa.', false))
      .mockResolvedValueOnce({
        id: 'job-1',
        version: 3,
        assignedTo: 'staff-1',
        title: 'Ürün teslimi',
        assignee: { id: 'staff-1', name: 'Ayşe Personel' },
        assignmentTransitionId: null,
      });

    await render(manager, '/calendar?event=job-event-1');
    const editButton = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Düzenle'))!;
    await act(async () => editButton.click());

    const outerForm = document.querySelector('form.calendar-form') as HTMLFormElement;
    await act(async () => {
      outerForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    const ackForm = document.querySelector('[data-past-start-acknowledgement="true"]') as HTMLFormElement;
    expect(ackForm).toBeTruthy();
    // Outer form remains mounted as a sibling drawer
    expect(document.querySelector('form.calendar-form')).toBeTruthy();

    const codeSelect = ackForm.querySelector('#past-start-ack-code') as HTMLSelectElement;
    const textArea = ackForm.querySelector('#past-start-ack-text') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(codeSelect, 'CUSTOMER_WAITING');
      codeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      setReactValue(textArea, 'Müşteri geç saati onayladı.');
    });

    await act(async () => {
      ackForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    expect(jobsApi.patchJobCard).toHaveBeenCalledTimes(2);
    expect(jobsApi.patchJobCard.mock.calls[1]?.[1]).toEqual(expect.objectContaining({
      expectedVersion: 2,
      assignedTo: 'staff-1',
      scheduledAt: expect.any(String),
      pastStartAcknowledgement: {
        code: 'CUSTOMER_WAITING',
        text: 'Müşteri geç saati onayladı.',
      },
    }));

    // Retry failed: acknowledgement drawer stays open and surfaces the error
    const stillOpenAck = document.querySelector('[data-past-start-acknowledgement="true"]') as HTMLFormElement;
    expect(stillOpenAck).toBeTruthy();
    expect(stillOpenAck.querySelector('[role="alert"]')?.textContent).toContain('Planlanan zaman aralığı atama için çok kısa');

    const listCallsBefore = calendarApi.listCalendar.mock.calls.length;

    // Second confirm succeeds: both drawers close and calendar refreshes
    await act(async () => {
      stillOpenAck.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    expect(jobsApi.patchJobCard).toHaveBeenCalledTimes(3);
    expect(document.querySelector('[data-past-start-acknowledgement="true"]')).toBeNull();
    expect(document.querySelector('form.calendar-form')).toBeNull();
    expect(calendarApi.listCalendar).toHaveBeenCalledTimes(listCallsBefore + 1);
  });

  it('closes only PastStartAcknowledgementDrawer on Escape while keeping EventForm drawer open', async () => {
    jobsApi.patchJobCard.mockRejectedValueOnce(
      new ApiError(409, 'PAST_START_ACKNOWLEDGEMENT_REQUIRED', 'Başlangıç geçmişte.', false),
    );

    await render(manager, '/calendar?event=job-event-1');
    const editButton = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Düzenle'))!;
    await act(async () => editButton.click());

    const outerForm = document.querySelector('form.calendar-form') as HTMLFormElement;
    await act(async () => {
      outerForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    const ackForm = document.querySelector('[data-past-start-acknowledgement="true"]')!;
    const ackPanel = ackForm.closest('[role="dialog"]')!;
    await act(async () => {
      ackPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await act(async () => {});

    expect(document.querySelector('[data-past-start-acknowledgement="true"]')).toBeNull();
    expect(document.querySelector('form.calendar-form')).toBeTruthy();
  });
});

describe('CalendarPage notification reconciliation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    calendarApi.listCalendar.mockResolvedValue([manualEvent, jobEvent]);
    calendarApi.listCalendarAssignees.mockResolvedValue([
      { id: 'staff-1', name: 'Ayşe Personel' },
    ]);
    calendarApi.getCalendarEvent.mockImplementation(async (id: string) =>
      id === 'job-event-1' ? jobEvent : manualEvent);
    notificationsApi.markNotificationsReadByEntity.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  function Harness() {
    const navigate = useNavigate();
    return (
      <>
        <button data-testid="go-event-2" onClick={() => navigate('/calendar?event=job-event-1')} />
        <CalendarPage user={manager} />
      </>
    );
  }

  async function renderPath(path: string) {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Harness />
        </MemoryRouter>,
      );
    });
    await act(async () => {});
  }

  it('reconciles notifications after the deep-linked event resolves', async () => {
    await renderPath('/calendar?event=event-1');
    expect(notificationsApi.markNotificationsReadByEntity).toHaveBeenCalledTimes(1);
    expect(notificationsApi.markNotificationsReadByEntity).toHaveBeenCalledWith(
      'calendar-event', 'event-1',
    );
  });

  it('does not reconcile when event resolution fails', async () => {
    calendarApi.getCalendarEvent.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Bulunamadı.', false));
    await renderPath('/calendar?event=missing-event');
    expect(notificationsApi.markNotificationsReadByEntity).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Takvim');
  });

  it('stale event resolution cannot reconcile after a rapid switch', async () => {
    let resolveFirst!: (value: typeof manualEvent) => void;
    let resolveSecond!: (value: typeof jobEvent) => void;
    calendarApi.getCalendarEvent.mockImplementation((id: string) => id === 'event-1'
      ? new Promise((resolve) => { resolveFirst = resolve; })
      : new Promise((resolve) => { resolveSecond = resolve; }));
    await renderPath('/calendar?event=event-1');
    const go = container.querySelector<HTMLButtonElement>('[data-testid="go-event-2"]')!;
    await act(async () => { go.click(); });
    await act(async () => { resolveSecond(jobEvent); });
    await act(async () => {});
    await act(async () => { resolveFirst(manualEvent); });
    await act(async () => {});
    expect(notificationsApi.markNotificationsReadByEntity).toHaveBeenCalledTimes(1);
    expect(notificationsApi.markNotificationsReadByEntity).toHaveBeenCalledWith(
      'calendar-event', 'job-event-1',
    );
  });
});

describe('CalendarPage RESCUE-004/A staffReservationReleased presentation', () => {
  let container: HTMLDivElement;
  let root: Root;

  const releasedJobEvent = {
    ...jobEvent,
    id: 'job-released-1',
    title: 'Anadolu Dental ürün teslimi',
    startsAt: '2026-07-29T11:00:00.000Z',
    endsAt: '2026-07-29T12:00:00.000Z',
    jobStatus: 'NEW',
    staffReservationReleased: true,
  };

  const reservedJobEvent = {
    ...jobEvent,
    id: 'job-reserved-1',
    title: 'Ege Dental ürün teslimi',
    startsAt: '2026-07-29T13:00:00.000Z',
    endsAt: '2026-07-29T14:00:00.000Z',
    jobStatus: 'NEW',
    staffReservationReleased: false,
  };

  const legacyPastNewJobEvent = {
    ...jobEvent,
    id: 'job-legacy-past-1',
    title: 'Eski sunucu yanıtı ziyareti',
    startsAt: '2026-07-28T07:00:00.000Z',
    endsAt: '2026-07-28T08:00:00.000Z',
    jobStatus: 'NEW',
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TEST_TODAY);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    calendarApi.listCalendar.mockResolvedValue([
      releasedJobEvent,
      reservedJobEvent,
      legacyPastNewJobEvent,
      manualEvent,
    ]);
    calendarApi.listCalendarAssignees.mockResolvedValue([
      { id: 'staff-1', name: 'Ayşe Personel' },
      { id: 'staff-2', name: 'Bora Personel' },
    ]);
    calendarApi.getCalendarEvent.mockResolvedValue(releasedJobEvent);
    jobsApi.findAvailableSlots.mockResolvedValue({ slots: [] });
    jobsApi.patchJobCard.mockResolvedValue({
      id: 'job-1',
      version: 3,
      assignedTo: 'staff-1',
      title: releasedJobEvent.title,
      assignee: { id: 'staff-1', name: 'Ayşe Personel' },
      assignmentTransitionId: null,
    });
    resizeTo(1024);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  async function render(user: CurrentUser = manager, path = '/calendar') {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={[path]}><CalendarPage user={user} /></MemoryRouter>);
    });
    await act(async () => {});
  }

  it('distinguishes released JOB events on desktop while keeping reserved, legacy and manual events unchanged', async () => {
    await render();

    const releasedChip = container.querySelector<HTMLButtonElement>('button[data-event-id="job-released-1"]');
    expect(releasedChip).toBeTruthy();
    expect(releasedChip!.className).toContain('servora-calendar-event-summary--released');
    expect(releasedChip!.getAttribute('data-reservation-released')).toBe('true');
    expect(releasedChip!.getAttribute('aria-label')).toContain('İş · Müdahale gerekiyor');
    expect(releasedChip!.querySelector('.servora-calendar-event-status')?.textContent).toContain('Müdahale');
    expect(releasedChip!.querySelector('.servora-calendar-event-status svg[aria-hidden="true"]')).toBeTruthy();

    for (const id of ['job-reserved-1', 'job-legacy-past-1', 'event-1']) {
      const chip = container.querySelector<HTMLButtonElement>(`button[data-event-id="${id}"]`);
      expect(chip).toBeTruthy();
      expect(chip!.className).not.toContain('servora-calendar-event-summary--released');
      expect(chip!.hasAttribute('data-reservation-released')).toBe(false);
      expect(chip!.querySelector('.servora-calendar-event-status')).toBeNull();
      expect(chip!.getAttribute('aria-label')).not.toContain('Müdahale');
    }

    const cards = Array.from(container.querySelectorAll('.calendar-event-card'));
    expect(cards).toHaveLength(3);
    const releasedCard = cards.find((card) => card.textContent?.includes('Anadolu Dental ürün teslimi'))!;
    expect(releasedCard.className).toContain('calendar-event-card--released');
    expect(releasedCard.textContent).toContain('Ayşe Personel');
    expect(releasedCard.textContent).toContain('Müdahale gerekiyor');
    expect(releasedCard.textContent).toContain('personel kapasitesi serbesttir');
    expect(releasedCard.querySelector('.calendar-released-badge svg[aria-hidden="true"]')).toBeTruthy();
    expect(releasedCard.querySelector('a[href="/jobs/job-1"]')?.textContent).toBe('İşi aç');

    const nonReleasedCards = cards.filter((card) => card !== releasedCard);
    for (const card of nonReleasedCards) {
      expect(card.className).not.toContain('calendar-event-card--released');
      expect(card.querySelector('.calendar-released-badge')).toBeNull();
      expect(card.querySelector('.calendar-event-released-note')).toBeNull();
    }

    const prevDayButton = container.querySelector<HTMLButtonElement>('button[aria-label="2026-07-28"]')!;
    await act(async () => prevDayButton.click());
    await act(async () => {});
    const legacyCard = container.querySelector('.calendar-event-card')!;
    expect(legacyCard.textContent).toContain('Eski sunucu yanıtı ziyareti');
    expect(legacyCard.className).not.toContain('calendar-event-card--released');
    expect(legacyCard.querySelector('.calendar-released-badge')).toBeNull();
  });

  it('keeps released intervention status visible when selected and in the edit drawer without blocking saves', async () => {
    await render(manager, '/calendar?event=job-released-1');

    const selectedArticle = container.querySelector('article[aria-current="true"]')!;
    expect(selectedArticle).toBeTruthy();
    expect(selectedArticle.querySelector('.servora-operational-card--selected')).toBeTruthy();
    expect(selectedArticle.querySelector('.calendar-released-badge')?.textContent).toContain('Müdahale gerekiyor');

    const editBtn = Array.from(selectedArticle.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Düzenle')!;
    await act(async () => editBtn.click());

    const drawer = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    const notice = drawer.querySelector('.calendar-form-released-notice');
    expect(notice).toBeTruthy();
    expect(notice!.textContent).toContain('personel kapasitesi serbesttir');
    expect(notice!.querySelector('svg[aria-hidden="true"]')).toBeTruthy();

    await act(async () => {
      drawer.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});
    expect(jobsApi.patchJobCard).toHaveBeenCalledTimes(1);
  });

  it('clears released intervention notice after a window-on same-assignee schedule save refreshes calendar', async () => {
    const reacquiredJobEvent = {
      ...releasedJobEvent,
      version: 3,
      startsAt: '2026-07-29T14:00:00.000Z',
      endsAt: '2026-07-29T15:00:00.000Z',
      staffReservationReleased: false,
    };
    let currentReleasedEvent = releasedJobEvent;
    calendarApi.listCalendar.mockImplementation(async () => [
      currentReleasedEvent,
      reservedJobEvent,
      manualEvent,
    ]);
    jobsApi.patchJobCard.mockImplementationOnce(async () => {
      currentReleasedEvent = reacquiredJobEvent;
      return {
        id: 'job-1',
        version: 3,
        assignedTo: 'staff-1',
        title: releasedJobEvent.title,
        assignee: { id: 'staff-1', name: 'Ayşe Personel' },
        assignmentTransitionId: null,
      };
    });

    await render(manager, '/calendar?event=job-released-1');

    const releasedCardBefore = Array.from(container.querySelectorAll('.calendar-event-card'))
      .find((card) => card.textContent?.includes('Anadolu Dental ürün teslimi'))!;
    expect(releasedCardBefore.className).toContain('calendar-event-card--released');
    expect(releasedCardBefore.querySelector('.calendar-released-badge')).toBeTruthy();

    const editBtnBefore = Array.from(releasedCardBefore.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Düzenle')!;
    await act(async () => editBtnBefore.click());

    const drawer = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    expect(drawer.querySelector('.calendar-form-released-notice')).toBeTruthy();
    const startInput = drawer.querySelector<HTMLInputElement>('#calendar-event-starts-at')!;
    await act(async () => {
      setReactValue(startInput, isoInstantToLocalDateTime(reacquiredJobEvent.startsAt));
    });
    await act(async () => {
      drawer.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => {});

    expect(jobsApi.patchJobCard).toHaveBeenCalledTimes(1);
    const updatedCard = Array.from(container.querySelectorAll('.calendar-event-card'))
      .find((card) => card.textContent?.includes('Anadolu Dental ürün teslimi'))!;
    expect(updatedCard.className).not.toContain('calendar-event-card--released');
    expect(updatedCard.querySelector('.calendar-released-badge')).toBeNull();
    expect(updatedCard.querySelector('.calendar-event-released-note')).toBeNull();
    const updatedChip = container.querySelector<HTMLButtonElement>('button[data-event-id="job-released-1"]')!;
    expect(updatedChip.className).not.toContain('servora-calendar-event-summary--released');
    expect(updatedChip.hasAttribute('data-reservation-released')).toBe(false);

    const editBtnAfter = Array.from(updatedCard.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Düzenle')!;
    await act(async () => editBtnAfter.click());
    const reopenedDrawer = document.querySelector('[role="dialog"][aria-modal="true"]')!;
    expect(reopenedDrawer.querySelector('.calendar-form-released-notice')).toBeNull();
    expect(reopenedDrawer.querySelector<HTMLInputElement>('#calendar-event-starts-at')?.value)
      .toBe(isoInstantToLocalDateTime(reacquiredJobEvent.startsAt));
  });

  it('renders mobile compact attention cell semantics and agenda intervention details at 390px', async () => {
    resizeTo(390);
    await render();

    const compactCount = container.querySelector('.servora-calendar-count--attention');
    expect(compactCount).toBeTruthy();
    expect(compactCount!.textContent).toBe('3');
    expect(compactCount!.getAttribute('data-has-released')).toBe('true');
    expect(compactCount!.getAttribute('aria-label')).toContain('1 müdahale gerekiyor');

    const agendaBadge = container.querySelector('.calendar-agenda-section .calendar-released-badge');
    expect(agendaBadge).toBeTruthy();
    expect(agendaBadge!.textContent).toContain('Müdahale gerekiyor');
    expect(agendaBadge!.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  });
});
