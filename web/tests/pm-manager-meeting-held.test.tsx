/** @vitest-environment jsdom */
import { unloadBlocked } from './unsaved-guard-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { deriveJobWorkflowPresentation } from '../src/jobs/job-workflow-presentation';
import type {
  AssignmentOffer,
  JobCard,
  JobCardChangeRequest,
  MeetingDetails,
} from '../src/jobs/jobs-api';
import {
  buildManagerRecoveryPlan,
  buildManagerRecoveryPreview,
} from '../src/jobs/manager-recovery-policy';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import { isoInstantToLocalDateTime, localDateTimeToIso } from '../src/jobs/scheduling';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const ACCEPTED_AT = '2026-12-01T08:00:00.000Z';
const SCHEDULED_START = '2026-12-01T09:00:00.000Z';
const SCHEDULED_END = '2026-12-01T10:00:00.000Z';
const NOW_ISO = '2026-12-01T12:30:00.000Z';

const managerUser: CurrentUser = {
  id: 'manager-1',
  organizationId: 'org-1',
  name: 'Murat Yönetici',
  email: 'manager@servora.local',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffList: StaffMember[] = [
  {
    user: {
      id: 'staff-1',
      organizationId: 'org-1',
      name: 'Ayşe Personel',
      email: 'ayse@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-1', phone: null, jobTitle: 'Satış Temsilcisi', notes: null },
  },
  {
    user: {
      id: 'staff-2',
      organizationId: 'org-1',
      name: 'Mehmet Personel',
      email: 'mehmet@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-2', phone: null, jobTitle: 'Saha Uzmanı', notes: null },
  },
];

function makeChangeRequest(overrides: Partial<JobCardChangeRequest> = {}): JobCardChangeRequest {
  return {
    id: 'cr-1',
    reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Görüşme sonrası erteleme talebi açıldı.',
    requestedAt: '2026-12-01T10:30:00.000Z',
    requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    ...overrides,
  };
}

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-12-01T07:00:00.000Z',
    acceptanceDueAt: '2026-12-01T08:00:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-12-01T07:20:00.000Z',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka ziyaret var.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-12-02T10:00:00.000Z',
    proposedScheduledEndsAt: '2026-12-02T11:00:00.000Z',
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  const status = overrides.status ?? 'ACCEPTED';
  return {
    id: 'job-1',
    organizationId: 'org-1',
    title: 'ABC Klinik Ziyareti',
    description: 'Ürün sunumu.',
    type: 'SALES_MEETING',
    engagementKind: 'CUSTOMER_VISIT',
    status,
    priority: 'normal',
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'ABC Klinik' },
    contact: null,
    dueDate: null,
    scheduledAt: SCHEDULED_START,
    scheduledEndsAt: SCHEDULED_END,
    version: 3,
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
    changeRequest: makeChangeRequest(),
    assignmentOffer: null,
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['START', 'CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
      lifecycle: {
        ...workflowContext.lifecycle,
        acceptedAt: ACCEPTED_AT,
        acceptedBy: { id: 'staff-1', name: 'Ayşe Personel' },
      },
    },
    ...overrides,
  };
}

function present(job: JobCard, meetingDetails: MeetingDetails | null = null) {
  return deriveJobWorkflowPresentation({
    job,
    user: managerUser,
    workflowContext: job.workflowContext,
    deliveryItems: [],
    meetingDetails,
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe('PM PR-2 W3: Manager MEETING_HELD decision policy', () => {
  it('removes same-time transfer only when a protected reset requires an open request to close', () => {
    const decisions = (job: JobCard, resetCheck: boolean) =>
      buildManagerRecoveryPlan({ job, presentation: present(job), resetCheck }).options.map(option => option.id);
    expect(decisions(makeJob(), true)).not.toContain('REASSIGN_KEEP_TIME');
    expect(decisions(makeJob(), true)).toContain('REASSIGN_AND_RESCHEDULE');
    expect(decisions(makeJob(), false)).toContain('REASSIGN_KEEP_TIME');
    expect(decisions(makeJob({ changeRequest: null }), true)).toContain('REASSIGN_KEEP_TIME');
  });

  it('omits MEETING_HELD when meetingHeldDecisionAvailable is false (identical to baseline)', () => {
    const scenarios = [
      makeJob({ meetingHeldDecisionAvailable: false }),
      makeJob({
        meetingHeldDecisionAvailable: false,
        changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_CHANGED_MIND' }),
      }),
      makeJob({
        meetingHeldDecisionAvailable: false,
        changeRequest: makeChangeRequest({ reasonCode: 'WRONG_PRODUCT' }),
      }),
      makeJob({
        meetingHeldDecisionAvailable: false,
        status: 'NEW',
        assignmentOffer: makeOffer(),
      }),
    ];

    for (const job of scenarios) {
      const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });
      expect(plan.options.some((o) => o.id === 'MEETING_HELD')).toBe(false);
    }
  });

  it('includes MEETING_HELD only from server fact, never recommended/suggestedByStaff/destructive/preselected, before ACKNOWLEDGED_ONLY and REJECT_CHANGE_REQUEST', () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });
    const ids = plan.options.map((o) => o.id);

    expect(ids).toContain('MEETING_HELD');
    const meetingHeldIdx = ids.indexOf('MEETING_HELD');
    expect(meetingHeldIdx).toBeLessThan(ids.indexOf('ACKNOWLEDGED_ONLY'));
    expect(meetingHeldIdx).toBeLessThan(ids.indexOf('REJECT_CHANGE_REQUEST'));

    const option = plan.options[meetingHeldIdx]!;
    expect(option.label).toBe('Görüşme gerçekleşti, sonuç kaydı bekleniyor');
    expect(option.description.length).toBeGreaterThan(10);
    expect(option.recommended).toBe(false);
    expect(option.suggestedByStaff).toBe(false);
    expect(option.destructive).toBe(false);
    expect(plan.recommendedId).not.toBe('MEETING_HELD');
    expect(plan.defaultSelectedId).not.toBe('MEETING_HELD');

    // Even when MEETING_HELD is the first non-CANCEL option (e.g. manager has only RESOLVE_CHANGE_REQUEST + CANCEL),
    // it must never be recommended or preselected.
    const resolveOnlyJob = makeJob({
      meetingHeldDecisionAvailable: true,
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['CANCEL'],
        allowedActions: ['RESOLVE_CHANGE_REQUEST'],
        lifecycle: { ...workflowContext.lifecycle, acceptedAt: ACCEPTED_AT },
      },
    });
    const resolveOnlyPlan = buildManagerRecoveryPlan({
      job: resolveOnlyJob,
      presentation: present(resolveOnlyJob),
    });
    expect(resolveOnlyPlan.options[0]?.id).toBe('MEETING_HELD');
    expect(resolveOnlyPlan.recommendedId).toBe('ACKNOWLEDGED_ONLY');
    expect(resolveOnlyPlan.defaultSelectedId).toBe('ACKNOWLEDGED_ONLY');
    expect(resolveOnlyPlan.options.find((o) => o.id === 'MEETING_HELD')?.recommended).toBe(false);
  });

  it('builds neutral info İşlem sonucu preview for MEETING_HELD', () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    const preview = buildManagerRecoveryPreview({
      job,
      selectedDecisionId: 'MEETING_HELD',
      hasRecoveryOffer: false,
      hasOpenChangeRequest: true,
    });

    expect(preview.tone).toBe('info');
    expect(preview.requestDisposition).toBe('Talep “Görüşme gerçekleşti” olarak kapatılacak.');
    expect(preview.effects).toEqual(['Personelin görüşme sonucunu ayrıca kaydetmesi beklenir.']);
    expect(preview.nonEffects.join(' ')).toContain('İş durumu, planlanan zaman, atama teklifi ve gecikme kaydı değişmez.');
  });
});

describe('PM PR-2 W3: ManagerRecoveryDrawer & JobDetailScreen MEETING_HELD flow', () => {
  let host: HTMLDivElement;
  let root: Root;
  let uuidSeq = 0;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW_ISO));
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('min-width'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    uuidSeq = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: vi.fn(() => `pm-action-${++uuidSeq}`),
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function outcomePanel(failure: 'conflict' | 'unknown' | 'success' | 'ack', resetCheck = true) {
    const onUnknownOutcome = vi.fn(), onChanged = vi.fn(), onCommitted = vi.fn().mockResolvedValue(undefined);
    const writes: Record<string, unknown>[] = [];
    let version = 3;
    const section = () => <ManagerRecoverySection
      job={makeJob({ outcomeReader: true, version })}
      user={managerUser}
      onCommitted={onCommitted}
      onActionStart={vi.fn()}
      onRefresh={async () => true}
      onUnknownOutcome={onUnknownOutcome}
      onReassigned={vi.fn()}
      onChanged={onChanged}
      loadStaffFn={vi.fn().mockResolvedValue(staffList)}
    />;
    vi.stubGlobal('fetch',vi.fn(async (input:RequestInfo|URL,init?:RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'PATCH' || method === 'POST') {
        writes.push(JSON.parse(String(init?.body)));
        if (failure === 'ack') return json({ code:'PAST_START_ACKNOWLEDGEMENT_REQUIRED',message:'Onay gerekli.' },409);
        if (failure === 'unknown') throw new TypeError('offline');
        if (failure === 'conflict' && writes.length === 1)
          return json({code:'VERSION_CONFLICT',message:'Değişti.'},409);
        return json({phase:'CLOSED'});
      }
      if (String(input).includes('outcome-review')) return json({
        actions:failure==='ack' ? [] : ['RETURN'], resetCheck, jobVersion:version, reviewId:'review',
        reviewVersion:version, proof:'proof-'+version,phase:'AWAITING_MANAGER',kind:'PRIOR_CYCLE',items:[],reason:null,
      });
      return json({items:[]});
    }));
    await act(async()=>root.render(section()));
    async function click(selector:string) {
      const target = host.querySelector<HTMLElement>(selector);
      expect(target,selector).toBeTruthy();
      await act(async()=>target!.click());
      await settle();
    }
    await click('[data-manager-recovery-trigger]');
    expect(host.querySelector('input[name=manager-recovery-decision]:checked')).toBeNull();
    if (failure!=='ack') {
      await click('[data-outcome-choice=RETURN]');
      await click('[data-recovery-submit]');
      await act(async()=>setNativeValue(host.querySelector('[data-outcome-fields] textarea')!, 'Taslak'));
    }
    return {click,writes,onUnknownOutcome,onCommitted,onChanged, update:async()=>{
      version++;
      await act(async()=>root.render(section()));
      await settle();
    }};
  }

  async function resetConflict(
    reason: 'MEETING_EVIDENCE_EXISTS' | 'MEETING_RESET_CONFIRMATION_REQUIRED',
    missingOnRefresh = false,
  ) {
    const evidence = reason === 'MEETING_EVIDENCE_EXISTS';
    const message = evidence ? 'Kayıtlı görüşme bilgisi var.' : 'Yeni zamanla birlikte açık talebi sonuçlandırın.';
    const writes: Record<string, unknown>[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let reads = 0;
    const job = makeJob({ outcomeReader: true, version: 3 });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') {
        writes.push(JSON.parse(String(init.body)));
        if (writes.length === 1) return json({ code: 'VERSION_CONFLICT', error: message, details: { reason } }, 409);
        return json({ ...job, status: 'NEW', version: 4, changeRequest: null });
      }
      if (String(input).includes('outcome-review')) {
        const refresh = ++reads > 1;
        if (refresh) await gate;
        if (refresh && missingOnRefresh) return json({ code: 'NOT_FOUND', error: 'Bulunamadı.' }, 404);
        return json({
          actions: [], resetCheck: evidence || refresh, jobVersion: 3, reviewId: null,
          reviewVersion: 0, proof: 'proof', phase: null, kind: null, items: [], reason: null,
        });
      }
      return json({ items: [] });
    }));
    await act(async () => root.render(<ManagerRecoverySection
      job={job} user={managerUser} onRefresh={async () => true}
      onCommitted={vi.fn().mockResolvedValue(undefined)} onActionStart={vi.fn()}
      onUnknownOutcome={vi.fn()} onReassigned={vi.fn()} onChanged={vi.fn()}
    />));
    async function click(selector: string) {
      const target = host.querySelector<HTMLElement>(selector);
      expect(target, selector).toBeTruthy();
      await act(async () => target!.click());
      await settle();
    }
    await click('[data-manager-recovery-trigger]');
    await click('input[value=RESCHEDULE]');
    if (evidence) await click('input[value=NO]');
    const draft = isoInstantToLocalDateTime('2026-12-02T11:00:00.000Z');
    await act(async () => setNativeValue(host.querySelector('input[name=scheduledAt]')!, draft));
    await click('[data-recovery-submit]');
    expect(writes).toHaveLength(1);
    const reload = Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
      .find(b => b.textContent === 'En güncel bilgileri yükle');
    const alert = host.querySelector('[data-recovery-submit-error]')?.textContent;
    return { click, writes, draft, reload, release, message, alert, reads: () => reads };
  }

  it('keeps decisions available when saved meeting evidence prevents a reset', async () => {
    const { click, reload, writes, message } = await resetConflict('MEETING_EVIDENCE_EXISTS');
    expect(host.querySelector('[data-recovery-submit-error]')?.textContent).toContain(message);
    expect(reload).toBeUndefined();
    expect(host.querySelector('[data-recovery-submit]')).toBeTruthy();
    await click('input[value=ACKNOWLEDGED_ONLY]');
    expect(host.querySelector('[data-recovery-fields=ACKNOWLEDGED_ONLY]')).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it('settles a missing same-version review without submitting or leaving a perpetual loading state', async () => {
    const { reload, writes, release } = await resetConflict('MEETING_RESET_CONFIRMATION_REQUIRED', true);
    await act(async () => reload!.click());
    await act(async () => release());
    await settle();
    expect(host.textContent).toContain('Sonuç seçeneklerini yeniden yükle');
    expect(host.textContent).not.toContain('Güncel bilgiler yükleniyor');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit]')?.disabled).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it('fences same-version retries until the refreshed review and explicit confirmation arrive', async () => {
    const { click, reload, writes, release, draft, message, alert, reads } =
      await resetConflict('MEETING_RESET_CONFIRMATION_REQUIRED');
    expect(alert).toContain(message);
    expect(reload).toBeTruthy();
    await act(async () => reload!.click());
    await settle();
    expect(reads()).toBe(2);
    const submit = host.querySelector<HTMLButtonElement>('[data-recovery-submit]')!;
    expect(submit.disabled).toBe(true);
    await click('[data-recovery-submit]');
    expect(submit.textContent).toContain('Güncel bilgiler yükleniyor');
    expect(document.activeElement).not.toBe(submit);
    expect(host.querySelector<HTMLInputElement>('input[value=RESCHEDULE]')?.checked).toBe(true);
    expect(host.querySelector<HTMLInputElement>('input[name=scheduledAt]')?.value).toBe(draft);
    await act(async () => {
      submit.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(writes).toHaveLength(1);
    await act(async () => release());
    await settle();
    expect(host.textContent).toContain('Görüşme gerçekleşti mi?');
    expect(submit.disabled).toBe(true);
    await click('input[value=NO]');
    expect(host.querySelector<HTMLInputElement>('input[name=scheduledAt]')?.value).toBe(draft);
    expect(submit.disabled).toBe(false);
    await click('[data-recovery-submit]');
    expect(writes).toHaveLength(2);
    expect(writes[0]).not.toHaveProperty('meetingNotHeld');
    expect(writes[1]).toMatchObject({
      expectedVersion: 3, meetingNotHeld: true, scheduledAt: '2026-12-02T11:00:00.000Z',
      changeRequestResolution: { changeRequestId: 'cr-1', resolution: 'RESCHEDULED' },
    });
  });

  it('preserves optional resolution when the server does not require confirmation', async () => {
    const { click, writes } = await outcomePanel('ack', false);
    await click('input[value=RESCHEDULE]');
    expect(host.querySelector('input[name=meeting-held-before-reset]')).toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[name=resolveChangeRequest]')?.checked).toBe(false);
    await act(async () => {
      setNativeValue(host.querySelector('input[name=scheduledAt]')!, isoInstantToLocalDateTime('2026-12-02T11:00:00.000Z'));
    });
    await click('[data-recovery-submit]');
    expect(writes).toHaveLength(1);
    expect(writes[0]).not.toHaveProperty('meetingNotHeld');
    expect(writes[0]).not.toHaveProperty('changeRequestResolution');
  });

  it('requires a negative answer and resolves the request when changing staff and time together', async () => {
    const { click, writes } = await outcomePanel('ack');
    expect(host.querySelector('input[value=REASSIGN_KEEP_TIME]')).toBeNull();
    await click('input[value=REASSIGN_AND_RESCHEDULE]');
    const submit = host.querySelector<HTMLButtonElement>('[data-recovery-submit]')!;
    expect(submit.disabled).toBe(true);
    const answers = host.querySelectorAll<HTMLInputElement>('input[name=meeting-held-before-reset]');
    await act(async () => answers[2]!.click());
    expect(submit.disabled).toBe(true);
    expect(host.querySelector('input[name=scheduledAt]')).toBeNull();
    await act(async () => answers[1]!.click());
    await settle();
    expect(host.querySelector('input[name=resolveChangeRequest]')).toBeNull();
    expect(host.querySelector('[data-recovery-preview]')?.textContent).toContain('“Yeniden planlandı” olarak kapatılacak');
    await act(async () => {
      setNativeValue(host.querySelector('select[name=assignedTo]')!, 'staff-2');
      setNativeValue(host.querySelector('input[name=scheduledAt]')!, isoInstantToLocalDateTime('2026-12-02T11:00:00.000Z'));
    });
    await click('[data-recovery-submit]');
    expect(writes).toMatchObject([{
      assignedTo: 'staff-2', meetingNotHeld: true,
      changeRequestResolution: { changeRequestId: 'cr-1', resolution: 'RESCHEDULED' },
    }]);
  });

  it('retains the negative meeting declaration across the past-start acknowledgement',async()=>{
    const {click,writes}=await outcomePanel('ack');
    await click('input[value=RESCHEDULE]');
    const submit = host.querySelector<HTMLButtonElement>('[data-recovery-submit]')!;
    expect(submit.disabled).toBe(true);
    await click('input[name=meeting-held-before-reset]:nth-of-type(1)');
    expect(submit.disabled).toBe(true); // first option is not permission to reset
    await click('[data-recovery-submit]');
    expect(writes).toHaveLength(0);
    await act(async()=>{
      host.querySelectorAll<HTMLInputElement>('input[name=meeting-held-before-reset]')[1]!.click();
    });
    expect(submit.disabled).toBe(false);
    expect(host.querySelector('input[name=resolveChangeRequest]')).toBeNull();
    await act(async()=>{
      setNativeValue(host.querySelector('input[name=scheduledAt]')!,isoInstantToLocalDateTime('2026-12-01T11:00:00.000Z'));
    });
    await click('[data-recovery-submit]');
    expect(writes).toHaveLength(1);
    const code = host.querySelector<HTMLSelectElement>('#past-start-ack-code')!;
    await act(async()=>{
      setNativeValue(code,code.options[1]!.value);
      setNativeValue(host.querySelector('#past-start-ack-text')!,'Müşteriye soruldu');
    });
    await click('[data-past-start-acknowledgement] button[type=submit]');
    expect(writes.map(w=>w.meetingNotHeld)).toEqual([true,true]);
    for (const write of writes) {
      expect(write.changeRequestResolution).toEqual({ changeRequestId: 'cr-1', resolution: 'RESCHEDULED' });
    }
  });

  it('exits the manager panel on ambiguous outcome without retry or success receipt',async()=>{
    const {click,writes,onUnknownOutcome,onCommitted,onChanged}=await outcomePanel('unknown');
    await click('[data-outcome-submit]');
    expect(writes).toHaveLength(1);
    expect(onUnknownOutcome).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-manager-recovery-form]')).toBeNull();
    expect(onCommitted).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('preserves the text during a conflict and rebinds only after explicit adoption and selection',async()=>{
    const {click,writes,onChanged,update}=await outcomePanel('conflict');
    await click('[data-outcome-submit]');
    const draft=host.querySelector<HTMLTextAreaElement>('[data-outcome-fields] textarea')!;
    expect(draft.value).toBe('Taslak');
    expect(draft.matches(':disabled')).toBe(true);
    await update();
    expect(draft.isConnected).toBe(true);
    const reload = Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes('En güncel bilgileri yükle'))!;
    await act(async()=>reload.click());
    await settle();
    expect(host.querySelector('[data-outcome-submit]')).toBeNull();
    await click('[data-outcome-choice=RETURN]');
    await click('[data-recovery-submit]');
    expect(host.querySelector<HTMLTextAreaElement>('[data-outcome-fields] textarea')!.value).toBe('Taslak');
    expect(writes).toHaveLength(1);
    await click('[data-outcome-submit]');
    expect(writes[1]).toMatchObject({jobVersion:4,reviewVersion:4,proof:'proof-4',reason:'Taslak'});
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it('shows only MEETING_HELD fields when selected, enforces required + acceptedAt..now bounds, and hides other fields', async () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    const meetingHeldRadio = form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!;
    expect(meetingHeldRadio.checked).toBe(false);
    expect(form.querySelector('input[name="manager-recovery-decision"]:checked')).toBeNull();
    expect(form.querySelector('input[name="manager-recovery-decision"]')).toBe(meetingHeldRadio);

    await act(async () => {
      meetingHeldRadio.click();
    });
    await settle();

    const timeInput = form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!;
    const noteInput = form.querySelector<HTMLTextAreaElement>('textarea[name="meetingHeldNote"]')!;
    expect(timeInput).not.toBeNull();
    expect(noteInput).not.toBeNull();
    expect(timeInput.required).toBe(true);
    expect(noteInput.required).toBe(false);
    expect(timeInput.min).toBe(isoInstantToLocalDateTime(ACCEPTED_AT));
    expect(timeInput.max).toBe(isoInstantToLocalDateTime(NOW_ISO));

    expect(unloadBlocked()).toBe(false);
    await act(async () => setNativeValue(noteInput, 'Uzun görüşme gerekçesi'));
    expect(unloadBlocked()).toBe(true);
    await act(async () => setNativeValue(noteInput, ''));
    expect(unloadBlocked()).toBe(false);

    // Other decisions' conditional fields are absent
    expect(form.querySelector('textarea[name="rejectNote"]')).toBeNull();
    expect(form.querySelector('textarea[name="acknowledgeNote"]')).toBeNull();
    expect(form.querySelector('select[name="assignedTo"]')).toBeNull();
    expect(form.querySelector('input[name="title"]')).toBeNull();

    // Missing time validation
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(form.textContent).toContain('Görüşmenin yapıldığı zaman zorunludur.');
    expect(document.activeElement).toBe(timeInput);

    // Before acceptedAt validation
    await act(async () => {
      setNativeValue(timeInput, isoInstantToLocalDateTime('2026-12-01T07:55:00.000Z'));
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(form.textContent).toContain('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');

    // Future (> now) validation
    await act(async () => {
      setNativeValue(timeInput, isoInstantToLocalDateTime('2026-12-01T12:35:00.000Z'));
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(form.textContent).toContain('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');
  });

  it('submits exact MEETING_HELD payload once on JobDetailScreen, renders ManagerRecoverySection (never legacy panel), and shows neutral detail-feedback-info receipt', async () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    const postBodies: Array<Record<string, unknown>> = [];
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    const expectedIso = localDateTimeToIso(chosenLocal);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
      if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        postBodies.push(body);
        return json({
          jobCardId: 'job-1',
          changeRequestId: 'cr-1',
          resolution: 'MEETING_HELD',
          resolvedAt: NOW_ISO,
          reportedMeetingAt: expectedIso,
        });
      }
      if (url.split('?')[0] === '/api/job-cards/job-1') {
        return json(
          postBodies.length > 0
            ? {
                ...job,
                version: 4,
                changeRequest: null,
                meetingHeldDecisionAvailable: false,
                meetingHeldDeclaration: {
                  changeRequestId: 'cr-1',
                  reportedMeetingAt: expectedIso,
                  declaredBy: { id: managerUser.id, name: managerUser.name },
                  declaredAt: NOW_ISO,
                  note: 'Müşteriyle görüşme teyit edildi.',
                },
              }
            : job,
        );
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />,
      );
    });
    await settle();

    // Manager sees ManagerRecoverySection and NEVER legacy ChangeRequests management panel
    expect(host.querySelector('[data-manager-recovery="true"]')).not.toBeNull();
    expect(host.querySelector('[data-change-request="management"]')).not.toBeNull();
    expect(host.querySelector('[data-change-request="management-closed"]')).toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    await act(async () => {
      setNativeValue(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!, chosenLocal);
      setNativeValue(
        form.querySelector<HTMLTextAreaElement>('textarea[name="meetingHeldNote"]')!,
        '  Müşteriyle görüşme teyit edildi.  ',
      );
    });
    await settle();

    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      clientActionId: 'pm-action-1',
      resolution: 'MEETING_HELD',
      reportedMeetingAt: expectedIso,
      note: 'Müşteriyle görüşme teyit edildi.',
    });

    const feedback = host.querySelector('[data-job-detail-section="feedback"]')!;
    expect(feedback.classList.contains('detail-feedback-info')).toBe(true);
    expect(feedback.classList.contains('detail-feedback-confirmed')).toBe(false);
    expect(feedback.textContent).toContain(
      'Talep kapatıldı: görüşme gerçekleşti. Sonuç kaydı personelden bekleniyor.',
    );
  });

  it('sends note: null when optional note is omitted', async () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    const postBodies: Array<Record<string, unknown>> = [];
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    const expectedIso = localDateTimeToIso(chosenLocal);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          postBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return json({
            jobCardId: 'job-1',
            changeRequestId: 'cr-1',
            resolution: 'MEETING_HELD',
            resolvedAt: NOW_ISO,
            reportedMeetingAt: expectedIso,
          });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    await act(async () => {
      setNativeValue(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!, chosenLocal);
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]).toEqual({
      clientActionId: 'pm-action-1',
      resolution: 'MEETING_HELD',
      reportedMeetingAt: expectedIso,
      note: null,
    });
  });

  it('keeps user input on conflict and preserves draft on in-place reload, clearing selection only if MEETING_HELD is removed', async () => {
    let currentJob = makeJob({ meetingHeldDecisionAvailable: true, version: 3 });
    let nextRefreshJob = currentJob;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    const onRefresh = vi.fn(async () => {
      currentJob = nextRefreshJob;
      return true;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          return json(
            { code: 'VERSION_CONFLICT', message: 'Kayıt değişti.' },
            409,
          );
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const renderSection = (jobProp: JobCard) => (
      <ManagerRecoverySection
        job={jobProp}
        user={managerUser}
        onCommitted={vi.fn().mockResolvedValue(undefined)}
        onActionStart={vi.fn()}
        onRefresh={onRefresh}
        onUnknownOutcome={vi.fn()}
        onReassigned={vi.fn()}
        onChanged={vi.fn()}
        loadStaffFn={vi.fn().mockResolvedValue(staffList)}
      />
    );

    await act(async () => {
      root.render(renderSection(currentJob));
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    let form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    await act(async () => {
      setNativeValue(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!, chosenLocal);
      setNativeValue(form.querySelector<HTMLTextAreaElement>('textarea[name="meetingHeldNote"]')!, 'Taslak not');
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    // Conflict keeps draft and shows reload button
    form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    expect(form.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Seçimleriniz korunuyor');
    expect(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')?.value).toBe(chosenLocal);
    expect(form.querySelector<HTMLTextAreaElement>('textarea[name="meetingHeldNote"]')?.value).toBe('Taslak not');

    // Reloading in place when MEETING_HELD remains eligible keeps choice & draft
    nextRefreshJob = makeJob({ meetingHeldDecisionAvailable: true, version: 4 });
    const reloadBtn = Array.from(form.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === 'En güncel bilgileri yükle',
    )!;
    await act(async () => {
      reloadBtn.click();
    });
    await act(async () => {
      root.render(renderSection(currentJob));
    });
    await settle();

    form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    expect(form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')?.checked).toBe(true);
    expect(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')?.value).toBe(chosenLocal);
    expect(form.querySelector<HTMLTextAreaElement>('textarea[name="meetingHeldNote"]')?.value).toBe('Taslak not');

    // If a subsequent reload removes MEETING_HELD eligibility (e.g. request already closed),
    // selection is cleared without auto-selecting any fallback (UI-010 R-7).
    nextRefreshJob = makeJob({
      meetingHeldDecisionAvailable: false,
      changeRequest: null,
      assignmentOffer: makeOffer(),
      version: 5,
    });
    await act(async () => {
      root.render(renderSection(nextRefreshJob));
    });
    await settle();
    const loadLatestBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-manager-recovery-form="true"] button'),
    ).find((b) => b.textContent?.trim() === 'En güncel bilgileri yükle')!;
    await act(async () => {
      loadLatestBtn.click();
    });
    await act(async () => {
      root.render(renderSection(currentJob));
    });
    await settle();
    const reloadedForm = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    expect(reloadedForm.querySelector('input[value="MEETING_HELD"]')).toBeNull();
    expect(reloadedForm.querySelector('input[name="manager-recovery-decision"]:checked')).toBeNull();
    expect(reloadedForm.querySelector('[data-recovery-adopted-decision-removed="true"]')).not.toBeNull();
  });

  it('does not auto-resend on ambiguous network outcome and locks conflicting actions on JobDetailScreen', async () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    let postCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/notifications/read-by-entity')) return json({});
        if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
          return json({ items: [], total: 0, limit: 50, offset: 0 });
        }
        if (url.includes('/submission-lateness')) return json({ open: null });
        if (url.startsWith('/api/staff?')) return json(staffList);
        if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          postCount += 1;
          throw new TypeError('Failed to fetch');
        }
        if (url.split('?')[0] === '/api/job-cards/job-1') {
          return json(job);
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    await act(async () => {
      setNativeValue(
        form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!,
        isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
      );
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(postCount).toBe(1);
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();
    expect(host.querySelector('[data-job-detail-committed-stale="true"]')).not.toBeNull();
    expect(host.textContent).toContain('İşlemin sonucu doğrulanamadı.');
    expect(host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')?.disabled).toBe(true);
  });

  it('rounds acceptedAt min up to the next whole minute and validates consistently against that min', async () => {
    const job = makeJob({
      meetingHeldDecisionAvailable: true,
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-12-01T08:00:35.123Z',
          acceptedBy: { id: 'staff-1', name: 'Ayşe Personel' },
        },
      },
    });
    const postBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          postBodies.push(body);
          return json({
            jobCardId: 'job-1',
            changeRequestId: 'cr-1',
            resolution: 'MEETING_HELD',
            resolvedAt: NOW_ISO,
            reportedMeetingAt: String(body.reportedMeetingAt),
          });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    const timeInput = form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!;
    const expectedMinLocal = isoInstantToLocalDateTime('2026-12-01T08:01:00.000Z');
    expect(timeInput.min).toBe(expectedMinLocal);

    // 08:00 UTC is rejected client-side
    await act(async () => {
      setNativeValue(timeInput, isoInstantToLocalDateTime('2026-12-01T08:00:00.000Z'));
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(form.textContent).toContain('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');
    expect(postBodies).toHaveLength(0);

    // Selecting exact min (08:01 UTC) passes client validation and submits
    await act(async () => {
      setNativeValue(timeInput, expectedMinLocal);
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]?.reportedMeetingAt).toBe(localDateTimeToIso(expectedMinLocal));
  });

  it('maps server 400 VALIDATION_ERROR on reportedMeetingAt and 409 PAST_MEETING_RECOVERY_DISABLED to Turkish messages', async () => {
    const job = makeJob({ meetingHeldDecisionAvailable: true });
    let nextResponse: { status: number; body: Record<string, unknown> } = {
      status: 400,
      body: {
        code: 'VALIDATION_ERROR',
        message: 'reportedMeetingAt is invalid.',
        details: { fieldErrors: { reportedMeetingAt: 'reportedMeetingAt geçersizdir.' } },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          return json(nextResponse.body, nextResponse.status);
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.querySelector<HTMLInputElement>('input[value="MEETING_HELD"]')!.click();
    });
    await settle();

    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    await act(async () => {
      setNativeValue(form.querySelector<HTMLInputElement>('input[name="reportedMeetingAt"]')!, chosenLocal);
    });
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    const submitError = form.querySelector('[data-recovery-submit-error="true"]');
    expect(submitError?.textContent).toBe('Devam etmeden önce işaretli alanları düzeltin.');
    expect(form.textContent).toContain('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');
    expect(form.textContent).not.toContain('reportedMeetingAt is invalid.');

    nextResponse = {
      status: 409,
      body: { code: 'PAST_MEETING_RECOVERY_DISABLED', message: 'Disabled' },
    };
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(form.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toBe('Görüşme gerçekleşti beyanı şu an kullanılamıyor.');
  });
});
