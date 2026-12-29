/** @vitest-environment jsdom */
import { act } from 'react';
import { meetingEffect, savedDeclaration } from './fixtures/meeting-declaration';
import { openMeetingDrawer } from './helpers/meeting-drawer';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { meetingLocalValue, MeetingDetailsSection } from '../src/jobs/MeetingDetails';
import { meetingCancelTarget, useMeetingDecision } from '../src/jobs/MeetingDecision';
import type { JobCard, MeetingDetails, ManagerReview } from '../src/jobs/jobs-api';
import { ApiError, type CurrentUser } from '../src/services/api';
import { workflowContext } from './fixtures/job-workflow';
import { stubMatchMedia } from './helpers/match-media';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let uuidSeq = 0;
const user: CurrentUser = { id: 'staff-1', organizationId: 'org-1', name: 'Ayşe', email: 'a@x', role: 'STAFF', mustChangePassword: false, isActive: true, version: 1 };
const job = { id: 'job-1', organizationId: 'org-1', type: 'SALES_MEETING', status: 'IN_PROGRESS', version: 3,
  title: 'Görüşme', description: null, customerId: 'c1', contactId: null, assignedTo: 'staff-1', createdBy: 'staff-1',
  priority: 'normal', dueDate: '2026-07-15', assignee: { id: 'staff-1', name: 'Ayşe' }, customer: { id: 'c1', name: 'Klinik' },
  contact: null, workflowContext,
  hasOpenOverdueIncident: false, correctionDueAt: null } satisfies JobCard;
const details: MeetingDetails = {
  jobCardId: 'job-1', meetingAt: null, outcome: null, unsuccessfulReason: null,
  meetingSummary: null, nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
};
function change(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype
    : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}
async function settle() { await act(async () => { await Promise.resolve(); }); }

function resizeTo(width: number) {
  stubMatchMedia({ narrow: width < 1024 });
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  window.dispatchEvent(new Event('resize'));
}

describe('MeetingDetailsSection', () => {
  let root: Root; let container: HTMLDivElement;
  beforeEach(() => { resizeTo(1024); container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    uuidSeq = 0; Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: vi.fn(() => `save-${++uuidSeq}`) }); });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });

  const preview = meetingEffect(3, user.id, 7);
  const typedJob: JobCard = { ...job, engagementKind: 'CUSTOMER_VISIT', workflowContext: {
    ...workflowContext, submissionReadiness: {
      ready: false, evaluatedAt: '2026-07-15T09:00:00.000Z',
      items: [{ code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'confirmEffect' }],
      draftReadiness: { ready: false, version: 3, cell: 'G7', confirmed: false, fields: ['confirmEffect'],
        preview, blocker: 'CONFIRMATION_REQUIRED' },
    },
  } };
  const saved = { ...details, meetingAt: '2026-07-15T09:00:00.000Z', meetingSummary: 'İlk kayıt',
    metContactId: 'c-123', draft: savedDeclaration };

  describe('AK-06 manager review', () => {
    const sender = { id: 'previous', name: 'Selin' };
    const submittedAt = '2026-07-15T09:30:00.000Z';
    const at = '2099-05-15T09:00:00.000Z';
    const proposal = { type: 'SALES_MEETING' as const, origin: 'SYSTEM' as const,
      assignedTo: user.id, scheduledAt: at, followUpInstructions: 'Kontrol', proposedBy: sender };
    const waiting: JobCard = { ...typedJob, status: 'WAITING_APPROVAL', followUpProposal: proposal,
      workflowContext: { ...typedJob.workflowContext, lifecycle: { ...workflowContext.lifecycle, submittedBy: sender, submittedAt } } };
    const review: ManagerReview = { ...saved, id: 'open', source: 'ACTIVE_MEMBER', cycle: { id: 'cycle', version: 2 },
      submittedBy: sender.id, submittedAt, customerId: 'c1', engagementKind: 'CUSTOMER_VISIT', metContactName: 'Ece',
      targetDays: 7, original: { at, assignedTo: sender.id, instructions: 'Kontrol' }, changes: 1,
      preference: { shown: submittedAt, selected: at, reason: 'CUSTOMER_REQUEST', explanation: null },
      current: { ...proposal, proposedBy: sender.id }, draft: { ...savedDeclaration, customerConfirmedAt: at } };
    it('targets only the reviewed waiting submission and rejects an obsolete review', () => {
      const current = { ...saved, managerReview: review };
      expect(meetingCancelTarget(waiting, current)).toEqual({ meetingSubmissionId: review.id,
        meetingContractVersion: 2, expectedVisitCycle: review.cycle });
      expect(() => meetingCancelTarget({ ...waiting, version: 4 }, current)).toThrow();
      expect(meetingCancelTarget(job, details)).toEqual({});
    });
    function Form({ snapshot, sale, kind }: { snapshot?: ManagerReview; sale: number; kind: string }) {
      const card = snapshot?.source === 'NON_ROUTINE' ? { ...waiting,
        engagementKind: snapshot.engagementKind, followUpProposal: snapshot.current ? proposal : null } : waiting;
      const result = useMeetingDecision(card, { ...saved, managerReview: snapshot }, kind,
        { id: 'sale', version: sale }, false);
      return <>{result?.content}<output>{JSON.stringify(result?.input ?? null)}</output></>;
    }
    const show = (snapshot?: ManagerReview, sale = 1, kind = 'approve') =>
      act(async () => root.render(<Form snapshot={snapshot} sale={sale} kind={kind} />));
    const input = () => JSON.parse(container.querySelector('output')!.textContent!);
    const select = async (index = 0) => act(async () => container.querySelectorAll<HTMLInputElement>('input[type=radio]')[index].click());

    it('offers only a single visit for an explicit demo request and targets one-off cancellations', async () => {
      await show({ ...review, source: 'NON_ROUTINE', cycle: null, engagementKind: 'PRODUCT_DEMO',
        draft: { ...review.draft, followUpIntent: 'REQUEST_FOLLOW_UP', requestedChannel: 'ON_SITE' } });
      expect(container.textContent).toContain('Tek seferlik');
      await select();
      expect(input()).toMatchObject({ meetingDecision: 'NON_ROUTINE_FOLLOW_UP', followUp: { scheduledAt: at } });
      expect(input().expectedVisitCycle).toBeUndefined();
      expect(meetingCancelTarget({ ...job, engagementKind: 'FOLLOW_UP', oneOffFollowUp: true }, details))
        .toEqual({ meetingContractVersion: 2 });
    });

    it('offers one explicit no-follow-up action without a duplicate radio', async () => {
      await show({ ...review, source: 'NON_ROUTINE', cycle: null, current: null, original: null, changes: 0,
        preference: null, draft: { ...savedDeclaration, followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' } });
      expect(container.querySelector('input[type=radio]')).toBeNull();
      expect(container.textContent).toContain('Takip işi açılmayacak');
      expect(input()).toMatchObject({ meetingDecision: 'NON_ROUTINE_NO_FOLLOW_UP' });
    });

    it('shows one unchanged plan while preserving cycle concurrency checks', async () => {
      await show({ ...review, changes: 0, original: { ...review.original!, assignedTo: user.id },
        preference: null, draft: { ...savedDeclaration, preferredAt: at, customerConfirmedAt: at } });
      expect(container.textContent).toContain('Bu saat müşteriyle kesinleşti.');
      expect(container.textContent).not.toContain('sürüm');
      expect(input()).toBeNull();
      await select();
      expect(input().expectedVisitCycle).toEqual(review.cycle);
      expect(container.querySelector('.meeting-decision')?.textContent?.match(/2099/g)).toHaveLength(1);
    });

    it('keeps sender, proven handoff and current plan distinct and binds consent to all versions', async () => {
      await show(review);
      expect(input()).toBeNull();
      expect(container.textContent).toContain('Gönderen · Selin');
      expect(container.textContent).toContain('Şimdi atanan · Ayşe');
      expect(container.textContent).toContain('Gönderimden sonra sorumlu değişti.');
      expect(container.textContent).toContain('Gönderilen öneri');
      expect(container.textContent).toContain('Güncel plan');
      expect(container.textContent).toContain('Tercih nedeni · Müşteri talebi');
      await select();
      expect(input()).toMatchObject({ meetingSubmissionId: 'open', expectedVisitCycle: review.cycle,
        meetingDecision: 'ROUTINE_CONTINUE', followUp: { scheduledAt: at, assignedTo: user.id } });
      await show(review, 2);
      expect(input()).toBeNull();
      await select();
      await show({ ...review, cycle: { id: 'cycle', version: 3 } }, 2);
      expect(input()).toBeNull();
      await select();
      await show({ ...review, id: 'another' }, 2);
      expect(input()).toBeNull();
      await show(review, 2, 'revision');
      expect(input()).toEqual({ meetingSubmissionId: 'open', meetingContractVersion: 2 });
    });

    it('rejects a missing or mismatched plan without falling back to legacy approval', async () => {
      for (const snapshot of [undefined, { ...review, submittedBy: user.id },
        { ...review, current: { ...review.current!, assignedTo: sender.id } }]) {
        await show(snapshot);
        expect(input()).toBeNull();
        expect(container.querySelector('[role=alert]')?.textContent).toContain('doğrulanamadı');
        expect(container.querySelector('input')).toBeNull();
      }
    });

    it('requires a different future time and does not transfer customer confirmation', async () => {
      await show(review);
      await select(1);
      expect(input()).toBeNull();
      const date = container.querySelector<HTMLInputElement>('#manager-visit')!;
      await act(async () => change(date, '2099-05-18T14:30'));
      expect(input()).toMatchObject({ meetingDecision: 'ROUTINE_CONTINUE_RESCHEDULED',
        followUp: { assignedTo: user.id, scheduledAt: new Date('2099-05-18T14:30').toISOString() } });
      expect(container.textContent).toContain('Yeni saat müşteriyle teyit edilmedi');
      await show(review, 1, 'closed');
      await show(review);
      expect(input()).toBeNull();
    });
  });

  describe('AK-05 staff meeting revision', () => {
    const submittedAt = '2026-07-15T09:30:00.000Z';
    const reason = 'Görüşme özetini netleştirin.';
    const context = { ...typedJob.workflowContext, allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT'] as const,
      lifecycle: { ...workflowContext.lifecycle, submittedAt, submittedBy: { id: user.id, name: user.name },
        revisionRequestedAt: '2026-07-15T10:00:00.000Z', revisionRequestedBy: { id: 'manager', name: 'Ece' },
        revisionReason: reason } };
    const revised: JobCard = { ...typedJob, version: 6, status: 'REVISION_REQUESTED',
      workflowContext: { ...context, allowedActions: [...context.allowedActions] } };
    const previous = { id: '741014bd-fc55-4226-b7cb-79674168a42b', source: 'TYPED', classification: 'TYPED',
      validationBranch: 'TYPED_HELD', submittedAt, submittedBy: user.id, submittedVersion: 4,
      resolution: { id: 'resolution-1', resolvedVersion: 5, resolutionKind: 'REQUEST_REVISION',
        resolvedAt: '2026-07-15T10:00:01.000Z' } };
    const snapshot = { ...previous, ...savedDeclaration, snapshotVersion: 1, jobCardId: job.id,
      meetingAt: saved.meetingAt, metContactId: null, metContactName: null, legacyNextFollowUpAt: null,
      meetingSummary: 'Gönderilen özet', resolution: { ...previous.resolution, reason, resolvedBy: 'manager' } };
    const current = { ...saved, metContactId: null, jobCardVersion: 6 };
    const list = () => Response.json({ items: [previous], writerCoverage: 'PARTIAL', nextBeforeVersion: null });
    function history(fetch: ReturnType<typeof vi.fn>) {
      vi.stubGlobal('fetch', (path: string, init: RequestInit) => path.startsWith('/api/customers/')
        ? Promise.resolve(Response.json({}, { status: 404 })) : fetch(path, init));
    }
    const render = async (card = revised, meeting: MeetingDetails = current, actor = user) => {
      await act(async () => root.render(<MeetingDetailsSection job={card} details={meeting}
        user={actor} mutationPending={false} onSave={vi.fn()} />));
      await settle();
    };
    afterEach(() => vi.unstubAllGlobals());

    it('compares only saved differences after resume and keeps the manager request in the editor', async () => {
      const fetch = vi.fn().mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json(snapshot));
      history(fetch);
      await render({ ...revised, status: 'IN_PROGRESS' });
      expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/job-cards/job-1/meeting-submissions?limit=1',
        '/api/job-cards/job-1/meeting-submissions/' + previous.id]);
      const changes = container.querySelector('.meeting-revision details')!;
      expect(changes.querySelector('summary')?.textContent).toContain('Görüşme özeti');
      expect(changes.textContent).toContain('Gönderilen özet');
      expect(changes.textContent).toContain(current.meetingSummary);
      expect(changes.textContent).not.toContain('Karar bekleniyor');
      await openMeetingDrawer(container);
      expect(container.querySelector('.meeting-result-drawer')?.textContent).toContain(reason);
      const summary = container.querySelector<HTMLTextAreaElement>('#meeting-summary')!;
      expect(summary.value).toBe(current.meetingSummary);
      await act(async () => change(summary, 'Kaydedilmemiş'));
      expect(container.querySelector('.meeting-revision details')).toBeNull();
    });

    it.each(['wrong-card', 'stale-version', 'different-revision', 'older-submission', 'denied'])(
      'never displays unverified facts (%s)', async scenario => {
        const wrong = { ...snapshot, jobCardId: scenario === 'wrong-card' ? 'other' : job.id,
          submittedAt: scenario === 'older-submission' ? '2026-07-14T09:30:00.000Z' : submittedAt,
          resolution: { ...snapshot.resolution, resolvedVersion: scenario === 'stale-version' ? 7 : 5,
            id: scenario === 'different-revision' ? 'other' : previous.resolution.id } };
        history(vi.fn().mockResolvedValueOnce(list()).mockResolvedValueOnce(
          scenario === 'denied' ? Response.json({}, { status: 403 }) : Response.json(wrong)));
        await render();
        expect(container.textContent).not.toContain(snapshot.meetingSummary);
        expect(container.textContent).toContain(current.meetingSummary);
        expect(container.querySelector('.meeting-revision')?.textContent).toContain('karşılaştırılamadı');
      });

    it('labels a change from not held to held without exposing internal codes', async () => {
      const item = { ...previous, validationBranch: 'TYPED_NOT_HELD' };
      history(vi.fn().mockResolvedValueOnce(Response.json({ items: [item] }))
        .mockResolvedValueOnce(Response.json({ ...snapshot, ...item, resolution: snapshot.resolution,
          occurrence: 'NOT_HELD', notHeldReason: 'OTHER', otherExplanation: 'Klinik kapalıydı.', typedOutcome: null })));
      await render();
      const fields = Array.from(container.querySelectorAll('.meeting-revision-field')).map(field =>
        [field.querySelector('h4')?.textContent, ...Array.from(field.querySelectorAll('dd'), el => el.textContent)]);
      expect(fields).toEqual([
        ['Gerçekleşme', 'Gerçekleşmedi', 'Gerçekleşti'],
        ['Gözlem', 'Belirtilmedi', 'Karar bekleniyor'],
        ['Görüşmeme nedeni', 'Diğer', 'Belirtilmedi'],
        ['Açıklama', 'Klinik kapalıydı.', 'Belirtilmedi'],
        ['Görüşme özeti', snapshot.meetingSummary, current.meetingSummary],
      ]);
    });

    it.each([{ items: [] }, { items: [{ source: 'LEGACY' }] }])('does not reconstruct missing typed history (%j)', async ({ items }) => {
      const fetch = vi.fn().mockResolvedValueOnce(Response.json({ items }));
      history(fetch);
      await render();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(container.textContent).toContain('Karşılaştırılabilecek bir gönderim bulunamadı.');
      expect(container.textContent).toContain(current.meetingSummary);
    });

    it('cancels the old read and ignores its late result after a version change', async () => {
      let release!: (value: Response) => void;
      const fetch = vi.fn().mockResolvedValueOnce(list())
        .mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }))
        .mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json({ ...snapshot, meetingSummary: current.meetingSummary }));
      history(fetch);
      await render();
      await render({ ...revised, version: 7 }, { ...current, jobCardVersion: 7 });
      expect(fetch.mock.calls[1][1].signal.aborted).toBe(true);
      await act(async () => release(Response.json(snapshot)));
      expect(container.textContent).toContain('Görüşme bilgileri son gönderimle aynı.');
      expect(container.textContent).not.toContain(snapshot.meetingSummary);
    });

    it('isolates a failed history read and retries without changing the draft', async () => {
      const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 500 }))
        .mockResolvedValueOnce(list()).mockResolvedValueOnce(Response.json({ ...snapshot, meetingSummary: current.meetingSummary }));
      history(fetch);
      await render();
      await act(async () => container.querySelector<HTMLButtonElement>('.meeting-revision button')!.click());
      expect(container.textContent).toContain('Görüşme bilgileri son gönderimle aynı.');
      expect(fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
    });

    it('does not load unrelated, hidden, legacy or already resubmitted history', async () => {
      const fetch = vi.fn();
      history(fetch);
      await render(typedJob, saved);
      await render(revised, current, { ...user, id: 'other' });
      await render(revised, current, { ...user, role: 'MANAGER' });
      await render({ ...revised, workflowContext: { ...context, allowedActions: [] } });
      await render(revised, { ...current, draft: undefined });
      await render({ ...revised, status: 'WAITING_APPROVAL' });
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['2026-07-12T09:00:00.000Z', ''], ['2030-07-20T09:00:00.000Z', ''],
    ['2026-07-12T09:00:00.000Z', '2030-08-05T10:30'], ['2030-07-20T09:00:00.000Z', '2030-08-05T10:30'],
  ])('explicitly retires a HELD legacy time %s before saving a flexible or fixed plan %s', async (old, fixed) => {
    const onSave = vi.fn().mockResolvedValue(saved);
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={{ ...saved, nextFollowUpAt: old }}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    const clear = container.querySelector<HTMLButtonElement>('button#meeting-clear-legacy-time')!;
    expect(clear?.textContent).toBe('Kaldır');
    expect(clear.parentElement?.querySelector('time')?.dateTime).toBe(old);
    await act(async () => clear.click());
    expect(clear.textContent).toBe('Geri al');
    await act(async () => clear.click());
    expect(clear.textContent).toBe('Kaldır');
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => clear.click());
    expect(container.querySelector('.meeting-result-preview button')).toBeNull();
    if (fixed) await act(async () => change(container.querySelector<HTMLInputElement>('#meeting-fixed')!, fixed));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ nextFollowUpAt: null, expectedVersion: 3 });
    expect(onSave.mock.calls[0][0].draft).toEqual({ ...savedDeclaration,
      customerConfirmedAt: fixed ? new Date(fixed).toISOString() : null });
  });

  it('keeps an unremoved legacy time without promoting it to a customer commitment', async () => {
    const old = '2030-07-20T09:00:00.000Z';
    const onSave = vi.fn().mockResolvedValue(saved);
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={{ ...saved, nextFollowUpAt: old }}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    await act(async () => change(container.querySelector<HTMLTextAreaElement>('#meeting-summary')!, 'Yeni özet'));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(onSave.mock.calls[0][0]).toMatchObject({ nextFollowUpAt: old, draft: { customerConfirmedAt: null } });
  });

  it('focuses the required declaration and associates conditional guidance without a write', async () => {
    const onSave = vi.fn();
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={details}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    const occurrence = container.querySelector<HTMLSelectElement>('#meeting-occurrence')!;
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(document.activeElement).toBe(occurrence);
    expect(occurrence.getAttribute('aria-invalid')).toBe('true');
    expect(occurrence.getAttribute('aria-describedby')).toBe('meeting-occurrence-error');
    expect(container.querySelector('#meeting-occurrence-error')?.textContent).toContain('belirtin');
    await act(async () => change(occurrence, 'HELD'));
    expect(occurrence.hasAttribute('aria-invalid')).toBe(false);
    expect(container.querySelector('#meeting-occurrence-error')).toBeNull();
    const intent = container.querySelector<HTMLSelectElement>('#meeting-intent')!;
    await act(async () => change(intent, 'REQUEST_ROUTINE_END'));
    expect(intent.getAttribute('aria-describedby')).toBe('meeting-intent-help');
    expect(container.querySelector('#meeting-end')?.getAttribute('aria-describedby')).toBe('meeting-end-help');
    await act(async () => change(intent, 'REQUEST_FOLLOW_UP'));
    const channel = container.querySelector<HTMLSelectElement>('#meeting-channel')!;
    expect(channel.querySelector('[value=PHONE]')?.textContent).toContain('Yalnızca taslak');
    await act(async () => change(channel, 'PHONE'));
    expect(channel.getAttribute('aria-describedby')).toBe('meeting-channel-help');
    expect(container.querySelector('#meeting-channel-help')?.textContent).toContain('taslakta');
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each(['slot', 'version', 'fixed', 'unavailable'] as const)('invalidates a stale time choice after a %s change', async mode => {
    const response = { jobCardId: job.id, jobCardVersion: 3, assignedTo: user.id,
      contextId: 'f'.repeat(64), scheduledAt: '2099-04-10T09:00:00.000Z', lastPreference: null };
    const fresh = { ...response, jobCardVersion: mode === 'version' ? 4 : 3,
      contextId: 'b'.repeat(64), scheduledAt: '2099-04-10T10:00:00.000Z' };
    const times = vi.fn().mockResolvedValueOnce(Response.json(response)).mockResolvedValueOnce(mode === 'unavailable'
      ? Response.json({ code: 'FOLLOW_UP_PROPOSAL_INVALID', error: 'Uygun saat yok.' }, { status: 409 })
      : Response.json(fresh));
    vi.stubGlobal('fetch', async (url: string) => url.includes('/follow-up-time?') ? times() : Response.json({}));
    const onSave = vi.fn().mockRejectedValueOnce(new ApiError(409, mode === 'unavailable' ? 'FOLLOW_UP_PROPOSAL_INVALID' : 'VERSION_CONFLICT', 'Zaman önerisini yenileyin.'))
      .mockResolvedValueOnce(saved);
    const dirty = vi.fn();
    const render = (card: JobCard) => act(async () => root.render(<MeetingDetailsSection job={card}
      details={{ ...saved, jobCardVersion: card.version, draftWritesEnabled: true }} user={user}
      mutationPending={false} onDraftChange={dirty} onSave={onSave} />));
    const button = (name: string) => [...container.querySelectorAll('button')].find(el => el.textContent === name)!;
    try {
      await render(typedJob);
      await act(async () => button('Farklı zaman seç').click());
      await act(async () => change(container.querySelector<HTMLInputElement>('#visit-preference')!, '2099-04-15T10:00'));
      await act(async () => change(container.querySelector<HTMLSelectElement>('#visit-time-reason')!, 'OTHER'));
      await act(async () => change(container.querySelector<HTMLTextAreaElement>('#visit-time-note')!, 'Eğitim'));
      if (mode === 'slot' || mode === 'unavailable') await act(async () => button('Tercihi kaydet').click());
      else {
        const next = structuredClone(typedJob);
        next.version = 4;
        const draft = next.workflowContext.submissionReadiness!.draftReadiness!;
        draft.version = 4;
        if (mode === 'fixed') draft.preview!.plan!.fixedAt = fresh.scheduledAt;
        await render(next);
        expect(onSave).not.toHaveBeenCalled();
      }
      expect(dirty).toHaveBeenLastCalledWith(false);
      expect(container.querySelector('.meeting-summary-header button:disabled')).toBeNull();
      expect(button('Tercihi kaydet')).toBeUndefined();
      expect(container.textContent).toContain('Takip planı değişti');
      if (mode === 'fixed') return;
      expect(times).toHaveBeenCalledTimes(2);
      if (mode === 'unavailable') {
        expect(button('Farklı zaman seç')).toBeUndefined();
        expect(button('Zamanı yenile')).toBeUndefined();
        return;
      }
      await act(async () => button('Farklı zaman seç').click());
      expect(container.querySelector('#visit-time-note')).toBeNull();
      if (mode === 'slot') {
        await act(async () => button('Tercihi kaydet').click());
        expect(onSave).toHaveBeenCalledTimes(2);
        expect(onSave.mock.calls[1][0]).toMatchObject({ expectedVersion: 3, timePreference: {
          contextId: fresh.contextId, selectedAt: fresh.scheduledAt, reason: null, explanation: null,
        } });
      }
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps the time choice separate from confirmation and retries the identical preference', async () => {
    const response = { jobCardId: job.id, jobCardVersion: 3, assignedTo: user.id,
      contextId: 'f'.repeat(64), scheduledAt: '2099-04-10T09:00:00.000Z', lastPreference: null };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(response)));
    const onSave = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(saved);
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={{ ...saved, draftWritesEnabled: true }}
      user={user} mutationPending={false} onSave={onSave} />));
    const button = (name: string) => [...container.querySelectorAll('button')].find(el => el.textContent === name)!;
    await act(async () => button('Farklı zaman seç').click());
    expect(button('Rutin planı teyit et').disabled).toBe(true);
    await act(async () => change(container.querySelector<HTMLInputElement>('#visit-preference')!, '2099-04-15T10:00'));
    expect(button('Tercihi kaydet').disabled).toBe(true);
    await act(async () => change(container.querySelector<HTMLSelectElement>('#visit-time-reason')!, 'OTHER'));
    expect(button('Tercihi kaydet').disabled).toBe(true);
    await act(async () => change(container.querySelector<HTMLTextAreaElement>('#visit-time-note')!, '  Eğitim  '));
    await act(async () => button('Tercihi kaydet').click());
    const input = onSave.mock.calls[0][0];
    expect(input).toEqual({ clientActionId: expect.any(String), expectedVersion: 3, timePreference: {
      contextId: response.contextId, reason: 'OTHER', explanation: 'Eğitim',
      selectedAt: new Date('2099-04-15T10:00').toISOString(),
    } });
    await openMeetingDrawer(container);
    await act(async () => button('Aynı işlemi tekrar dene').click());
    expect(onSave.mock.calls[1][0]).toEqual(input);
    vi.unstubAllGlobals();
  });

  it('only confirms the displayed proof on an explicit action and retries the same lost confirmation', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(saved);
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={saved}
      user={user} mutationPending={false} onSave={onSave} />));
    expect(container.textContent).toContain('Yaklaşık 7 gün');
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => container.querySelector<HTMLButtonElement>('.meeting-result-preview button')!.click());
    expect(onSave.mock.calls[0][0]).toEqual({ clientActionId: expect.any(String), expectedVersion: 3,
      draft: { confirmEffect: preview.confirmation } });
    expect(container.querySelector('.meeting-result-preview button')).toBeNull();
    await openMeetingDrawer(container);
    await act(async () => container.querySelector<HTMLButtonElement>('[data-original-retry]')!.click());
    expect(onSave.mock.calls[1][0]).toEqual(onSave.mock.calls[0][0]);
  });

  it('hides old effects while dirty, restores inactive answers and saves only the selected declaration', async () => {
    const onSave = vi.fn().mockResolvedValue(saved);
    await act(async () => root.render(<MeetingDetailsSection job={typedJob} details={saved}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    const select = async (id: string, value: string) =>
      act(async () => change(container.querySelector<HTMLSelectElement>('#meeting-' + id)!, value));
    await select('occurrence', 'NOT_HELD');
    expect(container.textContent).not.toContain('Yaklaşık 7 gün');
    expect(container.textContent).not.toContain('Rutin planı teyit et');
    expect(container.querySelector('#meeting-actual-at')).toBeNull();
    expect(container.querySelector('#meeting-met-contact')).toBeNull();
    await select('occurrence', 'HELD');
    expect(container.querySelector<HTMLSelectElement>('#meeting-observation')?.value).toBe('DECISION_PENDING');
    await select('occurrence', 'NOT_HELD');
    await select('not-held', 'OTHER');
    await act(async () => change(container.querySelector<HTMLTextAreaElement>('#meeting-other')!, 'Hekim ayrıldı.'));
    await act(async () => container.querySelector('form')!.requestSubmit());
    expect(onSave.mock.calls[0][0]).toEqual({ clientActionId: expect.any(String), expectedVersion: 3,
      meetingAt: null, metContactId: null, nextFollowUpAt: null, meetingSummary: 'İlk kayıt',
      draft: { ...savedDeclaration, occurrence: 'NOT_HELD', typedOutcome: null, notHeldReason: 'OTHER',
        otherExplanation: 'Hekim ayrıldı.' } });
  });

  it('renders and commits the compact wheel trigger for the meeting time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-16T10:30:00.000Z'));
    resizeTo(390);
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    const trigger = container.querySelector<HTMLButtonElement>('#meeting-actual-at')!;
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.hasAttribute('name')).toBe(false);
    const before = trigger.textContent;
    await act(async () => trigger.click());
    const hour = container.querySelector<HTMLElement>('[role="spinbutton"][aria-label="Saat"]')!;
    await act(async () => {
      hour.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    const ok = [...container.querySelectorAll<HTMLButtonElement>('.wheel-sheet-actions button')]
      .find((button) => button.textContent === 'Tamam')!;
    await act(async () => ok.click());
    expect(trigger.textContent).not.toBe(before);
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('defaults a null meeting time once to the current local minute', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-07-16T12:34:45.000Z');
    vi.setSystemTime(now);
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    const input = container.querySelector('#meeting-actual-at') as HTMLInputElement;
    expect(input.value).toBe(meetingLocalValue(null, now));

    change(input, '2026-07-16T18:20');
    vi.setSystemTime(new Date('2026-07-16T14:00:00.000Z'));
    await act(async () => root.render(<MeetingDetailsSection job={job} details={{ ...details }}
      user={user} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    expect(input.value).toBe('2026-07-16T18:20');
  });

  it('uses a persisted meeting time instead of the current time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-16T12:34:45.000Z'));
    const persisted = { ...details, meetingAt: '2026-07-15T09:20:00.000Z' };
    await act(async () => root.render(<MeetingDetailsSection job={job} details={persisted}
      user={user} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    expect((container.querySelector('#meeting-actual-at') as HTMLInputElement).value)
      .toBe(meetingLocalValue(persisted.meetingAt));
  });

  it('does not request a save when persisted result values are unchanged', async () => {
    const persisted = {
      ...details, meetingAt: '2026-07-15T09:20:00.000Z', outcome: 'POSITIVE' as const,
      meetingSummary: 'Olumlu görüşme.',
    };
    const onSave = vi.fn();
    await act(async () => root.render(<MeetingDetailsSection job={job} details={persisted}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);

    await act(async () => { (container.querySelector('form') as HTMLFormElement).requestSubmit(); await Promise.resolve(); });
    await settle();

    expect(onSave).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent)
      .toBe('Görüşme sonucunda kaydedilecek bir değişiklik yok.');
  });

  it('saves canonical result fields and keeps the legacy follow-up time out of the primary workflow', async () => {
    const onSave = vi.fn(async (input) => ({ ...details, ...input, jobCardVersion: 4 }));
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    change(container.querySelector('#meeting-actual-at')!, '2026-07-15T12:30');
    change(container.querySelector('#meeting-outcome')!, 'FOLLOW_UP_REQUIRED');
    expect(container.querySelector('#meeting-unsuccessful-reason')).not.toBeNull();
    change(container.querySelector('#meeting-unsuccessful-reason')!, 'REQUESTED_LATER');
    change(container.querySelector('#meeting-summary')!, '  Ürün sunumu yapıldı.  ');
    expect(container.querySelector('#meeting-follow-up-at')).toBeNull();
    expect(container.querySelector('.meeting-result-preview')?.textContent)
      .toContain('Takip gerekiyorsa plan önerisi kontrole gönderirken hazırlanır.');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      clientActionId: 'save-1', expectedVersion: 3, outcome: 'FOLLOW_UP_REQUIRED',
      unsuccessfulReason: 'REQUESTED_LATER',
      meetingSummary: 'Ürün sunumu yapıldı.', nextFollowUpAt: null,
    }));
    expect(new Date(onSave.mock.calls[0]![0].meetingAt as string).toString()).not.toBe('Invalid Date');
  });

  it('keeps the original version and body across canonical refresh, then allows a fresh edit after success', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi', true))
      .mockResolvedValueOnce({ ...details, meetingAt: '2026-07-15T12:30:00.000Z', jobCardVersion: 4 })
      .mockResolvedValueOnce({ ...details, meetingAt: '2026-07-16T12:30:00.000Z', jobCardVersion: 6 });
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    change(container.querySelector('#meeting-actual-at')!, '2026-07-15T12:30');
    change(container.querySelector('#meeting-summary')!, 'Özgün özet');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave.mock.calls[0]![0]).toMatchObject({ expectedVersion: 3, meetingSummary: 'Özgün özet' });
    // Ambiguous failure: original attempt is retained while truth refreshes under it.
    await act(async () => root.render(<MeetingDetailsSection job={{ ...job, version: 4 }} details={{ ...details, jobCardVersion: 4 }} user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', true);
    // Edits are blocked while the result is uncertain; only the original attempt can be retried.
    change(container.querySelector('#meeting-summary')!, 'Değiştirilemez özet');
    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(onSave.mock.calls[1]![0]).toMatchObject({
      clientActionId: onSave.mock.calls[0]![0].clientActionId, expectedVersion: 3, meetingSummary: 'Özgün özet',
    });
    await settle();
    // After reconciliation the form is editable again; a new intent gets a new key and canonical version.
    await act(async () => root.render(<MeetingDetailsSection job={{ ...job, version: 4 }} details={{ ...details, jobCardVersion: 4, meetingSummary: 'Özgün özet' }} user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    expect(container.querySelector('[data-original-retry]')).toBeNull();
    change(container.querySelector('#meeting-actual-at')!, '2026-07-16T12:30');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave.mock.calls[2]![0].clientActionId).not.toBe(onSave.mock.calls[0]![0].clientActionId);
    expect(onSave.mock.calls[2]![0].expectedVersion).toBe(4);
  });

  it('shows the unsuccessful reason selector only for the follow-up-required outcome', async () => {
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user}
      mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-unsuccessful-reason')).toBeNull();

    change(container.querySelector('#meeting-outcome')!, 'NO_DECISION');
    expect(container.querySelector('#meeting-unsuccessful-reason')).toBeNull();

    change(container.querySelector('#meeting-outcome')!, 'FOLLOW_UP_REQUIRED');
    expect(container.querySelector('#meeting-unsuccessful-reason')).not.toBeNull();
  });

  it('accepts exactly 4,000 astral Unicode code points without a UTF-16 maxlength', async () => {
    const onSave = vi.fn(async (input) => ({ ...details, ...input, jobCardVersion: 4 }));
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    const summary = container.querySelector('#meeting-summary') as HTMLTextAreaElement;
    expect(summary.maxLength).toBe(-1);
    change(summary, '😀'.repeat(4_000));
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      meetingSummary: '😀'.repeat(4_000),
    }));
  });

  it('rejects more than 4,000 Unicode code points with an associated field error', async () => {
    const onSave = vi.fn();
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    const summary = container.querySelector('#meeting-summary') as HTMLTextAreaElement;
    change(summary, '😀'.repeat(4_001));
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).not.toHaveBeenCalled();
    expect(summary.getAttribute('aria-invalid')).toBe('true');
    expect(summary.getAttribute('aria-describedby')).toBe('meeting-summary-error');
    expect(container.querySelector('#meeting-summary-error')?.textContent).toContain('4.000');
    expect(container.querySelector('[role="alert"]')).toBe(document.activeElement);
  });

  it('maps only canonical MEETING_NOT_READY field errors to associated controls', async () => {
    const onSave = vi.fn().mockRejectedValue(new ApiError(
      400,
      'MEETING_NOT_READY',
      'Görüşme bilgilerini tamamlayın.',
      false,
      { fieldErrors: {
        meetingAt: 'Gerçekleşme zamanı zorunludur.',
        outcome: 'Sonuç zorunludur.',
        meetingSummary: 'Özet zorunludur.',
        nextFollowUpAt: 'Takip zamanı geçersizdir.',
        hiddenRelation: 'Gizli bilgi',
      } },
    ));
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());

    for (const [controlId, errorId] of [
      ['meeting-actual-at', 'meeting-actual-at-error'],
      ['meeting-outcome', 'meeting-outcome-error'],
      ['meeting-summary', 'meeting-summary-error'],
    ]) {
      const control = container.querySelector(`#${controlId}`);
      expect(control?.getAttribute('aria-invalid')).toBe('true');
      expect(control?.getAttribute('aria-describedby')).toContain(errorId);
      expect(container.querySelector(`#${errorId}`)?.textContent).not.toBe('');
    }
    expect(container.textContent).not.toContain('Gizli bilgi');
    expect(container.querySelector('[role="alert"]')).toBe(document.activeElement);
  });

  it('describes local date-time inputs with the device IANA timezone', async () => {
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details}
      user={user} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(container.querySelector('#meeting-timezone-help')?.textContent)
      .toBe(`Saat dilimi: ${timezone}`);
    expect(container.querySelector('#meeting-actual-at')?.getAttribute('aria-describedby'))
      .toContain('meeting-timezone-help');
  });

  it('keeps a draft on dismiss, resets it on explicit discard, and restores entry focus', async () => {
    const onSave = vi.fn();
    const persisted = { ...details, meetingSummary: 'Kayıtlı özet', outcome: 'POSITIVE' as const };
    await act(async () => root.render(<MeetingDetailsSection job={job} details={persisted} user={user}
      mutationPending={false} onSave={onSave} />));
    const entry = container.querySelector<HTMLButtonElement>('.meeting-summary-header button')!;
    expect(container.querySelector('form')).toBeNull();
    await openMeetingDrawer(container);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Formu kapat');
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Yerel özet'));
    await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('form')).toBeNull();
    expect(document.activeElement).toBe(entry);
    expect(container.querySelector('.meeting-result-more')?.textContent).toContain('Kayıtlı özet');

    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', 'Yerel özet');
    const discard = container.querySelector<HTMLButtonElement>('.meeting-result-actions .secondary-button')!;
    await act(async () => discard.click());
    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', 'Kayıtlı özet');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('blocks every dismiss control while a save runs, then keeps the exact original across dismiss and reopen', async () => {
    let rejectSave!: (error: Error) => void;
    const onSave = vi.fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject; }))
      .mockResolvedValueOnce({ ...details, meetingSummary: 'Kesintideki taslak', jobCardVersion: 4 });
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user}
      mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Kesintideki taslak'));
    await act(async () => container.querySelector<HTMLFormElement>('form')!.requestSubmit());
    const panel = container.querySelector<HTMLElement>('[role="dialog"]')!;
    const close = panel.querySelector<HTMLButtonElement>('button[aria-label="Formu kapat"]')!;
    const backdrop = container.querySelector<HTMLButtonElement>('.form-drawer-backdrop')!;
    const discard = container.querySelector<HTMLButtonElement>('.meeting-result-actions .secondary-button')!;
    for (const control of [close, backdrop, discard]) {
      expect(control.disabled).toBe(true);
      await act(async () => control.click());
    }
    await act(async () => panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[role="dialog"]')).toBe(panel);
    await act(async () => rejectSave(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true)));
    expect(discard.disabled).toBe(true);
    await act(async () => close.click());
    expect(container.querySelector('form')).toBeNull();
    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', 'Kesintideki taslak');
    await act(async () => container.querySelector<HTMLButtonElement>('[data-original-retry]')!.click());
    expect(onSave.mock.calls[1]?.[0]).toBe(onSave.mock.calls[0]?.[0]);
    expect(onSave.mock.calls[1]?.[0]).toMatchObject({ expectedVersion: 3, meetingSummary: 'Kesintideki taslak' });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Görüşme sonucu kaydedildi.');
  });

  it('clears the local editor and frozen attempt when identity or edit scope changes', async () => {
    const onSave = vi.fn().mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true));
    const manager = { ...user, id: 'manager-1', role: 'MANAGER' as const };
    const render = (actor: CurrentUser, canEdit = true) => act(async () =>
      root.render(<MeetingDetailsSection job={job} details={details} user={actor} canEdit={canEdit}
        mutationPending={false} onSave={onSave} />));
    await render(user);
    await openMeetingDrawer(container);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Önceki kullanıcının taslağı'));
    await act(async () => container.querySelector<HTMLFormElement>('form')!.requestSubmit());
    expect(container.querySelector('[data-original-retry]')).not.toBeNull();

    await render(manager);
    expect(container.querySelector('form')).toBeNull();
    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', '');
    expect(container.querySelector('[data-original-retry]')).toBeNull();
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Yönetici taslağı'));
    await render(manager, false);
    expect(container.querySelector('.meeting-summary-header button')).toBeNull();
    await render(manager);
    await openMeetingDrawer(container);
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', '');
  });

  it('clears the local draft when the server definitively refuses access to the write', async () => {
    const onSave = vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'Görüşme düzenleme yetkiniz yok.'));
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user}
      mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Erişim dışı yerel özet'));
    await act(async () => container.querySelector<HTMLFormElement>('form')!.requestSubmit());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Görüşme düzenleme yetkiniz yok.');
    expect(container.querySelector('#meeting-summary')).toHaveProperty('value', '');
    expect(container.querySelector('[data-original-retry]')).toBeNull();
  });

  it('uses semantic read-only results in review-locked states', async () => {
    await act(async () => root.render(<MeetingDetailsSection job={{ ...job, status: 'WAITING_APPROVAL' }}
      details={{ ...details, outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme.' }} user={user}
      mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    expect(container.querySelector('form')).toBeNull(); expect(container.querySelector('dl')).not.toBeNull();
    expect(container.textContent).toContain('Olumlu');
  });

  it('obeys the canonical edit capability instead of deriving NEW as editable', async () => {
    await act(async () => root.render(<MeetingDetailsSection job={{ ...job, status: 'NEW' }}
      details={{ ...details, outcome: 'POSITIVE', meetingSummary: 'Önceden kayıtlı.' }} user={user}
      canEdit={false} mutationPending={false} onSave={vi.fn()} />));
    await openMeetingDrawer(container);
    expect(container.querySelector('form')).toBeNull();
    expect(container.querySelector('dl')).not.toBeNull();
  });

  it('freezes the attempt on status-0 INVALID_RESPONSE from a committed success response', async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz yanıt alındı.', false))
      .mockResolvedValueOnce({ ...details, meetingAt: '2026-07-15T12:30:00.000Z', jobCardVersion: 4 });
    await act(async () => root.render(<MeetingDetailsSection job={job} details={details} user={user} mutationPending={false} onSave={onSave} />));
    await openMeetingDrawer(container);
    change(container.querySelector('#meeting-actual-at')!, '2026-07-15T12:30');
    change(container.querySelector('#meeting-summary')!, 'Özgün özet');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', true);

    await act(async () => (container.querySelector('[data-original-retry]') as HTMLButtonElement).click());
    expect(onSave.mock.calls[1]![0]).toMatchObject({
      clientActionId: onSave.mock.calls[0]![0].clientActionId,
      expectedVersion: onSave.mock.calls[0]![0].expectedVersion,
      meetingSummary: 'Özgün özet',
    });
    await settle();
    expect(container.querySelector('[data-original-retry]')).toBeNull();
  });
});

describe('MeetingDetailsSection post-retry canonical reconciliation', () => {
  let root: Root; let container: HTMLDivElement;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container);
    uuidSeq = 0; Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: vi.fn(() => `recon-${++uuidSeq}`) }); });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); });
  function summaryValue() {
    return (container.querySelector('#meeting-summary') as HTMLTextAreaElement).value;
  }
  async function renderSection(onSave: (input: never) => Promise<MeetingDetails>, jobVersion: number, canonical: MeetingDetails) {
    await act(async () => root.render(<MeetingDetailsSection job={{ ...job, id: canonical.jobCardId, version: jobVersion }}
      details={canonical} user={user} mutationPending={false} onSave={onSave as never} />));
    await openMeetingDrawer(container);
  }
  async function submitDraft(summary: string) {
    change(container.querySelector('#meeting-summary')!, summary);
    await act(async () => { (container.querySelector('form') as HTMLFormElement).requestSubmit(); await Promise.resolve(); });
    await settle();
  }
  async function clickOriginalRetry() {
    await act(async () => { (container.querySelector('[data-original-retry]') as HTMLButtonElement).click(); });
    await settle();
  }

  it('RECON-A: ambiguous -> B -> exact retry success -> B reconciled, then C wins', async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true))
      .mockResolvedValueOnce({ ...details, meetingSummary: 'Özgün özet', jobCardVersion: 4 });
    await renderSection(onSave, 3, details);
    await submitDraft('Özgün özet');
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();

    // Canonical B arrives while the attempt is unresolved (e.g. realtime refresh).
    await renderSection(onSave, 4, { ...details, meetingSummary: 'Eşzamanlı özet', jobCardVersion: 4 });
    expect(summaryValue()).toBe('Özgün özet');
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', true);
    expect(container.querySelector('[data-original-retry]')).toBeTruthy();

    await clickOriginalRetry();
    expect(onSave).toHaveBeenCalledTimes(2);
    // Exact original retry: same reference, same id, same version, same payload.
    expect(onSave.mock.calls[1]![0]).toBe(onSave.mock.calls[0]![0]);
    expect(onSave.mock.calls[1]![0]).toMatchObject({
      clientActionId: 'recon-1', expectedVersion: 3, meetingSummary: 'Özgün özet',
    });
    await openMeetingDrawer(container);
    // Deferred canonical B becomes visible after resolution.
    expect(summaryValue()).toBe('Eşzamanlı özet');
    expect(container.querySelector('[data-original-retry]')).toBeNull();

    // A newer canonical C (parent refreshTruth after onSave) must win; no snapback to B.
    await renderSection(onSave, 5, { ...details, meetingSummary: 'Taze özet', jobCardVersion: 5 });
    expect(summaryValue()).toBe('Taze özet');
  });

  it('RECON-B: a definitive validation rejection keeps the draft and reconciles untouched fields', async () => {
    const original = { ...details, outcome: 'POSITIVE' as const, meetingAt: '2026-07-15T09:20:00.000Z' };
    const canonical = { ...original, outcome: 'NO_DECISION' as const, meetingSummary: 'Eşzamanlı özet',
      meetingAt: '2026-07-16T10:30:00.000Z', jobCardVersion: 4 };
    const onSave = vi.fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Görüşme sonucu doğrulanamadı.', false))
      .mockResolvedValueOnce({ ...canonical, meetingSummary: 'Özgün özet', jobCardVersion: 5 });
    await renderSection(onSave, 3, original);
    await submitDraft('Özgün özet');
    await renderSection(onSave, 4, canonical);
    expect(summaryValue()).toBe('Özgün özet');

    await clickOriginalRetry();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1]?.[0]).toBe(onSave.mock.calls[0]?.[0]);
    expect(container.querySelector('[data-original-retry]')).toBeNull();
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', false);
    expect(summaryValue()).toBe('Özgün özet');
    expect(container.querySelector('#meeting-outcome')).toHaveProperty('value', 'NO_DECISION');
    expect(container.querySelector('.detail-feedback details')?.textContent).toContain('Eşzamanlı özet');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Görüşme sonucu doğrulanamadı.');

    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).toHaveBeenCalledTimes(3);
    expect(onSave.mock.calls[2]?.[0]).toMatchObject({
      expectedVersion: 4, meetingSummary: 'Özgün özet', outcome: 'NO_DECISION', meetingAt: canonical.meetingAt,
    });
    expect(onSave.mock.calls[2]?.[0].clientActionId).not.toBe(onSave.mock.calls[0]?.[0].clientActionId);
    expect(container.querySelector('.detail-feedback details')).toBeNull();
  });

  it('RECON-C: definitive rejection without deferred canonical preserves the user draft', async () => {
    const onSave = vi.fn()
      .mockRejectedValue(new ApiError(400, 'VALIDATION_ERROR', 'Görüşme özeti geçersiz.', false));
    await renderSection(onSave, 3, details);
    await submitDraft('Kullanıcı taslağı');

    // No canonical update arrived while the attempt existed: X must survive.
    expect(container.querySelector('[data-original-retry]')).toBeNull();
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', false);
    expect(summaryValue()).toBe('Kullanıcı taslağı');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Görüşme özeti geçersiz.');
  });

  it('RECON-D: latest deferred canonical wins (B then C while ambiguous)', async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true))
      .mockResolvedValueOnce({ ...details, meetingSummary: 'Özgün özet', jobCardVersion: 4 });
    await renderSection(onSave, 3, details);
    await submitDraft('Özgün özet');
    await renderSection(onSave, 4, { ...details, meetingSummary: 'B özeti', jobCardVersion: 4 });
    await renderSection(onSave, 5, { ...details, meetingSummary: 'C özeti', jobCardVersion: 5 });

    await clickOriginalRetry();
    await openMeetingDrawer(container);
    expect(summaryValue()).toBe('C özeti');
  });

  it('F10: preserves unsaved fields across versions and refreshes untouched fields', async () => {
    const onSave = vi.fn().mockResolvedValue(details);
    const original = { ...details, meetingAt: '2026-07-15T09:20:00.000Z', meetingSummary: 'İlk özet' };
    await renderSection(onSave, 3, original);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Yerel taslak'));
    await renderSection(onSave, 4, { ...original, jobCardVersion: 4 });
    expect(summaryValue()).toBe('Yerel taslak');
    await renderSection(onSave, 5, {
      ...original, jobCardVersion: 5, meetingSummary: 'Sunucudaki son özet', outcome: 'NO_DECISION',
      meetingAt: '2026-07-15T09:45:37.123Z',
    });
    expect(summaryValue()).toBe('Yerel taslak');
    expect(container.querySelector('#meeting-outcome')).toHaveProperty('value', 'NO_DECISION');
    expect(container.textContent).toContain('Kayıt değişti');
    expect(container.textContent).toContain('Sunucudaki son özet');
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      expectedVersion: 5, meetingSummary: 'Yerel taslak', outcome: 'NO_DECISION', meetingAt: '2026-07-15T09:45:37.123Z',
    });
  });

  it('F10: preserves a changed reason with its outcome and an explicitly cleared meeting time', async () => {
    const onSave = vi.fn();
    const original = { ...details, outcome: 'FOLLOW_UP_REQUIRED' as const,
      unsuccessfulReason: 'OTHER' as const, meetingAt: '2026-07-15T09:20:00.000Z' };
    await renderSection(onSave, 3, original);
    await act(async () => {
      change(container.querySelector('#meeting-unsuccessful-reason')!, 'REQUESTED_LATER');
      change(container.querySelector('#meeting-actual-at')!, '');
    });
    await renderSection(onSave, 4, { ...original, jobCardVersion: 4, outcome: 'POSITIVE',
      unsuccessfulReason: null, meetingAt: '2026-07-16T09:20:00.000Z' });
    expect(container.querySelector('#meeting-outcome')).toHaveProperty('value', 'FOLLOW_UP_REQUIRED');
    expect(container.querySelector('#meeting-unsuccessful-reason')).toHaveProperty('value', 'REQUESTED_LATER');
    expect(container.querySelector('#meeting-actual-at')).toHaveProperty('value', '');
  });

  it('F10: saving a local summary keeps the refreshed not-held time empty', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T11:00:00.000Z'));
    const onSave = vi.fn().mockResolvedValue(details);
    await renderSection(onSave, 3, { ...details, meetingAt: '2026-11-25T11:00:00.000Z', outcome: 'POSITIVE' });
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Yerel taslak'));
    await renderSection(onSave, 4, {
      ...details, jobCardVersion: 4, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'CUSTOMER_UNREACHABLE',
    });
    expect(container.querySelector('#meeting-actual-at')).toHaveProperty('value', '');
    await act(async () => (container.querySelector('form') as HTMLFormElement).requestSubmit());
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      expectedVersion: 4, meetingSummary: 'Yerel taslak', meetingAt: null, nextFollowUpAt: null,
      outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'CUSTOMER_UNREACHABLE',
    });
  });

  it('F10: an edit reverted to the saved value follows the next refresh', async () => {
    const onSave = vi.fn();
    await renderSection(onSave, 3, details);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'Geçici taslak'));
    await act(async () => change(container.querySelector('#meeting-summary')!, ''));
    await renderSection(onSave, 4, { ...details, jobCardVersion: 4, meetingSummary: 'Yeni özet' });
    expect(summaryValue()).toBe('Yeni özet');
    expect(container.textContent).not.toContain('Kayıt değişti');
  });

  it('F10: switching cards at the same version opens the new card with a clean form', async () => {
    const onSave = vi.fn();
    await renderSection(onSave, 3, details);
    await act(async () => change(container.querySelector('#meeting-summary')!, 'İlk kartın taslağı'));
    await renderSection(onSave, 4, { ...details, jobCardVersion: 4 });
    await renderSection(onSave, 4, { ...details, jobCardId: 'job-2', jobCardVersion: 4, meetingSummary: 'İkinci kart' });
    expect(summaryValue()).toBe('İkinci kart');
    expect(container.textContent).not.toContain('Kayıt değişti');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('F10: keeps the draft when a deferred refresh resolves with a version conflict', async () => {
    const onSave = vi.fn()
      .mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'Bağlantı kesildi.', true))
      .mockRejectedValueOnce(new ApiError(409, 'VERSION_CONFLICT', 'Kayıt değişti.', false));
    await renderSection(onSave, 3, details);
    await submitDraft('Yerel taslak');
    await renderSection(onSave, 4, { ...details, jobCardVersion: 4, meetingSummary: 'Sunucudaki son özet' });
    await clickOriginalRetry();
    expect(onSave.mock.calls[1]![0]).toBe(onSave.mock.calls[0]![0]);
    expect(summaryValue()).toBe('Yerel taslak');
    expect(container.querySelector('details')?.textContent).toContain('Sunucudaki son özet');
    expect(container.querySelector('form fieldset')).toHaveProperty('disabled', false);
  });

  it('RECON-E: ordinary canonical update without an attempt still syncs immediately', async () => {
    const onSave = vi.fn();
    await renderSection(onSave, 3, details);
    await renderSection(onSave, 4, { ...details, meetingSummary: 'Doğrudan özet', jobCardVersion: 4 });
    expect(summaryValue()).toBe('Doğrudan özet');
  });

  it('renders drawer footer actions in DOM order (Cancel before Save)', async () => {
    const onSave = vi.fn();
    await renderSection(onSave, 3, details);
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.meeting-result-form .form-actions.meeting-result-actions button'),
    );
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Görüşme sonucunu kaydet']);
    expect(buttons[0]?.className).toContain('secondary-button');
    expect(buttons[1]?.className).toContain('primary-button');
  });
});
