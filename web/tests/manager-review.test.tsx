import { withoutSaleCapability } from './fixtures/job-workflow';
/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailPanel, JobDetailScreen, runManagerJobCommand } from '../src/JobDetail';
import { JobWorkflowDialog } from '../src/jobs/JobWorkflowDialog';
import { ApiError, type CurrentUser } from '../src/services/api';
import type { DeliveryItem, JobCard, JobWorkflowContext, LifecycleCommand } from '../src/jobs/jobs-api';
import type {
  RecordEditPresentation, TransitionPresentation,
} from '../src/jobs/job-workflow-presentation';
import type { FollowUpProposalSectionProps } from '../src/jobs/FollowUpProposalSection';
import { focusableElements } from '../src/ui/antd/overlay-focus';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => {
  // Desktop structure: the decision group stays in the work rail.
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
});

function contextWith(
  allowedCommands: LifecycleCommand[],
  allowedActions: JobWorkflowContext['allowedActions'] = [],
  lifecycle: Partial<JobWorkflowContext['lifecycle']> = {},
): JobWorkflowContext {
  return {
    ...workflowContext,
    allowedCommands,
    allowedActions,
    lifecycle: { ...workflowContext.lifecycle, ...lifecycle },
    submissionReadiness: null,
  };
}

const waitingLifecycle = {
  startedAt: '2026-07-17T09:00:00.000Z',
  submittedAt: '2026-07-17T10:00:00.000Z',
  submittedBy: { id: 's1', name: 'Emrah Demir' },
} as const;

const waitingContext = contextWith(
  ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
  ['VIEW_NOTES'],
  waitingLifecycle,
);

const job: JobCard = {
  id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'WAITING_APPROVAL', version: 4,
  engagementKind: null,
  title: 'Klinik teslimi', description: null, customerId: 'c1', contactId: null, assignedTo: 's1', createdBy: 's1',
  priority: 'normal', dueDate: null, scheduledAt: null,
  assignee: { id: 's1', name: 'Ayşe Personel' }, customer: { id: 'c1', name: 'Klinik' }, contact: null,
  followUpContext: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
  workflowContext: waitingContext,
};
const item: DeliveryItem = {
  id: 'i1', organizationId: 'org-1', jobCardId: 'job-1', productId: 'p1', deliveryPurpose: 'SALE',
  deliveredAt: '2026-07-11T10:00:00Z', quantity: 2, unit: 'adet', productNameSnapshot: 'İmplant seti',
  productSkuSnapshot: null, productModelSnapshot: null, lotNo: null, serialNo: null, expiryDate: null,
  deliveryNote: null,
};
const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Yönetici', email: 'manager@test.local',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
};
const staff: CurrentUser = { ...manager, id: 's1', name: 'Ayşe Personel', role: 'STAFF' };
const page = { items: [], total: 0, limit: 25, offset: 0, nextCursor: null };

const approvePresentation: TransitionPresentation = {
  command: 'APPROVE',
  label: 'Kontrolü tamamla ve işi kapat',
  consequence: 'İş “Tamamlandı” durumuna geçecek, onaylanan takip işi planı bağlantılı yeni bir iş olarak oluşturulacaktır.',
  successMessage: 'İş tamamlandı ve takip işi planlandı.',
  confirmation: {
    title: 'İşi tamamlamak üzeresiniz',
    details: [
      'Yönetici kontrolünü tamamlar',
      'İşi “Tamamlandı” durumuna geçirir',
      'Takip işi planını onaylar ve bağlantılı takip işini oluşturur',
      'Aktif iş listesinden kaldırır',
      'İş geçmişine onay kaydı ekler',
    ],
    confirmLabel: 'İşi onayla ve takip işini planla',
  },
};

const revisionPresentation: TransitionPresentation = {
  command: 'REQUEST_REVISION',
  label: 'Düzeltme için personele geri gönder',
  consequence: 'İş personele geri dönecek; yeniden düzenlemeye başlamak için personelin işi devam ettirmesi gerekecektir.',
  successMessage: 'İş düzeltme için personele geri gönderildi.',
};

const cancelPresentation: TransitionPresentation = {
  command: 'CANCEL',
  label: 'İşi iptal et',
  consequence: 'İptal terminaldir; iş yeniden açılamaz.',
  successMessage: 'İş iptal edildi.',
};

function withdrawPresentation(role: 'STAFF' | 'MANAGER'): RecordEditPresentation {
  const staffWording = role === 'STAFF';
  return {
    action: 'WITHDRAW_AND_EDIT_JOB_FIELDS',
    label: staffWording
      ? 'Kontrolden geri çek ve düzenle'
      : 'Kontrolden çıkar ve kayıtları düzenle',
    consequence: 'Kontrol sona erecek ve iş yeniden “Uygulanıyor” aşamasına alınacaktır. '
      + 'Değişiklikler işi onaylamaz veya tamamlamaz; işin tekrar kontrole gönderilmesi gerekir.',
    confirmation: {
      title: staffWording
        ? 'Kontrolden geri çek ve düzenle'
        : 'Kontrolden çıkar ve kayıtları düzenle',
      details: [
        'Yönetici kontrolünü sona erdirir',
        'İşi yeniden “Uygulanıyor” aşamasına alır',
        'İşi onaylamaz veya tamamlamaz',
        'Değişikliklerden sonra yeniden kontrole gönderim gerektirir',
      ],
      confirmLabel: staffWording
        ? 'Geri çek ve düzenle'
        : 'Kontrolden çıkar ve düzenle',
    },
  };
}

/**
 * Detail-path matcher tolerant of the Slice 1 reader-gate query
 * (`?includeSubmitLocationCapability=true`).
 */
function detailUrlMatches(url: string, id: string) {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}`);
}

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function renderFrame(ms = 0) {
  await act(async () => {
    await Promise.resolve();
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Manager review', () => {
  it('renders explicit review actions without editable delivery fields', () => {
    const html = renderToStaticMarkup(<JobDetailPanel job={job} items={[item]} user={manager}
      pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('Kontrolü tamamla ve işi kapat');
    expect(html).toContain('Düzeltme için personele geri gönder');
    expect(html).toContain('Yönetici kontrolü');
    expect(html).toContain('İş kayıtlarını inceleyerek karar verin.');
    expect(html).toContain('data-job-decision-panel="true"');
    expect(html).toContain('servora-workflow-steps');
    expect(html).toContain('servora-record-descriptions');
    expect(html).not.toContain('name="quantity"');
  });

  it('places structured delivery facts before the management decision group', () => {
    const html = renderToStaticMarkup(<JobDetailPanel job={job} items={[item]} user={manager}
      pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    const deliveryAt = html.indexOf('Teslim bilgileri');
    const actionsAt = html.indexOf('aria-label="İş işlemleri"');
    const reviewAt = html.indexOf('İş kayıtlarını inceleyerek karar verin.');
    expect(reviewAt).toBeGreaterThan(-1);
    expect(deliveryAt).toBeGreaterThan(-1);
    expect(actionsAt).toBeGreaterThan(deliveryAt);
  });

  it('explains completion and requires explicit confirmation', async () => {
    const waitingJob = {
      ...job,
      followUpProposal: {
        scheduledAt: '2026-07-24T10:00:00.000Z',
        type: 'SALES_MEETING' as const,
        assignedTo: staff.id,
        followUpInstructions: 'Takip: Klinik teslimi',
        origin: 'SYSTEM' as const,
        proposedBy: { id: staff.id, name: staff.name },
      },
      workflowContext: contextWith(
        ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
        ['VIEW_NOTES'],
        waitingLifecycle,
      ),
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input)); const method = init?.method ?? 'GET';
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.includes('/follow-up-suggestion')) {
        return Response.json({
          scheduledAt: '2026-07-24T10:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: 's1',
          followUpInstructions: 'Takip: Klinik teslimi',
          evaluation: {
            level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (url.endsWith('/api/calendar/assignees')) {
        return Response.json({ items: [{ id: 's1', name: 'Ayşe Personel' }] });
      }
      if (url.split('?')[0]!.endsWith('/approve') && method === 'POST') {
        return Response.json({ ...waitingJob, status: 'COMPLETED', version: 5, workflowContext: contextWith([], ['VIEW_NOTES'], {
          ...waitingLifecycle,
          approvedAt: '2026-07-17T11:00:00.000Z',
          approvedBy: { id: manager.id, name: manager.name },
        }) });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(waitingJob);
      throw new Error(`Unexpected request: ${method} ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={manager} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      expect(Array.from(host.querySelectorAll('h2')).some((el) => el.textContent === 'Yönetici kontrolü')).toBe(true);
      expect(host.textContent).toMatch(/Emrah Demir.*yönetici kontrolüne gönderdi/);
      const approve = buttonByName(host, 'Kontrolü tamamla ve işi kapat')!;
      await act(async () => { approve.click(); await flush(); });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(dialog.querySelector('h2')?.textContent).toBe('İş onayı');
      expect(dialog.hasAttribute('data-compact-decision')).toBe(true);
      expect(dialog.querySelector<HTMLDetailsElement>('.approval-plan')?.open).toBe(false);
      expect(buttonByName(dialog, 'Onay notu ekle')).toBeTruthy();
      expect(dialog.querySelector('.workflow-dialog-details')).toBeNull();
      expect(dialog.textContent).toContain('İş kapanacak ve aşağıdaki takip işi açılacak.');
      expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).split('?')[0]!.endsWith('/approve')
        && (init as RequestInit | undefined)?.method === 'POST')).toBe(false);
      await act(async () => {
        buttonByName(dialog, 'İşi onayla ve takip işini planla')!.click();
        await flush();
      });
      expect(vi.mocked(fetch).mock.calls.some(([url, init]) => String(url).split('?')[0]!.endsWith('/approve')
        && (init as RequestInit | undefined)?.method === 'POST')).toBe(true);
      const approveCall = vi.mocked(fetch).mock.calls.find(([url, init]) => String(url).split('?')[0]!.endsWith('/approve')
        && (init as RequestInit | undefined)?.method === 'POST');
      const body = JSON.parse(String((approveCall?.[1] as RequestInit).body));
      expect(body.expectedVersion).toBe(waitingJob.version);
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('restores focus to the decision-panel trigger when the existing dialog closes', async () => {
    const waitingJob = {
      ...job,
      workflowContext: contextWith(
        ['APPROVE', 'REQUEST_REVISION'], ['VIEW_NOTES'], waitingLifecycle,
      ),
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) return Response.json(waitingJob);
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={manager} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      const trigger = buttonByName(host, 'Kontrolü tamamla ve işi kapat')!;
      expect(trigger.closest('[data-job-decision-panel="true"]')).not.toBeNull();
      await act(async () => { trigger.click(); await flush(); });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      await act(async () => { buttonByName(dialog, 'Vazgeç')!.click(); await renderFrame(); });
      expect(document.activeElement).toBe(trigger);
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('uses a revision-specific confirmation label and mandatory reason', async () => {
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => root.render(<JobWorkflowDialog
        dialog={{ kind: 'revision', presentation: revisionPresentation }}
        pending={false} onClose={() => {}} onConfirm={() => {}}
      />));
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog.querySelector('h2')?.textContent).toBe('Düzeltme için personele geri gönder');
      // Confirm stays clickable so empty submit can surface inline validation.
      expect(buttonByName(dialog, 'Düzeltme için geri gönder')?.disabled).toBe(false);
      expect(buttonByName(dialog, 'Onayla')).toBeNull();
      expect(dialog.textContent).toContain('Düzeltme nedeni');
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it.each([
    ['MANAGER', 'Kontrolden çıkar ve kayıtları düzenle', 'Kontrolden çıkar ve düzenle'] as const,
    ['STAFF', 'Kontrolden geri çek ve düzenle', 'Geri çek ve düzenle'] as const,
  ])('confirms the real status consequence before %s edit', async (role, openLabel, confirmLabel) => {
    const user = role === 'STAFF' ? staff : manager;
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      assignedTo: staff.id,
      assignee: { id: staff.id, name: staff.name },
      dueDate: '2026-07-20',
      workflowContext: contextWith(
        role === 'STAFF' ? ['CANCEL'] : ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
        ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'VIEW_NOTES'],
        waitingLifecycle,
      ),
    };
    const details = {
      jobCardId: meeting.id, meetingAt: '2026-07-16T10:00:00.000Z', outcome: 'NO_DECISION',
      meetingSummary: 'İlk görüşme', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: meeting.version,
    };
    const customer = {
      id: 'c1', organizationId: 'org-1', name: 'Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, assignedStaffName: null, status: 'active', version: 1,
      primaryContact: null,
    };
    let withdrawCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input)); const method = init?.method ?? 'GET';
      if (url.split('?')[0]!.endsWith('/withdraw-from-approval') && method === 'POST') {
        withdrawCalls += 1;
        return Response.json({
          ...meeting,
          status: 'IN_PROGRESS',
          version: 5,
          workflowContext: contextWith(
            ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
            ['EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
            { startedAt: '2026-07-17T09:00:00.000Z' },
          ),
        });
      }
      if (url.includes('/meeting-details')) return Response.json(details);
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.startsWith('/api/customers?')) {
        return Response.json({ items: [customer], total: 1, limit: 200, offset: 0 });
      }
      if (url.includes('/api/customers/c1/contacts?')) {
        return Response.json({ items: [], total: 0, limit: 200, offset: 0 });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
      throw new Error(`Unexpected request: ${method} ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={user} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      await act(async () => vi.dynamicImportSettled());
      await act(async () => {
        buttonByName(host, openLabel)!.click();
        await flush();
      });
      expect(host.textContent).toMatch(/yeniden “Uygulanıyor” aşamasına alınacaktır|yeniden “Uygulanıyor” aşamasına alır/);
      expect(withdrawCalls).toBe(0);
      await act(async () => {
        buttonByName(host, confirmLabel)!.click();
        await flush();
      });
      expect(withdrawCalls).toBe(1);
      expect(host.textContent).toContain(
        'İş yönetici kontrolünden çıkarıldı ve yeniden düzenlemeye açıldı.',
      );
      expect(host.textContent).toContain(
        'Değişikliklerden sonra işi tekrar kontrole göndermeniz gerekir.',
      );
      expect(host.querySelector('#meeting-edit-title')).not.toBeNull();
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it.each([
    ['approve', { kind: 'approve' as const, presentation: approvePresentation }],
    ['revision', { kind: 'revision' as const, presentation: revisionPresentation }],
    ['withdraw-edit', { kind: 'withdraw-edit' as const, presentation: withdrawPresentation('MANAGER') }],
    ['cancel', { kind: 'cancel' as const, presentation: cancelPresentation }],
  ])('traps focus, escapes, and restores opener for %s dialog', async (_name, dialogKind) => {
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    const onClose = vi.fn();
    const trigger = document.createElement('button');
    trigger.textContent = 'Aç';
    document.body.append(trigger);
    trigger.focus();
    try {
      await act(async () => root.render(<JobWorkflowDialog
        dialog={dialogKind} pending={false} onClose={onClose} onConfirm={() => {}}
      />));
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(document.activeElement?.textContent).toBe('Vazgeç');
      const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), textarea:not([disabled])',
      ));
      focusables[focusables.length - 1].focus();
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      expect(document.activeElement).toBe(focusables[0]);
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Tab', shiftKey: true, bubbles: true,
        }));
      });
      expect(document.activeElement).toBe(focusables[focusables.length - 1]);
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      trigger.remove();
    }
  });

  it('disables workflow dialog controls while pending', async () => {
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => root.render(<JobWorkflowDialog
        dialog={{ kind: 'approve', presentation: approvePresentation }}
        pending onClose={() => {}} onConfirm={() => {}}
      />));
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      for (const button of dialog.querySelectorAll('button')) {
        expect(button.disabled).toBe(true);
      }
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('keeps the Staff follow-up summary in the dialog focus-trap order', async () => {
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    const onClose = vi.fn();
    const followUp: FollowUpProposalSectionProps = {
      mode: 'staff',
      draft: {
        scheduledAt: '2026-08-08T10:00:00.000Z', type: 'SALES_MEETING', assignedTo: staff.id,
        followUpInstructions: 'Takip notu',
      },
      origin: null,
      evaluation: null,
      assigneeName: staff.name,
      assignees: [],
      allowTypeEdit: false,
      overrideReason: '',
      inlineError: null,
      onChange: () => {},
      onOverrideReasonChange: () => {},
    };
    try {
      await act(async () => root.render(<JobWorkflowDialog
        dialog={{ kind: 'approve', presentation: approvePresentation }}
        pending={false}
        followUp={followUp}
        onClose={onClose}
        onConfirm={() => {}}
      />));
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const summary = dialog.querySelector('summary')!;
      const focusables = focusableElements(dialog);
      expect(focusables[0]).toBe(summary);
      summary.focus();
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
      });
      expect(document.activeElement).toBe(focusables[focusables.length - 1]);
      focusables[focusables.length - 1]!.focus();
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      });
      expect(document.activeElement).toBe(summary);
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount()); host.remove();
    }
  });

  it('renders a focus-managed reason dialog with a bounded required field', () => {
    const html = renderToStaticMarkup(<JobWorkflowDialog
      dialog={{ kind: 'revision', presentation: revisionPresentation }}
      pending={false} onClose={() => {}} onConfirm={() => {}}
    />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Düzeltme nedeni');
    expect(html).not.toContain('karakter kaldı');
    expect(html).toContain('Vazgeç');
    expect(html).toContain('Düzeltme için geri gönder');
    expect(html).not.toContain('>Onayla<');
  });

  it('warns that waiting cancellation is terminal and validates blank confirmation on submit', async () => {
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    const onConfirm = vi.fn();
    try {
      await act(async () => root.render(<JobWorkflowDialog
        dialog={{ kind: 'cancel', presentation: cancelPresentation }}
        pending={false} onClose={() => {}} onConfirm={onConfirm}
      />));
      expect(host.textContent).toContain('İptal edilen iş yeniden açılamaz');
      expect(host.querySelector('textarea')?.required).toBe(true);
      const confirm = buttonByName(host, 'İşi iptal et')!;
      expect(confirm.disabled).toBe(false);
      await act(async () => { confirm.click(); });
      await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
      expect(onConfirm).not.toHaveBeenCalled();
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('Neden alanı zorunludur.');
      const textarea = host.querySelector('textarea')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, '  Neden  ');
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { confirm.click(); });
      expect(onConfirm).toHaveBeenCalledWith('Neden');
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('shows assigned Staff withdrawal and cancellation actions while waiting', () => {
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      assignedTo: staff.id,
      assignee: { id: staff.id, name: staff.name },
      workflowContext: contextWith(
        ['CANCEL'],
        ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'VIEW_NOTES'],
        waitingLifecycle,
      ),
    };
    const html = renderToStaticMarkup(<JobDetailPanel job={meeting} items={[]} user={staff}
      pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('Kontrolden geri çek ve düzenle');
    expect(html).toContain('İşi iptal et');
    expect(html).not.toContain('İş kayıtlarını inceleyerek karar verin.');
  });

  it('opens the edit form only after a waiting Staff meeting is withdrawn', async () => {
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      assignedTo: staff.id,
      assignee: { id: staff.id, name: staff.name },
      dueDate: '2026-07-20',
      workflowContext: contextWith(
        ['CANCEL'],
        ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'VIEW_NOTES'],
        waitingLifecycle,
      ),
    };
    const details = {
      jobCardId: meeting.id, meetingAt: '2026-07-16T10:00:00.000Z', outcome: 'NO_DECISION',
      meetingSummary: 'İlk görüşme', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: meeting.version,
    };
    const customer = {
      id: 'c1', organizationId: 'org-1', name: 'Klinik', customerType: 'clinic',
      taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
      assignedStaffUserId: null, assignedStaffName: null, status: 'active', version: 1,
      primaryContact: null,
    };
    const requests: Array<{ url: string; method: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input)); const method = init?.method ?? 'GET'; requests.push({ url, method });
      if (url.split('?')[0]!.endsWith('/withdraw-from-approval') && method === 'POST') {
        return Response.json({
          ...meeting,
          status: 'IN_PROGRESS',
          version: 5,
          workflowContext: contextWith(
            ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
            ['EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
            { startedAt: '2026-07-17T09:00:00.000Z' },
          ),
        });
      }
      if (url.includes('/meeting-details')) return Response.json(details);
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.startsWith('/api/customers?')) {
        return Response.json({ items: [customer], total: 1, limit: 200, offset: 0 });
      }
      if (url.includes('/api/customers/c1/contacts?')) {
        return Response.json({ items: [], total: 0, limit: 200, offset: 0 });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
      throw new Error(`Unexpected request: ${method} ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={staff} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      expect(host.querySelector('#meeting-edit-title')).toBeNull();
      const edit = buttonByName(host, 'Kontrolden geri çek ve düzenle')!;
      await act(async () => { edit.click(); await flush(); });
      expect(requests.some((request) => request.method === 'POST'
        && request.url.split('?')[0]!.endsWith('/withdraw-from-approval'))).toBe(false);
      await act(async () => {
        buttonByName(host, 'Geri çek ve düzenle')!.click();
        await flush();
      });
      expect(requests.some((request) => request.method === 'POST'
        && request.url.split('?')[0]!.endsWith('/withdraw-from-approval'))).toBe(true);
      expect(host.querySelector('#meeting-edit-title')).not.toBeNull();
      expect((host.querySelector('#meeting-edit-title') as HTMLInputElement).value).toBe(meeting.title);
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('sends approve and revision with the current backend version', async () => {
    const approve = vi.fn().mockResolvedValue({ ...job, status: 'COMPLETED', version: 5 });
    const revise = vi.fn().mockResolvedValue({ ...job, status: 'REVISION_REQUESTED', version: 5 });
    const refresh = vi.fn();
    await runManagerJobCommand(job, 'approve', '', { approve, revise, refresh, createActionId: () => 'approve-1' });
    await runManagerJobCommand(job, 'revise', 'Miktarı doğrulayın', { approve, revise, refresh, createActionId: () => 'revise-1' });
    expect(approve).toHaveBeenCalledWith('job-1', { clientActionId: 'approve-1', expectedVersion: 4 });
    expect(revise).toHaveBeenCalledWith('job-1', { clientActionId: 'revise-1', expectedVersion: 4, revisionReason: 'Miktarı doğrulayın' });
  });

  it('refetches after manager version conflict', async () => {
    const refreshed = { ...job, version: 5 };
    const refresh = vi.fn().mockResolvedValue(refreshed);
    const result = await runManagerJobCommand(job, 'approve', '', {
      approve: vi.fn().mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Güncellendi')),
      revise: vi.fn(), refresh, createActionId: () => 'approve-1',
    });
    expect(result).toEqual({ kind: 'conflict', job: refreshed });
  });

  it('never requests delivery items for a General Task, including conflict truth reload', async () => {
    const initialTask: JobCard = {
      ...job,
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      title: 'Klinik dönüşünü takip et',
      description: 'Sonucu karta yaz.',
      priority: 'high',
      dueDate: '2026-07-20',
      contactId: 'contact-1',
      contact: { id: 'contact-1', name: 'Dr. Ayşe' },
      workflowContext: contextWith(['START', 'CANCEL'], ['VIEW_NOTES'], {
        acceptedAt: '2026-07-17T09:00:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const refreshedTask = {
      ...initialTask,
      version: 5,
      workflowContext: contextWith(['START', 'CANCEL'], ['VIEW_NOTES'], {
        acceptedAt: '2026-07-17T09:00:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    let detailReads = 0;
    let deliveryReads = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) {
        deliveryReads += 1;
        return Response.json({ items: [] });
      }
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        return Response.json({ error: 'İş güncellendi.', code: 'VERSION_CONFLICT' }, { status: 409 });
      }
      if (detailUrlMatches(url, 'job-1')) {
        detailReads += 1;
        return Response.json(detailReads === 1 ? initialTask : refreshedTask);
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={staff} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      expect(host.textContent).toContain('Genel görev');
      expect(host.textContent).not.toContain('Teslim bilgileri');
      const start = buttonByName(host, 'İşi başlat')!;
      await act(async () => {
        start.click();
        await flush();
      });

      expect(detailReads).toBe(2);
      expect(deliveryReads).toBe(0);
      expect(host.textContent).toContain('En güncel durum gösteriliyor');
    } finally {
      await act(async () => root.unmount()); host.remove();
    }
  });

  it('loads only meeting details for Sales Meeting and retries one version mismatch', async () => {
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'IN_PROGRESS',
      title: 'Satış görüşmesi',
      dueDate: '2026-07-20',
      workflowContext: contextWith(
        ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        ['EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
        { startedAt: '2026-07-17T09:00:00.000Z' },
      ),
    };
    let jobReads = 0; let meetingReads = 0; let deliveryReads = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) { deliveryReads += 1; return Response.json({ items: [] }); }
      if (url.includes('/meeting-details')) {
        meetingReads += 1; return Response.json({
          jobCardId: 'job-1', meetingAt: null,
          outcome: null, meetingSummary: null, nextFollowUpAt: null,
          metContactId: null, metContact: null,
          jobCardVersion: meetingReads === 1 ? meeting.version - 1 : meeting.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) { jobReads += 1; return Response.json(meeting); }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={manager}
          onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      expect(jobReads).toBe(2); expect(meetingReads).toBe(2); expect(deliveryReads).toBe(0);
      expect(host.textContent).toContain('Görüşme sonucu');
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it.each(['NEW', 'ACCEPTED'] as const)(
    'does not request or render meeting result for a %s Sales Meeting',
    async (status) => {
      const meeting: JobCard = {
        ...job,
        type: 'SALES_MEETING',
        engagementKind: 'SALES_MEETING',
        status,
        title: 'Planlanan görüşme',
        dueDate: '2026-07-20',
        scheduledAt: '2026-07-20T10:00:00.000Z',
        workflowContext: contextWith(
          status === 'NEW' ? ['ACCEPT_ASSIGNMENT', 'CANCEL'] : ['START', 'CANCEL'],
          ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
          status === 'ACCEPTED'
            ? {
              acceptedAt: '2026-07-17T08:30:00.000Z',
              acceptedBy: { id: 's1', name: 'Ayşe Personel' },
            }
            : {},
        ),
      };
      let meetingReads = 0;
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = withoutSaleCapability(String(input));
        if (url.includes('/meeting-details')) { meetingReads += 1; throw new Error('unexpected'); }
        if (url.includes('/notes?')) return Response.json(page);
        if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
        if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
        throw new Error(`Unexpected request: ${url}`);
      }));
      const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
      try {
        await act(async () => {
          root.render(<JobDetailScreen jobId="job-1" user={staff}
            onBack={() => {}} onChanged={() => {}} />);
          await flush();
        });
        expect(meetingReads).toBe(0);
        expect(host.textContent).not.toContain('Görüşme sonucu');
        expect(Array.from(host.querySelectorAll('h2')).some((el) => el.textContent === 'Notlar')).toBe(true);
      } finally { await act(async () => root.unmount()); host.remove(); }
    },
  );

  it('projects submit readiness errors into the meeting form and focuses the summary', async () => {
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'IN_PROGRESS',
      title: 'Satış görüşmesi',
      dueDate: '2026-07-20',
      assignedTo: staff.id,
      assignee: { id: staff.id, name: staff.name },
      workflowContext: {
        ...contextWith(
          ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
          ['EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
          { startedAt: '2026-07-17T09:00:00.000Z' },
        ),
        // VISIT-SUBMIT-001: the client guard trusts canonical readiness; the
        // server can still reject a raced or stale "ready" snapshot, and that
        // MEETING_NOT_READY response must keep projecting into the form.
        submissionReadiness: {
          evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true,
          items: [{ code: 'MEETING_SUMMARY_PRESENT', state: 'met', field: 'meetingSummary' }],
        },
      },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          jobCardId: 'job-1', meetingAt: null, outcome: null, meetingSummary: null,
          nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: meeting.version,
        });
      }
      if (url.includes('/follow-up-suggestion')) {
        return Response.json({
          scheduledAt: '2026-07-24T10:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: staff.id,
          followUpInstructions: 'Takip: Satış görüşmesi',
          evaluation: {
            level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        return Response.json({
          error: 'Satış görüşmesi yapılandırılmış sonuç bilgileri tamamlanmalıdır.',
          code: 'MEETING_NOT_READY',
          details: {
            fieldErrors: {
              meetingAt: 'Gerçekleşme zamanı zorunludur.', outcome: 'Sonuç zorunludur.',
              meetingSummary: 'Özet zorunludur.', nextFollowUpAt: 'Takip zamanı geçersizdir.',
              hiddenRelation: 'Gizli bilgi',
            },
          },
        }, { status: 400 });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={staff}
          onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      const submit = buttonByName(host, 'Kontrole gönder')!;
      await act(async () => { submit.click(); await flush(); });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('form textarea')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
          ?.set?.call(textarea, 'Görüşme sonucu kaydedildi');
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        buttonByName(dialog, 'Kontrole gönder')!.click();
        await flush();
      });

      const drawer = host.querySelector('.meeting-result-drawer [role="dialog"]')!;
      const alert = drawer.querySelector<HTMLElement>('.detail-feedback-error[role="alert"]')!;
      expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      expect(host.querySelector('[data-job-detail-section="feedback"]')).toBeNull();
      expect(alert).toBe(document.activeElement);
      expect(alert.textContent).toContain('yapılandırılmış sonuç bilgileri');
      for (const [controlId, errorId] of [
        ['meeting-actual-at', 'meeting-actual-at-error'],
        ['meeting-outcome', 'meeting-outcome-error'],
        ['meeting-summary', 'meeting-summary-error'],
      ]) {
        const control = host.querySelector(`#${controlId}`);
        expect(control?.getAttribute('aria-invalid')).toBe('true');
        expect(control?.getAttribute('aria-describedby')).toContain(errorId);
      }
      expect(host.textContent).not.toContain('Gizli bilgi');
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it('stops after the second meeting version mismatch and offers an explicit retry', async () => {
    const meeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'IN_PROGRESS',
      title: 'Satış görüşmesi',
      dueDate: '2026-07-20',
      workflowContext: contextWith(
        ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        ['VIEW_MEETING_RESULT', 'VIEW_NOTES'],
        { startedAt: '2026-07-17T09:00:00.000Z' },
      ),
    };
    let jobReads = 0; let meetingReads = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        meetingReads += 1;
        return Response.json({
          jobCardId: 'job-1', meetingAt: null, outcome: null, meetingSummary: null,
          nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: meeting.version - 1,
        });
      }
      if (detailUrlMatches(url, 'job-1')) { jobReads += 1; return Response.json(meeting); }
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={manager}
          onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      expect(jobReads).toBe(2); expect(meetingReads).toBe(2);
      expect(host.textContent).toContain('İş ve görüşme bilgileri eşleşmedi');
      expect(buttonByName(host, 'Tekrar dene')).not.toBeNull();
    } finally { await act(async () => root.unmount()); host.remove(); }
  });

  it.each([
    [
      'revision',
      job,
      'Düzeltme için personele geri gönder',
      'Düzeltme için geri gönder',
      'Düzeltme nedeni',
      '/request-revision',
      'REVISION_REQUESTED',
    ],
    [
      'cancel',
      {
        ...job,
        status: 'NEW' as const,
        workflowContext: contextWith(['ACCEPT_ASSIGNMENT', 'CANCEL'], []),
      },
      'İşi iptal et',
      'İşi iptal et',
      'İptal nedeni',
      '/cancel',
      'CANCELLED',
    ],
  ])('focuses the success message after a successful %s changes lifecycle actions', async (
    _kind, initialJob, triggerName, confirmName, reasonLabel, endpoint, nextStatus,
  ) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(page);
      if (url.includes('/activity?')) return Response.json({ ...page, limit: 50 });
      if (url.endsWith(endpoint) && init?.method === 'POST') {
        return Response.json({
          ...initialJob,
          status: nextStatus,
          version: initialJob.version + 1,
          workflowContext: contextWith([], nextStatus === 'CANCELLED' ? [] : ['VIEW_NOTES'], {
            ...(nextStatus === 'REVISION_REQUESTED'
              ? {
                revisionRequestedAt: '2026-07-17T11:00:00.000Z',
                revisionReason: `${reasonLabel} açıklaması`,
              }
              : {
                cancelledAt: '2026-07-17T11:00:00.000Z',
                cancelReason: `${reasonLabel} açıklaması`,
                cancelledFromStatus: 'NEW',
              }),
          }),
        });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(initialJob);
      throw new Error(`Unexpected request: ${url}`);
    }));
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(<JobDetailScreen jobId="job-1" user={manager} onBack={() => {}} onChanged={() => {}} />);
        await flush();
      });
      const trigger = buttonByName(host, triggerName)!;
      await act(async () => trigger.click());
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, `${reasonLabel} açıklaması`);
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        buttonByName(dialog, confirmName)!.click();
        await flush();
        await renderFrame();
      });
      const feedback = host.querySelector<HTMLElement>('[role="status"]')!;
      expect(feedback.tabIndex).toBe(-1);
      expect(document.activeElement).toBe(feedback);
    } finally {
      await act(async () => root.unmount()); host.remove();
    }
  });
});
