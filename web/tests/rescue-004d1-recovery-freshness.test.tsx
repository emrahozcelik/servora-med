/** @vitest-environment jsdom */
import { act, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import type { AssignmentOffer, JobCard, JobRecoveryTiming } from '../src/jobs/jobs-api';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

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
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffUser: CurrentUser = {
  ...managerUser,
  id: 'staff-1',
  name: 'Ayşe Personel',
  email: 'ayse@servora.local',
  role: 'STAFF',
  capabilities: { overviewDashboard: false, calendar: true, messaging: false },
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

const VALID_TIMING: JobRecoveryTiming = {
  evaluatedAt: '2026-11-26T11:00:00.000Z',
  proposalStatus: 'VALID',
  scheduledStartPassed: false,
  scheduledEndPassed: false,
};

const EXPIRED_TIMING: JobRecoveryTiming = {
  evaluatedAt: '2026-11-27T14:00:00.000Z',
  proposalStatus: 'EXPIRED',
  scheduledStartPassed: true,
  scheduledEndPassed: false,
};

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-11-26T08:00:00.000Z',
    acceptanceDueAt: '2026-11-26T10:00:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-11-26T08:30:00.000Z',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka ziyaret çakışıyor.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-11-27T11:00:00.000Z',
    proposedScheduledEndsAt: '2026-11-27T12:00:00.000Z',
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-1',
    organizationId: 'org-1',
    organizationTimezone: 'Europe/Istanbul',
    type: 'PRODUCT_DELIVERY',
    status: 'NEW',
    version: 3,
    title: 'Anadolu Dental ürün teslimi',
    description: null,
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Anadolu Dental Polikliniği' },
    contact: null,
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    priority: 'normal',
    dueDate: null,
    scheduledAt: '2026-11-27T13:30:00.000Z',
    scheduledEndsAt: '2026-11-27T14:30:00.000Z',
    engagementKind: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: {
        ...workflowContext.lifecycle,
        startedAt: null,
      },
    },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: makeOffer(),
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    recoveryTiming: VALID_TIMING,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((next, fail) => {
    resolve = next;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', {
    bubbles: true,
  }));
  if (element instanceof HTMLInputElement
    && (element.type === 'datetime-local' || element.type === 'date')) {
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function buttonByText(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.replace(/\s+/g, ' ').trim() === name) ?? null;
}

function recoveryForm(host: ParentNode) {
  return host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]');
}

function checkedDecision(host: ParentNode) {
  return host.querySelector<HTMLInputElement>(
    '[data-manager-recovery-form="true"] input[name="manager-recovery-decision"]:checked',
  );
}

describe('RESCUE-004/D1 fresh recovery entry and selection integrity', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('runs the serialized canonical read once per drawer opening and never enables the old proposal before it settles', async () => {
    const gate = deferred<boolean>();
    const onRefresh = vi.fn(() => gate.promise);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };

    await act(async () => {
      root.render(<ManagerRecoverySection job={makeJob()} {...openProps} />);
    });
    await settle();
    expect(onRefresh).not.toHaveBeenCalled();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(onRefresh).toHaveBeenCalledTimes(1);
    const pendingForm = recoveryForm(host)!;
    expect(pendingForm).not.toBeNull();
    expect(pendingForm.textContent).toContain('Güncel iş bilgileri yükleniyor');
    expect(pendingForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(pendingForm.querySelector('[data-assignment-offer-proposal-valid="true"]')).toBeNull();
    expect(pendingForm.textContent).not.toContain('Önerilen zaman henüz geçmedi');
    expect(
      pendingForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);

    await act(async () => {
      gate.resolve(true);
    });
    await settle();

    expect(onRefresh).toHaveBeenCalledTimes(1);
    const readyForm = recoveryForm(host)!;
    expect(readyForm.querySelector<HTMLInputElement>('input[value="ACCEPT_PROPOSED_TIME"]')?.checked)
      .toBe(true);
    expect(
      readyForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(false);
    const evaluatedAt = readyForm.querySelector<HTMLTimeElement>(
      '[data-recovery-timing-evaluated-at="true"]',
    );
    expect(evaluatedAt?.getAttribute('datetime')).toBe(VALID_TIMING.evaluatedAt);
    expect(evaluatedAt?.textContent).not.toBe('');
    expect(readyForm.textContent).toContain('Son değerlendirme');

    // No polling or wall-clock refresh: the canonical read stays explicit.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      buttonByText(readyForm, 'Vazgeç')!.click();
    });
    await settle();
    expect(recoveryForm(host)).toBeNull();

    const secondGate = deferred<boolean>();
    onRefresh.mockImplementation(() => secondGate.promise);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(recoveryForm(host)?.textContent).toContain('Güncel iş bilgileri yükleniyor');
    await act(async () => {
      secondGate.resolve(true);
    });
    await settle();
    expect(recoveryForm(host)?.querySelector<HTMLInputElement>(
      'input[value="ACCEPT_PROPOSED_TIME"]',
    )?.checked).toBe(true);
  });

  it('blocks proposal acceptance after a transient opening read failure and retries through the same canonical read', async () => {
    const retryGate = deferred<boolean>();
    const onRefresh = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementationOnce(() => retryGate.promise);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };

    await act(async () => {
      root.render(<ManagerRecoverySection job={makeJob()} {...openProps} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const failedForm = recoveryForm(host)!;
    expect(failedForm.textContent).toContain('Güncel iş bilgileri yüklenemedi');
    expect(failedForm.querySelector('[role="alert"]')?.textContent)
      .toContain('Güncel iş bilgileri yüklenemedi');
    expect(failedForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(failedForm.querySelector('[data-assignment-offer-proposal-valid="true"]')).toBeNull();
    expect(failedForm.textContent).not.toContain('Önerilen zaman henüz geçmedi');
    expect(
      failedForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);

    const retry = failedForm.querySelector<HTMLButtonElement>(
      '[data-recovery-timing-refresh="true"]',
    );
    expect(retry?.textContent?.trim()).toBe('En güncel bilgileri yükle');
    // Canonical secondary control keeps the shared 44px target; the compact
    // 40px variant must not leak into this recovery-only retry.
    expect(retry?.className).toBe('secondary-button');
    expect(retry?.closest('.manager-recovery-fieldset')).toBeNull();
    expect(retry?.closest('.review-buttons')).toBeNull();
    await act(async () => {
      retry!.click();
    });
    await settle();

    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(recoveryForm(host)!.textContent).toContain('Güncel iş bilgileri yükleniyor');
    expect(
      recoveryForm(host)!.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);
    await act(async () => {
      retryGate.resolve(true);
    });
    await settle();

    const readyForm = recoveryForm(host)!;
    expect(readyForm.querySelector<HTMLInputElement>('input[value="ACCEPT_PROPOSED_TIME"]')?.checked)
      .toBe(true);
    expect(readyForm.querySelector('[data-recovery-timing-refresh="true"]')).toBeNull();
    expect(
      readyForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(false);
    // The retry moves focus to the single primary action once it settles.
    expect(document.activeElement).toBe(
      readyForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]'),
    );
  });

  it('never previews or labels the recorded ACCEPT choice while the opening canonical read is pending or failed', async () => {
    const gate = deferred<boolean>();
    const onRefresh = vi.fn()
      .mockImplementationOnce(() => gate.promise)
      .mockRejectedValueOnce(new Error('offline'));
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };

    await act(async () => {
      root.render(<ManagerRecoverySection job={makeJob()} {...openProps} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const pendingForm = recoveryForm(host)!;
    expect(pendingForm.querySelector('[data-recovery-preview="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(pendingForm.querySelector('[data-recovery-preview="NONE"]')).not.toBeNull();
    expect(pendingForm.textContent).not.toContain('taşınacak');
    expect(pendingForm.textContent).not.toContain('kabul edilmiş olacak');
    expect(pendingForm.textContent).toContain('Devam etmek için yukarıdan bir karar seçin.');
    const pendingSubmit = pendingForm.querySelector<HTMLButtonElement>(
      '[data-recovery-submit="true"]',
    );
    expect(pendingSubmit?.disabled).toBe(true);
    expect(pendingSubmit?.textContent?.trim()).toBe('Güncel bilgiler yükleniyor…');

    // Only a settled, exact, eligible snapshot may describe the plan.
    await act(async () => {
      gate.resolve(true);
    });
    await settle();
    const readyForm = recoveryForm(host)!;
    expect(checkedDecision(host)?.value).toBe('ACCEPT_PROPOSED_TIME');
    const readyPreview = readyForm.querySelector('[data-recovery-preview="ACCEPT_PROPOSED_TIME"]');
    expect(readyPreview?.textContent).toContain('taşınacak');
    expect(readyPreview?.textContent).toContain('kabul edilmiş olacak');
    expect(
      readyForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.textContent?.trim(),
    ).toBe('Önerilen zamanı onayla');

    await act(async () => {
      buttonByText(readyForm, 'Vazgeç')!.click();
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // A failed opening read still holds the same recorded choice and drafts,
    // but the unverified plan must not be previewed or named on the action.
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(2);
    const failedForm = recoveryForm(host)!;
    expect(failedForm.textContent).toContain('Güncel iş bilgileri yüklenemedi');
    expect(failedForm.querySelector('[data-recovery-preview="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(failedForm.querySelector('[data-recovery-preview="NONE"]')).not.toBeNull();
    expect(failedForm.textContent).not.toContain('taşınacak');
    expect(failedForm.textContent).not.toContain('kabul edilmiş olacak');
    expect(failedForm.textContent).toContain('Devam etmek için yukarıdan bir karar seçin.');
    const failedSubmit = failedForm.querySelector<HTMLButtonElement>(
      '[data-recovery-submit="true"]',
    );
    expect(failedSubmit?.disabled).toBe(true);
    expect(failedSubmit?.textContent?.trim()).not.toBe('Önerilen zamanı onayla');
    expect(failedSubmit?.textContent?.trim()).toBe('Kararı uygula');
  });

  it('clears a same-version invalidated choice without auto-selecting or dropping the draft', async () => {
    const onRefresh = vi.fn().mockResolvedValue(true);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };
    const setJobRef: { current: (job: JobCard) => void } = { current: () => {} };

    function Harness({ initialJob }: { initialJob: JobCard }) {
      const [job, setJob] = useState(initialJob);
      setJobRef.current = setJob;
      return <ManagerRecoverySection job={job} {...openProps} />;
    }

    await act(async () => {
      root.render(<Harness initialJob={makeJob()} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(checkedDecision(host)?.value).toBe('ACCEPT_PROPOSED_TIME');

    // Keep a reschedule draft, then return to the proposal choice.
    await act(async () => {
      recoveryForm(host)!.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')!.click();
    });
    await settle();
    const draft = '2026-12-02T10:30';
    const draftInput = recoveryForm(host)!
      .querySelector<HTMLElement>('[data-recovery-fields="RESCHEDULE"]')!
      .querySelector<HTMLInputElement>('input[name="scheduledAt"]')!;
    await act(async () => {
      setNativeValue(draftInput, draft);
    });
    await act(async () => {
      recoveryForm(host)!.querySelector<HTMLInputElement>(
        'input[value="ACCEPT_PROPOSED_TIME"]',
      )!.click();
    });
    await settle();
    expect(checkedDecision(host)?.value).toBe('ACCEPT_PROPOSED_TIME');

    await act(async () => {
      setJobRef.current(makeJob({ recoveryTiming: EXPIRED_TIMING }));
    });
    await settle();

    const invalidatedForm = recoveryForm(host)!;
    expect(invalidatedForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(checkedDecision(host)).toBeNull();
    expect(invalidatedForm.querySelector('[data-recovery-fields]')).toBeNull();
    const recommended = invalidatedForm.querySelector(
      '[data-recovery-decision="RESCHEDULE"] .manager-recovery-tag--recommended',
    );
    expect(recommended?.textContent).toContain('Önerilen');
    expect(invalidatedForm.querySelector('[data-assignment-offer-proposal-expired="true"]')?.textContent)
      .toContain('Önerilen zaman geçti');

    await act(async () => {
      invalidatedForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')!.click();
    });
    await settle();
    expect(invalidatedForm.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toContain('Devam etmek için bir karar seçin.');
    expect(checkedDecision(host)).toBeNull();

    await act(async () => {
      invalidatedForm.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')!.click();
    });
    await settle();
    const keptDraft = recoveryForm(host)!
      .querySelector<HTMLElement>('[data-recovery-fields="RESCHEDULE"]')!
      .querySelector<HTMLInputElement>('input[name="scheduledAt"]');
    expect(keptDraft?.value).toBe(draft);
  });

  it('rejects an invalidated decision synchronously even before the clearing effect runs', async () => {
    const fetchMock = vi.fn(async () => json({ error: 'unexpected mutation' }, 500));
    vi.stubGlobal('fetch', fetchMock);
    const onRefresh = vi.fn().mockResolvedValue(true);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };
    const advanceRef: { current: (job: JobCard) => void } = { current: () => {} };

    function SubmitProbe({ armed }: { armed: boolean }) {
      useLayoutEffect(() => {
        if (!armed) return;
        document.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')
          ?.requestSubmit();
      }, [armed]);
      return null;
    }

    function Harness({ initialJob }: { initialJob: JobCard }) {
      const [job, setJob] = useState(initialJob);
      const [armed, setArmed] = useState(false);
      advanceRef.current = (next) => {
        setJob(next);
        setArmed(true);
      };
      return (
        <>
          <ManagerRecoverySection job={job} {...openProps} />
          <SubmitProbe armed={armed} />
        </>
      );
    }

    await act(async () => {
      root.render(<Harness initialJob={makeJob()} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(checkedDecision(host)?.value).toBe('ACCEPT_PROPOSED_TIME');

    await act(async () => {
      advanceRef.current(makeJob({ recoveryTiming: EXPIRED_TIMING }));
    });
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(recoveryForm(host)!.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toContain('Seçili karar artık geçerli değil');
    expect(checkedDecision(host)).toBeNull();
  });

  it('keeps the drawer closed to STAFF and never starts a canonical read for it', async () => {
    const onRefresh = vi.fn().mockResolvedValue(true);
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={makeJob()}
          user={staffUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={onRefresh}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();
    expect(host.querySelector('[data-manager-recovery="true"]')).toBeNull();
    expect(host.querySelector('[data-manager-recovery-trigger="true"]')).toBeNull();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('offers a real secondary canonical reload when latest timing is UNKNOWN without changing legacy GENERAL_TASK eligibility', async () => {
    const legacyJob = makeJob({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
      dueDate: '2026-12-05',
      recoveryTiming: undefined,
    });
    const onRefresh = vi.fn().mockResolvedValue(true);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };
    const setJobRef: { current: (job: JobCard) => void } = { current: () => {} };

    function Harness({ initialJob }: { initialJob: JobCard }) {
      const [job, setJob] = useState(initialJob);
      setJobRef.current = setJob;
      return <ManagerRecoverySection job={job} {...openProps} />;
    }

    await act(async () => {
      root.render(<Harness initialJob={legacyJob} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const unknownForm = recoveryForm(host)!;
    expect(unknownForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(unknownForm.querySelector('[data-recovery-appointment-timing="UNKNOWN"]')?.textContent)
      .toContain('Planlanan zaman sınırı bilinmiyor');
    expect(unknownForm.querySelector('[data-recovery-decision="REASSIGN_KEEP_TIME"]')).not.toBeNull();
    const reload = unknownForm.querySelector<HTMLButtonElement>(
      '[data-recovery-timing-refresh="true"]',
    );
    expect(reload?.textContent?.trim()).toBe('En güncel bilgileri yükle');

    await act(async () => {
      setJobRef.current(makeJob({
        type: 'GENERAL_TASK',
        scheduledAt: null,
        scheduledEndsAt: null,
        dueDate: '2026-12-05',
        recoveryTiming: {
          evaluatedAt: '2026-11-26T11:05:00.000Z',
          proposalStatus: 'VALID',
          scheduledStartPassed: null,
          scheduledEndPassed: null,
        },
      }));
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      recoveryForm(host)!.querySelector<HTMLButtonElement>(
        '[data-recovery-timing-refresh="true"]',
      )!.click();
    });
    await settle();

    expect(onRefresh).toHaveBeenCalledTimes(2);
    const freshForm = recoveryForm(host)!;
    expect(freshForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).not.toBeNull();
    // A newly valid proposal is offered but never silently selected.
    expect(checkedDecision(host)?.value).not.toBe('ACCEPT_PROPOSED_TIME');
  });

  it('keeps the latest canonical timing when an older delayed same-version read resolves', async () => {
    const newerExpiredJob = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T15:00:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
      },
    });
    const olderValidJob = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    let detailGetCount = 0;
    let openingReadGate: ReturnType<typeof deferred<Response>> | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (method === 'GET' && path === '/api/job-cards/job-1') {
        detailGetCount += 1;
        if (detailGetCount === 1) return json(newerExpiredJob);
        if (!openingReadGate) openingReadGate = deferred<Response>();
        return openingReadGate.promise;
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
    expect(detailGetCount).toBe(1);
    expect(host.querySelector('[data-assignment-offer-proposal="EXPIRED"]')).not.toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(detailGetCount).toBe(2);
    expect(recoveryForm(host)?.textContent).toContain('Güncel iş bilgileri yükleniyor');
    expect(recoveryForm(host)?.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]'))
      .toBeNull();

    // The delayed read answers with an older server evaluation for the same record tuple.
    await act(async () => {
      openingReadGate!.resolve(json(olderValidJob));
    });
    await settle();

    expect(detailGetCount).toBe(2);
    expect(host.querySelector('[data-assignment-offer-proposal="EXPIRED"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-valid="true"]')).toBeNull();
    const form = recoveryForm(host)!;
    // The older answer was not committed: the drawer fails closed instead of
    // certifying the previous EXPIRED snapshot as the settled current fact.
    expect(form.textContent).toContain('Güncel iş bilgileri yüklenemedi');
    expect(form.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(form.querySelector('[data-assignment-offer-proposal-valid="true"]')).toBeNull();
    expect(
      form.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);
    const retry = form.querySelector<HTMLButtonElement>(
      '[data-recovery-timing-refresh="true"]',
    );
    expect(retry?.textContent?.trim()).toBe('En güncel bilgileri yükle');
    // The last server-verified instant stays visible, but not as current.
    const lastVerified = form.querySelector<HTMLTimeElement>(
      '[data-recovery-timing-evaluated-at="true"]',
    );
    expect(lastVerified?.getAttribute('datetime')).toBe('2026-11-27T15:00:00.000Z');
    expect(lastVerified?.getAttribute('data-recovery-timing-current')).toBe('false');
    expect(form.textContent).toContain('Son doğrulanmış değerlendirme');
    expect(form.textContent).not.toContain('Son değerlendirme');
  });

  it('fails closed when the opening read is an older VALID and only accepts after a fresh retry', async () => {
    const freshTiming: JobRecoveryTiming = {
      evaluatedAt: '2026-11-26T12:00:00.000Z',
      proposalStatus: 'VALID',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    };
    const olderValidJob = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-26T10:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    const freshValidJob = makeJob({ version: 3, recoveryTiming: freshTiming });
    let detailGetCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (method === 'GET' && path === '/api/job-cards/job-1') {
        detailGetCount += 1;
        if (detailGetCount === 1) return json(makeJob());
        if (detailGetCount === 2) return json(olderValidJob);
        return json(freshValidJob);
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
    expect(detailGetCount).toBe(1);
    expect(host.querySelector('[data-assignment-offer-proposal-valid="true"]')).not.toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(detailGetCount).toBe(2);

    const failedForm = recoveryForm(host)!;
    expect(failedForm.textContent).toContain('Güncel iş bilgileri yüklenemedi');
    // The rejected older VALID must not unlock acceptance.
    expect(failedForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(failedForm.querySelector('[data-assignment-offer-proposal-valid="true"]')).toBeNull();
    expect(
      failedForm.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);
    const lastVerified = failedForm.querySelector<HTMLTimeElement>(
      '[data-recovery-timing-evaluated-at="true"]',
    );
    expect(lastVerified?.getAttribute('datetime')).toBe(VALID_TIMING.evaluatedAt);
    expect(lastVerified?.getAttribute('data-recovery-timing-current')).toBe('false');
    expect(failedForm.textContent).toContain('Son doğrulanmış değerlendirme');

    await act(async () => {
      failedForm.querySelector<HTMLButtonElement>('[data-recovery-timing-refresh="true"]')!.click();
    });
    await settle();
    expect(detailGetCount).toBe(3);

    const readyForm = recoveryForm(host)!;
    expect(readyForm.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).not.toBeNull();
    expect(readyForm.querySelector('[data-recovery-timing-refresh="true"]')).toBeNull();
    const currentTime = readyForm.querySelector<HTMLTimeElement>(
      '[data-recovery-timing-evaluated-at="true"]',
    );
    expect(currentTime?.getAttribute('datetime')).toBe(freshTiming.evaluatedAt);
    expect(currentTime?.getAttribute('data-recovery-timing-current')).toBe('true');
    expect(readyForm.textContent).toContain('Son değerlendirme');
    expect(readyForm.textContent).not.toContain('Son doğrulanmış değerlendirme');

    // Now enabled, the fresh proposal is accepted only by an explicit choice.
    await act(async () => {
      readyForm.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')!.click();
    });
    await settle();
    expect(checkedDecision(host)?.value).toBe('RESCHEDULE');
    await act(async () => {
      readyForm.querySelector<HTMLInputElement>('input[value="ACCEPT_PROPOSED_TIME"]')!.click();
    });
    await settle();
    expect(checkedDecision(host)?.value).toBe('ACCEPT_PROPOSED_TIME');
    expect(
      recoveryForm(host)!.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(false);
  });

  it('still applies a genuine newer job revision even when its server evaluation instant is older', async () => {
    const expiredV3Job = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T15:00:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
      },
    });
    const validV4Job = makeJob({
      version: 4,
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    let detailGetCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (method === 'GET' && path === '/api/job-cards/job-1') {
        detailGetCount += 1;
        return json(detailGetCount === 1 ? expiredV3Job : validV4Job);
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
    expect(detailGetCount).toBe(1);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(detailGetCount).toBe(2);
    expect(host.querySelector('[data-assignment-offer-proposal="PENDING"]')).not.toBeNull();
    expect(recoveryForm(host)!.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toContain('Bu iş başka bir işlemle güncellendi.');
  });

  it('ignores a stale opening-read completion after close and reopen', async () => {
    const firstGate = deferred<boolean>();
    const secondGate = deferred<boolean>();
    const onRefresh = vi.fn()
      .mockImplementationOnce(() => firstGate.promise)
      .mockImplementationOnce(() => secondGate.promise);
    const openProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh,
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };

    await act(async () => {
      root.render(<ManagerRecoverySection job={makeJob()} {...openProps} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      buttonByText(recoveryForm(host)!, 'Vazgeç')!.click();
    });
    await settle();
    expect(recoveryForm(host)).toBeNull();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(recoveryForm(host)?.textContent).toContain('Güncel iş bilgileri yükleniyor');

    // The old opening read settles after the drawer was reopened: it must not
    // decide the new opening.
    await act(async () => {
      firstGate.resolve(true);
    });
    await settle();
    expect(recoveryForm(host)?.textContent).toContain('Güncel iş bilgileri yükleniyor');
    expect(
      recoveryForm(host)?.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled,
    ).toBe(true);

    await act(async () => {
      secondGate.resolve(true);
    });
    await settle();
    expect(recoveryForm(host)?.querySelector<HTMLInputElement>(
      'input[value="ACCEPT_PROPOSED_TIME"]',
    )?.checked).toBe(true);
  });
});
