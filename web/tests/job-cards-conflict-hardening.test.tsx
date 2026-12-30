// @vitest-environment jsdom
import './unsaved-guard-router';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventForm } from '../src/calendar/CalendarPage';
import { JobDetailScreen } from '../src/JobDetail';
import {
  STRUCTURED_VERSION_CONFLICT_REASONS,
  meetingResetConflictReason,
  structuredVersionConflictReason,
  versionConflictMessage,
} from '../src/jobs/assignment-window-errors';
import { JobWorkflowDialog } from '../src/jobs/JobWorkflowDialog';
import type { JobCard } from '../src/jobs/jobs-api';
import { isoInstantToLocalDateTime } from '../src/jobs/scheduling';
import { ApiError, type CurrentUser } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';
import { stubMatchMedia } from './helpers/match-media';

const realtimeSubscribers = vi.hoisted(() => new Set<(resources: readonly string[]) => void>());
vi.mock('../src/realtime/RealtimeProvider', () => ({
  useRealtimeInvalidation: (resources: readonly string[], onInvalidate: () => void) => {
    const fn = (emitted: readonly string[]) => {
      if (emitted.some((r) => resources.includes(r))) onInvalidate();
    };
    useEffect(() => {
      realtimeSubscribers.add(fn);
      return () => { realtimeSubscribers.delete(fn); };
    }, [resources, onInvalidate]);
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const managerUser: CurrentUser = {
  id: 'manager-1',
  organizationId: 'org-1',
  name: 'Murat Yönetici',
  email: 'manager@servora.local',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  avatarVersion: null,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffUser: CurrentUser = {
  ...managerUser,
  id: 'staff-1',
  name: 'Ayşe Personel',
  email: 'staff@servora.local',
  role: 'STAFF',
};

function json(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-1',
    organizationId: 'org-1',
    title: 'ABC Klinik Ziyareti',
    description: 'Ürün sunumu.',
    type: 'SALES_MEETING',
    engagementKind: 'CUSTOMER_VISIT',
    status: 'WAITING_APPROVAL',
    priority: 'normal',
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'ABC Klinik' },
    contact: null,
    dueDate: null,
    scheduledAt: '2026-12-01T09:00:00.000Z',
    scheduledEndsAt: '2026-12-01T10:00:00.000Z',
    version: 5,
    followUpContext: null,
    followUpProposal: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: null,
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['APPROVE', 'REQUEST_REVISION'],
      allowedActions: ['VIEW_MEETING_RESULT', 'ADD_NOTE'],
      lifecycle: {
        ...workflowContext.lifecycle,
        acceptedAt: '2026-12-01T08:00:00.000Z',
        acceptedBy: { id: 'staff-1', name: 'Ayşe Personel' },
        submittedAt: '2026-12-01T11:00:00.000Z',
      },
    },
    ...overrides,
  };
}

function historicalFieldVerification(planState: 'HELD' | 'EXPIRED' = 'HELD') {
  return {
    review: {
      jobVersion: 5,
      declarant: 'staff-1',
      proof: 'a'.repeat(64),
      actual: '2026-12-01T09:30:00.000Z',
      firstActual: '2026-12-01T09:30:00.000Z',
      recordedAt: '2026-12-01T10:30:00.000Z',
      submittedAt: '2026-12-01T11:00:00.000Z',
      declaration: 'IN_PERSON · Dr. Can · Görüşme yapıldı.',
      submitLocation: null,
      channel: 'IN_PERSON',
      lines: [],
      contacts: [{ id: 'contact-1', name: 'Dr. Can', phone: '+905551112233' }],
      priorCards: 0,
      priorByPath: [],
      plan: {
        generation: 1,
        kind: 'FOLLOW_UP_HOLD',
        state: planState,
        startsAt: '2026-12-08T10:00:00.000Z',
      },
      history: { declinedOffers: 0, expiredOffers: 0, lateStartCount: 0, lateSubmissionCount: 0 },
      approval: null,
    },
  };
}

describe('structured VERSION_CONFLICT reason helpers', () => {
  it('recognizes every structured reason and preserves its server message', () => {
    for (const reason of STRUCTURED_VERSION_CONFLICT_REASONS) {
      const err = new ApiError(409, 'VERSION_CONFLICT', `Sunucu nedeni: ${reason}`, false, { reason });
      expect(structuredVersionConflictReason(err)).toBe(reason);
      expect(versionConflictMessage(err, 'Fallback')).toBe(`Sunucu nedeni: ${reason}`);
    }
    const plain = new ApiError(409, 'VERSION_CONFLICT', 'JobCard başka bir işlem tarafından güncellendi.');
    expect(structuredVersionConflictReason(plain)).toBeNull();
    expect(versionConflictMessage(plain, 'Fallback')).toBe('Fallback');
    expect(meetingResetConflictReason(new ApiError(409, 'VERSION_CONFLICT', 'x', false, {
      reason: 'HELD_SLOT_MISMATCH',
    }))).toBeNull();
  });
});

describe('JobWorkflowDialog held-slot gate', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('blocks approval confirmation for an expired held slot until released, unless retrying an uncertain attempt', async () => {
    const onChange = vi.fn();
    const dialog = {
      kind: 'approve' as const,
      presentation: {
        command: 'APPROVE' as const,
        label: 'Onayla',
        confirmTitle: 'İşi onayla',
        confirmDescription: 'Onaylamak istiyor musunuz?',
        confirmLabel: 'Onayla',
        pendingLabel: 'Onaylanıyor…',
        reasonLabel: 'Onay notu',
        successMessage: 'Onaylandı.',
      },
    };
    const render = async (release: boolean, uncertain = false) => {
      await act(async () => {
        root.render(
          <JobWorkflowDialog
            dialog={dialog}
            pending={false}
            uncertain={uncertain}
            heldSlot={{ release, expired: true, change: onChange }}
            onClose={vi.fn()}
            onConfirm={vi.fn()}
          />,
        );
      });
    };

    await render(false);
    const submit = () => document.body.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(document.body.textContent).toContain('Ayrılan takip randevusunun süresi doldu.');
    expect(submit().disabled).toBe(true);

    expect(document.body.textContent).not.toContain('Ayrılan saati koru');
    const release = document.body.querySelector<HTMLButtonElement>('[data-release-slot]')!;
    expect(release?.textContent).toBe('Süresi dolan saati bırak');
    await act(async () => release.click());
    expect(onChange).toHaveBeenCalledWith(true);

    await render(true);
    expect(submit().disabled).toBe(false);

    await render(false, true);
    expect(submit().disabled).toBe(false);
  });
});

describe('JobDetailScreen structured conflicts and held-slot continuity', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    stubMatchMedia();
    realtimeSubscribers.clear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  function noLinkedSale() {
    return json({ sourceVisitId: 'job-1', sourceVersion: 5, eligible: false,
      blockedReason: 'SOURCE_NOT_ELIGIBLE', customer: null, assignee: { id: 'staff-1', name: 'Ayşe Personel' },
      plannedContact: null, metContact: null, activeSale: null });
  }

  it.each(['manager', 'staff', 'manager moves away', 'manager recovery', 'manager retry', 'manager review only'])('keeps focus through an outcome card reload for %s', async scenario => {
    const staff = scenario === 'staff';
    const job = makeJob({ type: 'PRODUCT_DELIVERY', engagementKind: null, status: 'NEW' });
    let finish!: (response: Response) => void;
    const refreshed = new Promise<Response>(resolve => { finish = resolve; });
    let initial = true;
    let newer = !staff;
    let reviewFailed = false;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input).split('?')[0];
      if (path === '/api/job-cards/job-1') {
        if (!initial) return refreshed;
        initial = false;
        return json(job, 200, { 'x-job-outcome-review': '1' });
      }
      if (path === '/api/job-cards/job-1/outcome-review' && scenario === 'manager review only') {
        if (!reviewFailed) {
          reviewFailed = true;
          return json({}, 503);
        }
        return json({ actions: [], jobVersion: 5, reviewId: null, reviewVersion: 0,
          phase: null, proof: 'a'.repeat(64), kind: 'DELIVERY', items: [], reason: null });
      }
      if (path === '/api/job-cards/job-1/outcome-review') return json({
        actions: newer ? [] : ['REPORT_NOT_DELIVERED'], jobVersion: newer ? 6 : 5,
        reviewId: newer ? null : 'open', reviewVersion: 1, proof: 'a'.repeat(64),
        phase: newer ? null : 'AWAITING_STAFF', kind: 'DELIVERY', items: [], reason: null,
      });
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    }));
    await act(async () => root.render(<JobDetailScreen jobId="job-1"
      user={staff ? staffUser : managerUser} onBack={() => {}} onChanged={() => {}} />));
    await settle();
    if (!newer) {
      await act(async () => host.querySelector<HTMLInputElement>('[data-outcome-choice]')!.click());
      newer = true;
      await act(async () => { for (const notify of [...realtimeSubscribers]) notify(['outcome-reviews']); });
      await settle();
    }
    const clickButton = async (label: string) => {
      const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === label)!;
      await act(async () => { button.focus(); button.click(); });
      await settle();
    };
    if (scenario === 'manager review only') {
      await clickButton('Sonuç seçeneklerini yeniden yükle');
      expect(document.activeElement).toBe(host.querySelector('[data-job-detail-section="heading"]'));
      return;
    }
    await clickButton('İş kartını yenile');
    if (staff) await clickButton('Vazgeç');
    expect(document.activeElement?.textContent).toBe('İş kartı yenileniyor…');
    const outside = document.createElement('button');
    host.appendChild(outside);
    if (scenario === 'manager moves away') outside.focus();
    if (scenario === 'manager retry') {
      await act(async () => finish(json({ error: 'unavailable' }, 503)));
      await settle();
      const retry = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'İş kartını yenile');
      expect(retry?.disabled).toBe(false);
      expect(document.activeElement).toBe(retry);
      return;
    }
    const assignmentOffer = scenario === 'manager recovery' ? {
      id: 'offer-1', state: 'EXPIRED', assignee: job.assignee, urgentReason: null,
      openedAt: '2026-11-21T11:00:00.000Z', acceptanceDueAt: '2026-11-21T12:00:00.000Z',
      closedAt: '2026-11-21T12:00:00.000Z', closeReason: null, closeText: null,
      suggestedSolution: null, proposedScheduledAt: null, proposedScheduledEndsAt: null, proposalAcceptedAt: null,
    } : null;
    await act(async () => finish(json({ ...job, version: 6, assignmentOffer })));
    await settle();
    expect(document.activeElement).toBe(scenario === 'manager moves away'
      ? outside : host.querySelector('[data-job-detail-section="heading"]'));
  });

  async function openHeldSlotApproval(verification?: Promise<Response>, expired = false, elapsed = false) {
    let job = makeJob();
    const serverMessage = 'Ayrılan takip zamanı ve personeli doğrulayın. Geçmiş veya değişen randevu için yeni bir plan kararı gerekir.';
    const childRead = vi.fn<() => Response | undefined>();
    const cardRead = vi.fn(() => json(job, 200, { 'x-job-outcome-review': '1' }));
    const reviewRead = vi.fn(() => json({
      actions: elapsed && !expired ? ['EXPIRE_HOLD'] : [], jobVersion: job.version, reviewId: null, reviewVersion: 0, proof: 'p',
      phase: 'APPLIED', plan: 'FOLLOW_UP_HOLD', items: [], reason: null, slotState: expired ? 'EXPIRED' : 'HELD',
    }));
    const expire = vi.fn((_body: unknown) => {
      job = { ...job, version: job.version + 1 };
      expired = true;
      return json({ phase: 'EXPIRED' });
    });
    const approve = vi.fn((_body: unknown) => {
      if (expired && job.version === 6) {
        job = { ...job, status: 'COMPLETED', version: 7, workflowContext: {
          ...job.workflowContext, allowedCommands: [], allowedActions: ['VIEW_NOTES'],
          lifecycle: { ...job.workflowContext.lifecycle, approvedAt: '2026-12-01T12:00:00.000Z' },
        } };
        return json(job);
      }
      return json({ code: 'VERSION_CONFLICT', error: serverMessage, details: { reason: 'HELD_SLOT_MISMATCH' } }, 409);
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (path === '/api/notifications/read-by-entity') return json({});
      if (path === '/api/job-cards/job-1/submission-lateness') return json({ open: null });
      if (method === 'GET' && path === '/api/job-cards/job-1') return cardRead();
      if (path === '/api/job-cards/job-1/sale-create-context') return noLinkedSale();
      if (method === 'GET' && path === '/api/job-cards/job-1/meeting-details') {
        return childRead() ?? json({
          jobCardId: 'job-1', jobCardVersion: job.version, meetingAt: '2026-12-01T09:30:00.000Z',
          outcome: 'NOT_INTERESTED', unsuccessfulReason: null, meetingSummary: 'Özet',
          nextFollowUpAt: null, metContactId: null, metContact: null,
        });
      }
      if (method === 'POST' && path === '/api/job-cards/job-1/outcome-review') {
        return expire(JSON.parse(String(init?.body)));
      }
      if (method === 'GET' && path === '/api/job-cards/job-1/outcome-review') {
        return reviewRead();
      }
      if (method === 'GET' && path === '/api/job-cards/job-1/field-verification') return verification ?? json({ review: null });
      if (method === 'GET' && path === '/api/job-cards/job-1/follow-up-suggestion') {
        return json({ followUpRequired: false, reasonCode: 'NOT_REQUIRED', defaultScheduledAt: null, defaultScheduledEndsAt: null, defaultAssigneeId: 'staff-1', defaultAssigneeName: 'Ayşe Personel', assignees: [] });
      }
      if (method === 'POST' && path === '/api/job-cards/job-1/approve') {
        return approve(JSON.parse(String(init?.body)));
      }
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    }));

    await act(async () => {
      root.render(<JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />);
    });
    await settle();

    await act(async () => vi.dynamicImportSettled());
    const approveBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.trim() === 'Kontrolü tamamla ve işi kapat',
    )!;
    await act(async () => approveBtn.click());
    await settle();

    return { reviewRead, approve, serverMessage, expire, cardRead, childRead };
  }

  it('withholds hold choices while field verification is pending', async () => {
    let release!: (value: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    const { approve } = await openHeldSlotApproval(pending);
    expect(document.body.querySelector('.held-slot-actions button:enabled')).toBeNull();
    expect(approve).not.toHaveBeenCalled();
    await act(async () => release(json({ review: null })));
    expect(document.body.querySelector('.held-slot-actions button:enabled')).not.toBeNull();
  });

  it('requires recording elapsed time before making a hold decision', async () => {
    const { approve } = await openHeldSlotApproval(undefined, false, true);
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Süresi dolan rezervasyonu kaydet');
    expect(dialog.querySelector('.held-slot-actions')).toBeNull();
    expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    expect(approve).not.toHaveBeenCalled();
  });

  it('records expiry explicitly and releases only with a reason on the refreshed version', async () => {
    const { expire, approve } = await openHeldSlotApproval(undefined, false, true);
    const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    const click = async (button: HTMLButtonElement) => { await act(async () => button.click()); await settle(); };
    await click(Array.from(dialog().querySelectorAll('button')).find(b => b.textContent === 'Vazgeç')!);
    expect(expire).not.toHaveBeenCalled();
    await click(host.querySelector<HTMLButtonElement>('[data-outcome-choice="EXPIRE_HOLD"]')!);
    const submit = document.body.querySelector<HTMLButtonElement>('[data-outcome-submit]')!;
    await act(async () => setNativeValue(submit.closest('fieldset')!.querySelector('textarea')!, 'Hazırlık süresi doldu.'));
    await click(submit);
    expect(expire).toHaveBeenCalledOnce();
    expect(expire).toHaveBeenCalledWith(expect.objectContaining({ action: 'EXPIRE_HOLD', jobVersion: 5 }));
    expect(approve).not.toHaveBeenCalled();
    await click(Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Kontrolü tamamla ve işi kapat')!);
    expect(dialog().textContent).toContain('Süresi dolan saati bırak');
    await click(dialog().querySelector<HTMLButtonElement>('[data-release-slot]')!);
    const note = 'Müşteri yeni bir saat istedi.';
    const reason = dialog().querySelector<HTMLTextAreaElement>('textarea')!;
    expect(reason.required).toBe(true);
    await act(async () => setNativeValue(reason, note));
    await click(dialog().querySelector<HTMLButtonElement>('button[type=submit]')!);
    expect(approve).toHaveBeenCalledOnce();
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ releaseHeldSlot: true, note, expectedVersion: 6 }));
    expect(dialog()).toBeNull();
    expect(host.textContent).toContain('Tamamlandı');
  });

  it('respects an expired outcome hold even without a historical verification plan', async () => {
    await openHeldSlotApproval(undefined, true);
    expect(document.body.textContent).not.toContain('Ayrılan saati koru');
    expect(document.body.textContent).toContain('Süresi dolan saati bırak');
  });

  async function submitElapsed(approve: ReturnType<typeof vi.fn>) {
    approve.mockImplementationOnce(() => json({ code: 'VERSION_CONFLICT',
      error: 'Süre doldu.', details: { reason: 'HELD_SLOT_ELAPSED' } }, 409));
    await act(async () => document.body.querySelector<HTMLButtonElement>('.held-slot-actions button')!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[role="dialog"] button[type=submit]')!.click());
    await settle();
    expect(approve).toHaveBeenCalledOnce();
  }

  it.each([401, 403, 404, 503])('handles parent %i on the post-conflict card read', async status => {
    const { cardRead, approve } = await openHeldSlotApproval();
    cardRead.mockImplementationOnce(() => json({ code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'UNAVAILABLE',
      error: 'Kart okunamadı.' }, status));
    await submitElapsed(approve);
    expect(host.textContent?.includes('ABC Klinik Ziyareti')).toBe(status === 503);
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    if (status !== 503) expect(host.querySelector('.meeting-details')).toBeNull();
  });

  it('hides child data and retries access after a child 404 and a transient parent read failure', async () => {
    const { cardRead, childRead, approve } = await openHeldSlotApproval();
    childRead.mockReturnValueOnce(json({ code: 'JOB_CARD_NOT_FOUND', error: 'İş bulunamadı.' }, 404));
    cardRead.mockReturnValueOnce(json(makeJob(), 200, { 'x-job-outcome-review': '1' }))
      .mockReturnValueOnce(json({ code: 'UNAVAILABLE' }, 503));
    await submitElapsed(approve);
    await settle();
    expect(host.textContent).not.toContain('ABC Klinik Ziyareti');
    expect(host.textContent).toContain('Erişimi tekrar kontrol et');
    expect(approve).toHaveBeenCalledOnce();
  });

  it('retains the elapsed decision across a failed review until the next successful read', async () => {
    const { approve, reviewRead } = await openHeldSlotApproval();
    reviewRead.mockImplementationOnce(() => json({ code: 'UNAVAILABLE' }, 503));
    await submitElapsed(approve);
    const click = async (label: string) => {
      const button = Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === label)!;
      await act(async () => button.click());
      await settle();
    };
    await click('Kontrolü tamamla ve işi kapat');
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('.held-slot-actions')).toBeNull();
    expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    await click('Vazgeç');
    reviewRead.mockImplementationOnce(() => json({ actions: [], jobVersion: 5, reviewId: null, reviewVersion: 0,
      proof: 'p', phase: 'EXPIRED', plan: 'FOLLOW_UP_HOLD', items: [], reason: null, slotState: 'EXPIRED' }));
    await click('Sonuç seçeneklerini yeniden yükle');
    await click('Kontrolü tamamla ve işi kapat');
    expect(document.body.textContent).toContain('Süresi dolan saati bırak');
    expect(approve).toHaveBeenCalledOnce();
  });

  it('refreshes the same-version review when a held slot crosses the approval threshold', async () => {
    const { reviewRead, approve } = await openHeldSlotApproval();
    approve.mockImplementationOnce(() => json({ code: 'VERSION_CONFLICT',
      error: 'Önce süresi dolan takip rezervasyonunu kaydedin.', details: { reason: 'HELD_SLOT_ELAPSED' } }, 409));
    reviewRead.mockImplementationOnce(() => json({
      actions: ['EXPIRE_HOLD'], jobVersion: 5, reviewId: null, reviewVersion: 0, proof: 'p',
      phase: 'APPLIED', plan: 'FOLLOW_UP_HOLD', items: [], reason: null, slotState: 'HELD',
    }));
    await act(async () => document.body.querySelector<HTMLButtonElement>('.held-slot-actions button')!.click());
    await act(async () => document.body.querySelector<HTMLButtonElement>('[role="dialog"] button[type=submit]')!.click());
    await settle();
    expect(approve).toHaveBeenCalledTimes(1);
    expect(reviewRead).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('Süresi dolan rezervasyonu kaydet');
    const reopen = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Kontrolü tamamla ve işi kapat')!;
    await act(async () => reopen.click());
    await settle();
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('.held-slot-actions')).toBeNull();
    expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
  });

  it('preserves HELD_SLOT_MISMATCH message on APPROVE instead of overwriting it with generic stale copy', async () => {
    const { serverMessage } = await openHeldSlotApproval();
    const confirmBtn = document.body.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]')!;
    expect(confirmBtn.disabled).toBe(true);
    const keep = Array.from(document.body.querySelectorAll<HTMLButtonElement>('.held-slot-actions button'))
      .find(button => button.textContent === 'Ayrılan saati koru')!;
    await act(async () => keep.click());
    expect(keep.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).not.toContain('Onayladığınızda ayrılan saat korunacak.');
    expect(confirmBtn.disabled).toBe(false);
    await act(async () => confirmBtn.click());
    await settle();

    const feedback = host.querySelector('[data-job-detail-section="feedback"]')!;
    expect(feedback.textContent).toContain(serverMessage);
    expect(feedback.textContent).not.toContain('İş başka bir işlemle güncellendi.');
  });

  it('keeps the release decision after a same-version outcome-review refresh', async () => {
    const { reviewRead, approve } = await openHeldSlotApproval();
    const releaseBox = () => document.body.querySelector<HTMLButtonElement>('[data-release-slot]')!;
    expect(document.body.textContent).toContain('Ayrılan saati koru');
    expect(reviewRead).toHaveBeenCalledTimes(1);
    await act(async () => releaseBox().click());
    expect(releaseBox().getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      for (const listener of [...realtimeSubscribers]) listener(['outcome-reviews']);
    });
    await settle();
    expect(reviewRead).toHaveBeenCalledTimes(2);
    expect(releaseBox().getAttribute('aria-pressed')).toBe('true');

    const dialog = document.body.querySelector('[role="dialog"]')!;
    const note = 'Yeni takip planı için saati serbest bırak.';
    await act(async () => setNativeValue(dialog.querySelector<HTMLTextAreaElement>('textarea')!, note));
    await act(async () => dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    await settle();
    expect(approve).toHaveBeenCalledWith(expect.objectContaining({ releaseHeldSlot: true, note }));
  });

  it.each(['EXPIRED', 'HELD'] as const)('protects a %s hold with an open change request', async planState => {
    const job = makeJob({
      changeRequest: {
        id: 'cr-1',
        reasonCode: 'OTHER',
        reasonText: 'Not eklendi.',
        requestedAt: '2026-12-01T10:30:00.000Z',
        requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
      },
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['APPROVE', 'REQUEST_REVISION'],
        allowedActions: ['VIEW_MEETING_RESULT', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-12-01T08:00:00.000Z',
          acceptedBy: { id: 'staff-1', name: 'Ayşe Personel' },
          submittedAt: '2026-12-01T11:00:00.000Z',
        },
      },
    });
    const approveBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (path === '/api/notifications/read-by-entity') return json({});
      if (path === '/api/job-cards/job-1/submission-lateness') return json({ open: null });
      if (method === 'GET' && path === '/api/job-cards/job-1') return json(job, 200, { 'x-job-outcome-review': '1' });
      if (path === '/api/job-cards/job-1/sale-create-context') return noLinkedSale();
      if (method === 'GET' && path === '/api/job-cards/job-1/meeting-details') {
        return json({
          jobCardId: 'job-1', jobCardVersion: 5, meetingAt: '2026-12-01T09:30:00.000Z',
          outcome: 'NOT_INTERESTED', unsuccessfulReason: null, meetingSummary: 'Özet',
          nextFollowUpAt: null, metContactId: null, metContact: null,
        });
      }
      if (method === 'GET' && path === '/api/job-cards/job-1/field-verification') {
        return json(historicalFieldVerification(planState));
      }
      if (method === 'GET' && path === '/api/job-cards/job-1/follow-up-suggestion') {
        return json({ followUpRequired: false, reasonCode: 'NOT_REQUIRED', defaultScheduledAt: null, defaultScheduledEndsAt: null, defaultAssigneeId: 'staff-1', defaultAssigneeName: 'Ayşe Personel', assignees: [] });
      }
      if (method === 'POST' && path === '/api/job-cards/job-1/approve') {
        approveBodies.push(JSON.parse(String(init?.body ?? '{}')));
        if (planState === 'HELD') return json({ code: 'VERSION_CONFLICT',
          error: 'Süre doldu.', details: { reason: 'HELD_SLOT_ELAPSED' } }, 409);
        return json({ ...job, status: 'COMPLETED', version: 6 });
      }
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    }));

    await act(async () => {
      root.render(<JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />);
    });
    await settle();

    const approveBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.trim() === 'Kontrolü tamamla ve işi kapat',
    )!;
    await act(async () => approveBtn.click());
    await settle();

    const dialogEl = document.body.querySelector('[role="dialog"]')!;
    if (planState === 'EXPIRED') expect(dialogEl.textContent).toContain('Ayrılan takip randevusunun süresi doldu.');

    // Fill required field verification first; submit stays disabled until the expired slot is released.
    await act(async () => {
      setNativeValue(dialogEl.querySelector<HTMLSelectElement>('select')!, 'contact-1');
      dialogEl.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]!.click();
      setNativeValue(
        dialogEl.querySelector<HTMLInputElement>('#field-verification-time')!,
        isoInstantToLocalDateTime('2026-12-01T11:30:00.000Z'),
      );
      setNativeValue(
        dialogEl.querySelector<HTMLTextAreaElement>('textarea')!,
        'Müşteri görüşmenin yüz yüze yapıldığını doğruladı.',
      );
    });
    await settle();

    const confirmBtn = dialogEl.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(confirmBtn.disabled).toBe(true);

    expect(dialogEl.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    const releaseBox = dialogEl.querySelector<HTMLButtonElement>('[data-release-slot]')!;
    await act(async () => releaseBox.click());
    await settle();
    expect(releaseBox.getAttribute('aria-pressed')).toBe('true');
    expect(confirmBtn.disabled).toBe(false);

    const textareas = dialogEl.querySelectorAll<HTMLTextAreaElement>('textarea');
    await act(async () => setNativeValue(textareas[textareas.length - 1]!, 'Süresi dolan saat serbest bırakıldı.'));
    await act(async () => confirmBtn.click());
    await settle();

    if (planState === 'HELD') {
      await act(async () => Array.from(host.querySelectorAll('button')).find(b =>
        b.textContent?.trim() === 'Kontrolü tamamla ve işi kapat')!.click());
      await settle();
      expect(document.body.querySelector('.held-slot-actions')).toBeNull();
      expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('Ayrılan saat artık kullanılamıyor');
      expect(document.body.querySelector('[role="dialog"] button[type=submit]:enabled')).toBeNull();
    }
    expect(approveBodies).toHaveLength(1);
    expect(approveBodies[0]).toMatchObject({ releaseHeldSlot: true, note: 'Süresi dolan saat serbest bırakıldı.' });
  });

  it('preserves OUTCOME_CORRECTION_NOT_ALLOWED message when PATCH delivery item is rejected', async () => {
    const serverMessage = 'Gerçekleşme zamanını yalnız beyan sahibi, revizyonda ve ilk kanıt aralığında düzeltebilir.';
    const deliveryJob = makeJob({
      type: 'PRODUCT_DELIVERY',
      engagementKind: null,
      status: 'REVISION_REQUESTED',
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['RESUME'],
        allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME'],
      },
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (path === '/api/notifications/read-by-entity') return json({});
      if (path === '/api/job-cards/job-1/submission-lateness') return json({ open: null });
      if (method === 'GET' && path === '/api/job-cards/job-1') return json(deliveryJob, 200, { 'x-job-outcome-review': '1' });
      if (method === 'GET' && path === '/api/job-cards/job-1/delivery-items') {
        return json({
          items: [{
            id: 'item-1', organizationId: 'org-1', jobCardId: 'job-1',
            productId: 'prod-1', productNameSnapshot: 'İmplant Seti',
            productSkuSnapshot: 'SKU-1', productModelSnapshot: null, deliveryPurpose: 'SALE',
            deliveredAt: '2026-12-01T09:30:00.000Z', quantity: 1, unit: 'adet',
            lotNo: null, serialNo: null, expiryDate: null, deliveryNote: null,
          }],
        });
      }
      if (method === 'GET' && path === '/api/job-cards/job-1/outcome-review') {
        return json({ actions: [], resetCheck: false, jobVersion: 5, reviewId: null, reviewVersion: 0, proof: 'p', phase: null, items: [], reason: null });
      }
      if (method === 'PATCH' && path === '/api/job-cards/job-1/delivery-items/item-1') {
        return json({ code: 'VERSION_CONFLICT', error: serverMessage, details: { reason: 'OUTCOME_CORRECTION_NOT_ALLOWED' } }, 409);
      }
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    }));

    await act(async () => {
      root.render(<JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />);
    });
    await settle();

    const timeInput = host.querySelector<HTMLInputElement>('input[name="deliveredAt"]')!;
    expect(timeInput).toBeTruthy();
    await act(async () => setNativeValue(timeInput, isoInstantToLocalDateTime('2026-11-20T09:00:00.000Z')));
    const saveBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.trim() === 'Gerçekleşen teslim zamanını kaydet',
    )!;
    expect(saveBtn).toBeTruthy();
    await act(async () => saveBtn.click());
    await settle();

    expect(host.textContent).toContain(serverMessage);
    expect(host.textContent).not.toContain('İş başka bir işlemle güncellendi.');
  });
});

describe('Calendar EventForm structured VERSION_CONFLICT message', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('surfaces MEETING_RESET_CONFIRMATION_REQUIRED instead of generic conflict copy on job reschedule', async () => {
    const serverMessage = 'Önce görüşmenin gerçekleşip gerçekleşmediğini doğrulayın. Yapılmadıysa yeni zamanla birlikte açık talebi sonuçlandırın.';
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH' && url.includes('/api/job-cards/job-1')) {
        return json({
          code: 'VERSION_CONFLICT',
          error: serverMessage,
          details: { reason: 'MEETING_RESET_CONFIRMATION_REQUIRED' },
        }, 409);
      }
      return json({ slots: [], jobVersion: 2 });
    }));

    await act(async () => {
      root.render(
        <EventForm
          user={managerUser}
          assignees={[
            { id: 'staff-1', name: 'Ayşe Personel' },
            { id: 'staff-2', name: 'Mehmet Personel' },
          ]}
          event={{
            id: 'job-event-1',
            source: 'JOB',
            title: 'ABC Klinik Ziyareti',
            startsAt: '2026-12-01T09:00:00.000Z',
            endsAt: '2026-12-01T10:00:00.000Z',
            timezone: 'Europe/Istanbul',
            assignedUser: { id: 'staff-1', name: 'Ayşe Personel' },
            version: 2,
            jobCardId: 'job-1',
            jobType: 'SALES_MEETING',
            jobStatus: 'ACCEPTED',
            priority: 'normal',
            customer: { id: 'cust-1', name: 'ABC Klinik' },
            relatedJobPath: '/jobs/job-1',
            canEdit: true,
            canCancel: false,
          }}
          defaultAssigneeId="staff-1"
          onSaved={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });
    await settle();

    const select = host.querySelector<HTMLSelectElement>('select')!;
    await act(async () => setNativeValue(select, 'staff-2'));
    const form = host.querySelector<HTMLFormElement>('form.calendar-form')!;
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(host.textContent).toContain(serverMessage);
    expect(host.textContent).not.toContain('Bu kayıt başka bir kullanıcı tarafından değiştirildi.');
  });
});
