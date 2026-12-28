/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChangeRequestSection } from '../src/jobs/ChangeRequests';
import { formatScheduledSlotRange } from '../src/jobs/assignment-transfer-helpers';
import type { JobCard } from '../src/jobs/jobs-api';
import type { CurrentUser } from '../src/services/api';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staff: CurrentUser = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe', email: 'a@x', role: 'STAFF',
  mustChangePassword: false, isActive: true, version: 1,
};

const job = {
  id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'ACCEPTED', version: 4,
  title: 'Klinik teslimi', description: null, customerId: 'c1', contactId: null, assignedTo: 'staff-1',
  createdBy: 'manager-1', priority: 'normal', dueDate: null,
  scheduledAt: '2026-11-20T11:00:00.000Z',
  engagementKind: null, invalidatedAt: null, invalidatedBy: null, invalidationReasonCode: null,
  assignee: { id: 'staff-1', name: 'Ayşe' }, customer: { id: 'c1', name: 'Klinik' },
  contact: null,
  workflowContext: { ...workflowContext, allowedActions: ['REQUEST_CHANGE'] },
  followUpContext: null, followUpProposal: null,
  submitLocationComparison: null,
  earlyStartAuthorization: null,
  changeRequest: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
} as JobCard;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

function selectValue(element: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

async function settle() {
  await act(async () => {
    // Response.json() resolves through the stream machinery, so let the event
    // loop turn before asserting on the settled mutation state.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('StaffChangeRequestAction', () => {
  let root: Root; let container: HTMLDivElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function render(target: JobCard, onSubmitted = vi.fn()) {
    await act(async () => root.render(
      <ChangeRequestSection job={target} user={staff} onChanged={onSubmitted} />,
    ));
  }

  function button(text: string) {
    return Array.from(container.querySelectorAll('button'))
      .find((candidate) => candidate.textContent === text);
  }

  function drawer() {
    return container.querySelector('[data-servora-form-drawer="true"]') as HTMLElement | null;
  }

  async function openDrawer(target: JobCard = job, onSubmitted = vi.fn()) {
    await render(target, onSubmitted);
    await act(async () => button('Yöneticiye öneri gönder')!.click());
    return container.querySelector('form.change-request-form') as HTMLFormElement;
  }

  function control<T extends Element>(selector: string) {
    return container.querySelector(selector) as T;
  }

  it('offers the action only when the server allows REQUEST_CHANGE', async () => {
    await render(job);
    expect(button('Yöneticiye öneri gönder')).toBeDefined();

    await render({ ...job, workflowContext: { ...job.workflowContext, allowedActions: ['VIEW_NOTES'] } });
    expect(container.textContent).toBe('');
  });

  it('opens the approved drawer with job context, reason select and a mandatory explanation', async () => {
    await openDrawer();

    const panel = drawer();
    expect(panel).not.toBeNull();
    expect(panel?.querySelector('h2')?.textContent).toBe('Yöneticiye öneri');
    expect(panel?.querySelector('#change-request-reason')).not.toBeNull();
    expect(panel?.querySelector('#change-request-text')?.getAttribute('required')).not.toBeNull();
    expect(panel?.textContent).toContain('Öneri nedeni');
    expect(panel?.textContent).toContain('Yöneticiye açıklama');
    expect(panel?.textContent).toContain('Neden seçin');
    expect(panel?.textContent).toContain('Müşteri erteledi');
    expect(panel?.querySelectorAll('.field-required-tag')).toHaveLength(2);
    const actions = panel?.querySelector('form.change-request-form .review-buttons');
    expect(actions?.classList.contains('review-buttons--dom-order')).toBe(true);
    const buttons = Array.from(actions?.querySelectorAll('button') ?? []);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Öneriyi gönder']);
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[1]?.classList.contains('primary-button')).toBe(true);
  });

  it('shows the job title and, only when planned, the schedule line', async () => {
    await openDrawer();
    const context = control<HTMLElement>('[data-change-request-context="true"]');
    expect(context.querySelector('strong')?.textContent).toBe('Klinik teslimi');
    const schedule = context.querySelector('[data-change-request-schedule="true"]');
    expect(schedule?.textContent).toMatch(/\d{1,2}:\d{2}/);
    expect(schedule?.textContent).not.toContain('–');
  });

  it('adds the planned end time via the shared slot range helper, including midnight-crossing end dates', async () => {
    const sameDayStart = '2026-11-20T11:00:00.000Z';
    const sameDayEnd = '2026-11-20T12:30:00.000Z';
    await openDrawer({
      ...job,
      scheduledAt: sameDayStart,
      scheduledEndsAt: sameDayEnd,
    });
    const sameDaySchedule = control<HTMLElement>('[data-change-request-schedule="true"]');
    expect(sameDaySchedule.textContent).toBe(formatScheduledSlotRange(sameDayStart, sameDayEnd));

    // Close and reopen with a schedule that crosses local midnight (using local ISO construction)
    await act(async () => button('Vazgeç')!.click());
    const overnightStart = new Date(2026, 11, 13, 23, 30, 0).toISOString();
    const overnightEnd = new Date(2026, 11, 14, 1, 30, 0).toISOString();
    await openDrawer({
      ...job,
      scheduledAt: overnightStart,
      scheduledEndsAt: overnightEnd,
    });
    const overnightSchedule = control<HTMLElement>('[data-change-request-schedule="true"]');
    expect(overnightSchedule.textContent).toBe(formatScheduledSlotRange(overnightStart, overnightEnd));
    expect(overnightSchedule.textContent).toContain('13 Ara');
    expect(overnightSchedule.textContent).toContain('14 Ara');
  });

  it('never fabricates a schedule line when the job has no planned start', async () => {
    await openDrawer({ ...job, scheduledAt: null, scheduledEndsAt: null });
    expect(container.querySelector('[data-change-request-context="true"]')).not.toBeNull();
    expect(container.querySelector('[data-change-request-schedule="true"]')).toBeNull();
    expect(container.textContent).not.toContain('00:00');
  });

  it('updates the per-reason hint without clearing the typed explanation', async () => {
    const form = await openDrawer();
    const help = control<HTMLElement>('#change-request-text-help');
    expect(help.textContent).toContain('Durumu kısaca açıklayın.');
    expect(help.textContent).toContain('En fazla 2.000 karakter.');

    const text = control<HTMLTextAreaElement>('#change-request-text');
    await act(async () => setNativeValue(text, 'Klinik kapalı.'));
    await act(async () => selectValue(control<HTMLSelectElement>('#change-request-reason'), 'CUSTOMER_POSTPONED'));

    expect(help.textContent).toContain('Varsa müşterinin istediği tarihi yazın.');
    expect(help.textContent).toContain('En fazla 2.000 karakter.');
    expect(text.value).toBe('Klinik kapalı.');

    await act(async () => selectValue(control<HTMLSelectElement>('#change-request-reason'), 'OTHER'));
    expect(help.textContent).toContain('Ne olduğunu ve önerinizi yazın.');
    expect(text.value).toBe('Klinik kapalı.');
    expect(form.querySelector('#change-request-text')).toBe(text);
  });

  it('states the consequence once, calmly, above the action buttons', async () => {
    await openDrawer();
    const preview = control<HTMLElement>('.change-request-preview');
    expect(preview.textContent).toContain('Gönderdikten sonra');
    expect(preview.textContent).toContain(
      'Yöneticiniz önerinizi inceler. İşin durumu ve varsa planı kendiliğinden değişmez.',
    );
    expect(preview.nextElementSibling?.className).toContain('review-buttons');
  });

  it('refuses to submit without a reason, then without an explanation', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const form = await openDrawer();

    await act(async () => form.requestSubmit());
    expect(container.textContent).toContain('Bir neden seçin.');
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => selectValue(
      control<HTMLSelectElement>('#change-request-reason'),
      'CUSTOMER_POSTPONED',
    ));
    await act(async () => form.requestSubmit());
    expect(container.textContent).toContain('Öneriyi açıklayan metin zorunludur.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('marks only the reason field invalid and keeps the explanation valid', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const form = await openDrawer();
    const text = control<HTMLTextAreaElement>('#change-request-text');
    await act(async () => setNativeValue(text, 'Klinik kapalı.'));

    await act(async () => form.requestSubmit());

    const reason = control<HTMLSelectElement>('#change-request-reason');
    expect(reason.getAttribute('aria-invalid')).toBe('true');
    expect(reason.getAttribute('aria-describedby')).toBe('change-request-reason-error');
    expect(control<HTMLElement>('#change-request-reason-error').textContent).toBe('Bir neden seçin.');
    expect(text.getAttribute('aria-invalid')).toBeNull();
    expect(text.getAttribute('aria-describedby')).toBe('change-request-text-help');
    expect(container.querySelector('#change-request-text-error')).toBeNull();
    expect(text.value).toBe('Klinik kapalı.');
    expect(document.activeElement).toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => selectValue(reason, 'CUSTOMER_POSTPONED'));
    expect(reason.getAttribute('aria-invalid')).toBeNull();
    expect(reason.getAttribute('aria-describedby')).toBeNull();
    expect(container.querySelector('#change-request-reason-error')).toBeNull();
    expect(text.getAttribute('aria-invalid')).toBeNull();
    expect(text.value).toBe('Klinik kapalı.');
  });

  it('marks only the explanation field invalid and focuses it', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const form = await openDrawer();
    const reason = control<HTMLSelectElement>('#change-request-reason');
    await act(async () => selectValue(reason, 'CUSTOMER_POSTPONED'));

    await act(async () => form.requestSubmit());

    const text = control<HTMLTextAreaElement>('#change-request-text');
    expect(text.getAttribute('aria-invalid')).toBe('true');
    expect(text.getAttribute('aria-describedby'))
      .toBe('change-request-text-help change-request-text-error');
    expect(control<HTMLElement>('#change-request-text-error').textContent)
      .toBe('Öneriyi açıklayan metin zorunludur.');
    expect(reason.getAttribute('aria-invalid')).toBeNull();
    expect(reason.getAttribute('aria-describedby')).toBeNull();
    expect(container.querySelector('#change-request-reason-error')).toBeNull();
    expect(document.activeElement).toBe(text);
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => setNativeValue(text, 'Klinik hekimi yarın sabah istedi.'));
    expect(text.getAttribute('aria-invalid')).toBeNull();
    expect(text.getAttribute('aria-describedby')).toBe('change-request-text-help');
    expect(container.querySelector('#change-request-text-error')).toBeNull();
    expect(text.value).toBe('Klinik hekimi yarın sabah istedi.');
  });

  it('posts the exact body and shows the waiting status line with the reason', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({
      jobCardId: 'job-1', changeRequestId: 'request-1', requestedAt: '2026-11-20T09:15:00.000Z',
    }, 201));
    vi.stubGlobal('fetch', fetchMock);
    const onSubmitted = vi.fn();
    const form = await openDrawer(job, onSubmitted);
    await act(async () => selectValue(
      control<HTMLSelectElement>('#change-request-reason'),
      'CUSTOMER_POSTPONED',
    ));
    await act(async () => setNativeValue(
      control<HTMLTextAreaElement>('#change-request-text'),
      '  Müşteri kliniği bugün kapalı.  ',
    ));
    await act(async () => form.requestSubmit());
    await settle();
    await settle();

    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/job-1/change-requests', expect.objectContaining({
      method: 'POST',
    }));
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(body).toMatchObject({
      reasonCode: 'CUSTOMER_POSTPONED',
      reasonText: 'Müşteri kliniği bugün kapalı.',
    });
    expect(typeof body.clientActionId).toBe('string');
    expect(onSubmitted).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Öneriniz yöneticide: Müşteri erteledi');
    expect(button('Yöneticiye öneri gönder')).toBeUndefined();
  });

  it('keeps the dialog open and reports the server error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      error: 'Bu iş için açık bir öneri zaten var.', code: 'CHANGE_REQUEST_ALREADY_OPEN',
    }, 409)));
    const form = await openDrawer();
    await act(async () => selectValue(
      control<HTMLSelectElement>('#change-request-reason'),
      'OTHER',
    ));
    await act(async () => setNativeValue(
      control<HTMLTextAreaElement>('#change-request-text'),
      'Klinik kapalı.',
    ));
    await act(async () => form.requestSubmit());
    await settle();

    expect(drawer()).not.toBeNull();
    expect(container.textContent).toContain('Bu iş için açık bir öneri zaten var.');
    // The server error stays at form level; no field is blamed.
    expect(control<HTMLSelectElement>('#change-request-reason').getAttribute('aria-invalid')).toBeNull();
    expect(control<HTMLTextAreaElement>('#change-request-text').getAttribute('aria-invalid')).toBeNull();
  });

  it('omits schedule gracefully on empty or unparseable timestamps and validates max-length, simultaneous errors, and dismiss reset', async () => {
    const form = await openDrawer({ ...job, scheduledAt: 'not-a-date', scheduledEndsAt: 'bad-end' });
    expect(drawer()?.querySelector('[data-change-request-schedule="true"]')).toBeNull();

    // Simultaneous empty reason + empty explanation: both show errors, focus goes to first invalid (#change-request-reason)
    await act(async () => form.requestSubmit());
    const reason = control<HTMLSelectElement>('#change-request-reason');
    const text = control<HTMLTextAreaElement>('#change-request-text');
    expect(container.querySelector('#change-request-reason-error')?.textContent).toBe('Bir neden seçin.');
    expect(container.querySelector('#change-request-text-error')?.textContent).toBe('Öneriyi açıklayan metin zorunludur.');
    expect(document.activeElement).toBe(reason);

    // Over 2,000 code points fails text validation and focuses #change-request-text
    await act(async () => selectValue(reason, 'OTHER'));
    await act(async () => setNativeValue(text, 'a'.repeat(2001)));
    await act(async () => form.requestSubmit());
    expect(container.querySelector('#change-request-text-error')?.textContent).toBe('Açıklama 2.000 karakteri geçemez.');
    expect(document.activeElement).toBe(text);

    // Dismissing via Vazgeç resets draft and errors on reopen
    await act(async () => button('Vazgeç')!.click());
    expect(drawer()).toBeNull();
    await act(async () => button('Yöneticiye öneri gönder')!.click());
    expect(control<HTMLSelectElement>('#change-request-reason').value).toBe('');
    expect(control<HTMLTextAreaElement>('#change-request-text').value).toBe('');
    expect(container.querySelector('#change-request-reason-error')).toBeNull();
    expect(container.querySelector('#change-request-text-error')).toBeNull();
  });

  it('shows the canonical open request instead of the action', async () => {
    await render({
      ...job,
      changeRequest: {
        id: 'request-1',
        reasonCode: 'MISSING_STOCK_OR_EQUIPMENT',
        reasonText: 'Eldiven stoğu yok.',
        requestedAt: '2026-11-20T09:15:00.000Z',
        requestedBy: { id: 'staff-1', name: 'Ayşe' },
      },
      workflowContext: { ...job.workflowContext, allowedActions: ['VIEW_NOTES'] },
    });
    expect(container.textContent).toContain('Öneriniz yöneticide: Stok veya ekipman eksik');
    expect(button('Yöneticiye öneri gönder')).toBeUndefined();
  });

  async function loseResponse(onRefresh: () => Promise<boolean>) {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('lost'));
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => root.render(<ChangeRequestSection job={job} user={staff} onRefresh={onRefresh} />));
    await act(async () => button('Yöneticiye öneri gönder')!.click());
    await act(async () => {
      selectValue(control('#change-request-reason'), 'CUSTOMER_POSTPONED');
      setNativeValue(control('#change-request-text'), '  Yeni tarih  ');
    });
    await act(async () => {
      const form = control<HTMLFormElement>('form.change-request-form');
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(drawer()?.textContent).toContain('Öneriniz ulaşmış olabilir');
    return fetchMock;
  }

  it('retains the same attempt after close and failed read, with no automatic post', async () => {
    const read = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const post = await loseResponse(read);
    await act(async () => button('Kapat')!.click());
    await act(async () => button('Önerinin durumunu kontrol et')!.click());
    await act(async () => button('Durumu kontrol et')!.click());
    expect(button('Aynı öneriyi tekrar dene')).toBeUndefined();
    await act(async () => button('Tekrar kontrol et')!.click());
    expect(post).toHaveBeenCalledTimes(1);
    post.mockResolvedValueOnce(json({ jobCardId: 'job-1', changeRequestId: 'req', requestedAt: '2026-11-20T09:15:00.000Z' }, 201));
    await act(async () => button('Aynı öneriyi tekrar dene')!.click());
    await settle();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].body).toEqual(post.mock.calls[0][1].body);
  });

  it('does not replay against another version, open proposal or assignee', async () => {
    const post = await loseResponse(async () => true);
    await act(async () => button('Durumu kontrol et')!.click());
    expect(button('Aynı öneriyi tekrar dene')).toBeDefined();
    await render({ ...job, version: 5 });
    expect(button('Aynı öneriyi tekrar dene')).toBeUndefined();
    await render({ ...job, changeRequest: { reasonCode: 'OTHER' } as JobCard['changeRequest'] });
    expect(button('Açık öneriyi gör')).toBeDefined();
    expect(container.textContent).not.toContain('Öneriniz iletildi');
    await act(async () => button('Açık öneriyi gör')!.click());
    expect(document.activeElement).toBe(container.querySelector('[data-change-request-status="open"]'));
    await render({ ...job, assignedTo: 'another' });
    expect(container.textContent).not.toContain('Yeni tarih');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('does not retain a review fallback when a newer job still offers the trigger', async () => {
    const post = await loseResponse(async () => true);
    await act(async () => button('Durumu kontrol et')!.click());
    await render({ ...job, version: 5 });
    await act(async () => button('İşi incele')!.click());
    expect(document.activeElement).toBe(button('Yöneticiye öneri gönder'));
    await render({ ...job, version: 6, workflowContext: { ...job.workflowContext, allowedActions: [] } });
    expect(container.textContent).not.toContain('İş değişti');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('retires the frozen content on access loss during replay', async () => {
    const post = await loseResponse(async () => true);
    await act(async () => button('Durumu kontrol et')!.click());
    post.mockResolvedValueOnce(json({ error: 'Forbidden', code: 'FORBIDDEN' }, 403));
    await act(async () => button('Aynı öneriyi tekrar dene')!.click());
    await settle();
    expect(drawer()).toBeNull();
    expect(container.textContent).not.toContain('Yeni tarih');
  });
});
