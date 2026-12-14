/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { SaleDeliverySection } from '../src/jobs/SaleDeliveryLinks';
import type { DeliveryContinuity } from '../src/jobs/delivery-continuity-api';
import type { JobCard, JobLifecycleFacts, JobWorkflowContext, LinkedDelivery } from '../src/jobs/jobs-api';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import type { CurrentUser } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Mehmet Yönetici', email: 'm@x',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};

const RECONCILIATION_DECLARED = 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel '
  + 'teslimat beyanı bulunuyor. Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.';
const RECONCILIATION_UNVERIFIABLE = 'Mutabakat gerekiyor: Önceki teslimat geçmişi doğrulanamıyor. '
  + 'Yeni teslimat öncesinde önceki teslimat kayıtlarının yönetici tarafından incelenmesi gerekiyor.';
const INVALID_CHAIN_WARNING = 'Teslimat geçmişi doğrulanamıyor. Bağlı teslimat kayıtları tutarlı bir '
  + 'sıra oluşturmuyor; kayıtların yönetici tarafından incelenmesi gerekiyor.';

function continuity(overrides: Partial<DeliveryContinuity> = {}): DeliveryContinuity {
  return {
    saleId: 'sale-1',
    saleVersion: 7,
    chainStatus: 'VALID',
    current: {
      attemptNumber: 1,
      id: 'delivery-1',
      version: 4,
      status: 'COMPLETED',
      scheduledAt: '2026-12-12T09:00:00.000Z',
    },
    previous: [],
    evidenceClass: 'STARTED',
    reconciliationRequired: false,
    availableAction: 'NONE',
    blockedReason: 'FEATURE_DISABLED',
    confirmationRequired: false,
    ...overrides,
  };
}

async function flush() {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SaleDeliverySection', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function renderSection(
    props: {
      saleId?: string;
      linkedDelivery?: LinkedDelivery | null;
      refreshKey?: string | number;
    },
    fetch: ReturnType<typeof vi.fn>,
  ) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<SaleDeliverySection
        saleId={props.saleId ?? 'sale-1'}
        linkedDelivery={props.linkedDelivery}
        refreshKey={props.refreshKey}
      />);
      await flush(); await flush();
    });
  }

  it('shows "Henüz planlanmadı" when the sale has no delivery attempt', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({ current: null, evidenceClass: 'NONE' })));
    await renderSection({}, fetch);
    expect(host.textContent).toContain('Teslimat');
    expect(host.textContent).toContain('Henüz planlanmadı');
    expect(host.querySelector('details')).toBeNull();
    expect(host.querySelector('a')).toBeNull();
  });

  it('shows a single attempt with its status chip, scheduled date and delivery link', async () => {
    const fetch = vi.fn(async () => Response.json(continuity()));
    await renderSection({}, fetch);
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section).not.toBeNull();
    // A first attempt is just "Teslim işi"; the ordinal appears only once a
    // previous attempt exists.
    expect(section.textContent).toContain('Teslim işi');
    expect(section.textContent).not.toContain('1. teslimat denemesi');
    // SALE-003.1B: the status is the owned chip, not a bold text line.
    const chip = section.querySelector('.sale-delivery-status .status-chip');
    expect(chip?.getAttribute('data-status')).toBe('COMPLETED');
    expect(chip?.textContent).toContain('Tamamlandı');
    expect(section.querySelector('.sale-delivery-status strong')).toBeNull();
    expect(section.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-12T09:00:00.000Z');
    const link = section.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/jobs/delivery-1');
    expect(link?.textContent).toBe('Teslim işini aç');
    expect(link?.classList.contains('sale-delivery-link')).toBe(true);
    expect(section.querySelector('details')).toBeNull();
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('shows the "another staff member delivers" sentence when the attempt id is hidden', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      current: { attemptNumber: 1, id: null, version: null, status: 'NEW', scheduledAt: null },
    })));
    await renderSection({}, fetch);
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.textContent).toContain('başka bir personel teslim ediyor');
    expect(section.textContent).toContain('Belirtilmedi');
    expect(section.querySelector('a')).toBeNull();
  });

  it('shows the current attempt first and the previous attempts collapsed, newest first', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      current: {
        attemptNumber: 3, id: 'delivery-3', version: 5, status: 'COMPLETED',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
      previous: [
        {
          attemptNumber: 1, id: 'delivery-1', status: 'CANCELLED',
          scheduledAt: '2026-12-08T09:00:00.000Z', reason: 'Araç arızası',
        },
        {
          attemptNumber: 2, id: 'delivery-2', status: 'CANCELLED',
          scheduledAt: '2026-12-10T09:00:00.000Z', reason: 'Müşteri yerinde bulunamadı',
        },
      ],
      evidenceClass: 'DECLARED',
    })));
    await renderSection({}, fetch);
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.textContent).toContain('3. teslimat denemesi');

    const details = section.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('Önceki denemeler (2)');
    expect(details.querySelector('summary')?.tagName).toBe('SUMMARY');

    const rows = [...details.querySelectorAll('li')].map((row) => row.textContent ?? '');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('2. deneme');
    expect(rows[0]).toContain('Müşteri yerinde bulunamadı');
    expect(rows[0]).toContain('İptal edildi');
    expect(rows[1]).toContain('1. deneme');
    expect(rows[1]).toContain('Araç arızası');

    // The current attempt is rendered before the history disclosure.
    const current = section.querySelector('.sale-delivery-attempt')!;
    expect(current.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('distinguishes a V3 partial report from a recorded physical delivery', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      current: { attemptNumber: 1, id: 'delivery-1', version: 2, status: 'INVALIDATED', scheduledAt: null },
      evidenceClass: 'NONE', reconciliationRequired: true, blockedReason: 'RECONCILIATION',
    })));
    await renderSection({}, fetch);
    expect(host.querySelector('[data-delivery-reconciliation]')?.textContent).toContain('kısmi teslim bildirildi');
    expect(host.textContent).not.toContain('fiziksel teslimat beyanı');
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders the reconciliation warning for DECLARED evidence without suggesting a new delivery', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      current: { attemptNumber: 1, id: 'delivery-1', version: 2, status: 'CANCELLED', scheduledAt: null },
      previous: [],
      evidenceClass: 'DECLARED',
      reconciliationRequired: true,
    })));
    await renderSection({}, fetch);
    const warning = host.querySelector('[data-delivery-reconciliation="true"]')!;
    expect(warning.textContent).toBe(RECONCILIATION_DECLARED);
    expect(host.textContent).not.toMatch(/yeni teslimat oluştur|bağsız teslim/i);
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('renders the unverifiable reconciliation warning for UNVERIFIABLE evidence', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      reconciliationRequired: true,
    })));
    await renderSection({}, fetch);
    const warning = host.querySelector('[data-delivery-reconciliation="true"]')!;
    expect(warning.textContent).toBe(RECONCILIATION_UNVERIFIABLE);
    expect(host.textContent).toContain('Henüz planlanmadı');
  });

  it('keeps the Teslimat section, error line and reload while falling back to the linked delivery summary', async () => {
    let calls = 0;
    const fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('network down');
      return Response.json(continuity());
    });
    await renderSection({ linkedDelivery: { id: 'delivery-9', status: 'NEW' } }, fetch);

    const fallback = host.querySelector('[data-sale-delivery-section="error"]')!;
    expect(fallback).not.toBeNull();
    expect(fallback.tagName).toBe('SECTION');
    expect(fallback.querySelector('h2')?.textContent).toBe('Teslimat');
    expect(fallback.getAttribute('aria-labelledby')).toBe(fallback.querySelector('h2')?.id);

    const errorLine = fallback.querySelector('.sale-delivery-error')!;
    expect(errorLine.getAttribute('role')).toBe('status');
    expect(errorLine.textContent).toContain('Teslimat geçmişi yüklenemedi. '
      + 'Bağlı teslimat özeti aşağıda; yeniden deneyebilirsiniz.');
    expect(errorLine.querySelector('svg')).not.toBeNull();

    // The legacy facts render inline: no second card and no second heading.
    expect(fallback.querySelectorAll('.sale-pair-note')).toHaveLength(0);
    expect(fallback.querySelectorAll('h3')).toHaveLength(0);
    expect([...fallback.querySelectorAll('h2')].map((node) => node.textContent)).toEqual(['Teslimat']);
    const summary = fallback.querySelector('[data-sale-delivery-link="true"]')!;
    expect(summary.querySelector('a')?.getAttribute('href')).toBe('/jobs/delivery-9');
    expect(summary.querySelector('a')?.classList.contains('sale-delivery-link')).toBe(true);
    expect(summary.textContent).toContain('Atandı');

    const button = fallback.querySelector('button')!;
    expect(button.textContent).toBe('Yeniden yükle');
    expect(fallback.querySelectorAll('button')).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[1]?.method).toBeUndefined();

    await act(async () => {
      button.click();
      await flush(); await flush();
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]?.[1]?.method).toBeUndefined();
    expect(host.querySelector('[data-sale-delivery-section="ready"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Teslimat geçmişi yüklenemedi');
    expect(host.querySelectorAll('button')).toHaveLength(0);
  });

  it('keeps the heading, a fallback-free error line and the reload when no linked delivery is exposed', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('network down');
    });
    await renderSection({ linkedDelivery: undefined }, fetch);
    const fallback = host.querySelector('[data-sale-delivery-section="error"]')!;
    expect(fallback.tagName).toBe('SECTION');
    expect(fallback.querySelector('h2')?.textContent).toBe('Teslimat');
    expect(fallback.querySelector('.sale-delivery-error')?.textContent)
      .toContain('Teslimat geçmişi yüklenemedi. Yeniden deneyebilirsiniz.');
    expect(fallback.querySelector('[data-sale-delivery-link="true"]')).toBeNull();
    expect(fallback.querySelector('button')?.textContent).toBe('Yeniden yükle');
    expect(fallback.querySelectorAll('button')).toHaveLength(1);
  });

  it('re-reads the continuity when the job detail reload signal changes', async () => {
    const fetch = vi.fn(async () => Response.json(continuity()));
    await renderSection({ refreshKey: 0 }, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      root.render(<SaleDeliverySection saleId="sale-1" linkedDelivery={null} refreshKey={1} />);
      await flush(); await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  // P2-01: the canonical commit signal is a string so the page can combine its
  // timeline key with its canonical revision counter.
  it('accepts a string refresh signal and re-reads on a later value', async () => {
    const fetch = vi.fn(async () => Response.json(continuity()));
    await renderSection({ refreshKey: '0:0' }, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      root.render(<SaleDeliverySection saleId="sale-1" linkedDelivery={null} refreshKey="0:1" />);
      await flush(); await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the previous content visible, marked busy, while a background refresh is pending', async () => {
    let release: (() => void) | null = null;
    const fetch = vi.fn()
      .mockImplementationOnce(async () => Response.json(continuity()))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {
        release = () => resolve(Response.json(continuity({
          current: {
            attemptNumber: 1, id: 'delivery-1', version: 5, status: 'IN_PROGRESS',
            scheduledAt: '2026-12-12T09:00:00.000Z',
          },
        })));
      }));
    await renderSection({ refreshKey: 0 }, fetch);
    expect(host.querySelector('[data-sale-delivery-section="ready"]')).not.toBeNull();

    await act(async () => {
      root.render(<SaleDeliverySection saleId="sale-1" linkedDelivery={null} refreshKey={1} />);
      await flush();
    });

    // No loading flicker: the last ready content stays and the section is busy.
    const busySection = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(busySection).not.toBeNull();
    expect(busySection.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('[data-sale-delivery-section="loading"]')).toBeNull();
    expect(busySection.querySelector('.status-chip')?.getAttribute('data-status')).toBe('COMPLETED');

    await act(async () => {
      release!();
      await flush(); await flush();
    });
    const refreshed = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(refreshed.getAttribute('aria-busy')).toBeNull();
    expect(refreshed.querySelector('.status-chip')?.getAttribute('data-status')).toBe('IN_PROGRESS');
  });

  it('replaces the ready content with the error state when a refresh fails', async () => {
    let calls = 0;
    const fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 2) throw new TypeError('network down');
      return Response.json(continuity());
    });
    await renderSection({ refreshKey: 0, linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' } }, fetch);
    expect(host.querySelector('[data-sale-delivery-section="ready"]')).not.toBeNull();

    await act(async () => {
      root.render(<SaleDeliverySection saleId="sale-1"
        linkedDelivery={{ id: 'delivery-1', status: 'COMPLETED' }} refreshKey={1} />);
      await flush(); await flush();
    });

    const failed = host.querySelector('[data-sale-delivery-section="error"]')!;
    expect(failed).not.toBeNull();
    expect(failed.textContent).toContain('Teslimat geçmişi yüklenemedi');
    expect(failed.querySelector('[data-sale-delivery-link="true"] a')?.getAttribute('href'))
      .toBe('/jobs/delivery-1');
    expect(failed.querySelector('button')?.textContent).toBe('Yeniden yükle');
  });

  it('never lets a slower older response overwrite a newer one', async () => {
    const resolvers: Array<(response: Response) => void> = [];
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { resolvers.push(resolve); }));
    await renderSection({ refreshKey: 0 }, fetch);
    await act(async () => {
      root.render(<SaleDeliverySection saleId="sale-1" linkedDelivery={null} refreshKey={1} />);
      await flush();
    });
    expect(resolvers).toHaveLength(2);

    // The newer request answers first, then the older one arrives late.
    await act(async () => {
      resolvers[1]!(Response.json(continuity({
        current: {
          attemptNumber: 1, id: 'delivery-1', version: 6, status: 'IN_PROGRESS',
          scheduledAt: '2026-12-12T09:00:00.000Z',
        },
      })));
      await flush(); await flush();
    });
    await act(async () => {
      resolvers[0]!(Response.json(continuity({
        current: {
          attemptNumber: 1, id: 'delivery-1', version: 4, status: 'CANCELLED',
          scheduledAt: '2026-12-08T09:00:00.000Z',
        },
      })));
      await flush(); await flush();
    });

    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.querySelector('.status-chip')?.getAttribute('data-status')).toBe('IN_PROGRESS');
    expect(section.textContent).not.toContain('İptal edildi');
  });

  it('moves focus to the section heading when the reload succeeds', async () => {
    let calls = 0;
    const fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('network down');
      return Response.json(continuity());
    });
    await renderSection({ linkedDelivery: { id: 'delivery-9', status: 'NEW' } }, fetch);
    const button = host.querySelector('button')!;
    expect(document.activeElement).not.toBe(button);

    await act(async () => {
      button.click();
      await flush(); await flush();
    });

    const heading = host.querySelector('[data-sale-delivery-section="ready"] h2')!;
    expect(heading.textContent).toBe('Teslimat');
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
    expect(host.querySelector('button')).toBeNull();
  });

  it('keeps focus on the reload button when the retry fails again', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('network down');
    });
    await renderSection({ linkedDelivery: null }, fetch);
    const button = host.querySelector('button')!;
    await act(async () => {
      button.click();
      await flush(); await flush();
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    const retryButton = host.querySelector('[data-sale-delivery-section="error"] button')!;
    expect(retryButton.textContent).toBe('Yeniden yükle');
    expect(document.activeElement).toBe(retryButton);
  });

  // P2-02: an invalid chain is a warning, not a status, and never numbers or
  // orders attempts.
  it('shows one invalid-chain warning and the legacy facts without a history', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      chainStatus: 'INVALID',
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      reconciliationRequired: true,
      blockedReason: 'RECONCILIATION',
    })));
    await renderSection({ linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' } }, fetch);
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.getAttribute('data-delivery-chain')).toBe('invalid');
    expect(section.querySelector('h2')?.textContent).toBe('Teslimat');

    const warnings = section.querySelectorAll('.sale-delivery-warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.textContent).toBe(INVALID_CHAIN_WARNING);
    expect(warnings[0]!.querySelector('svg')).not.toBeNull();
    expect(section.querySelector('[data-delivery-reconciliation="true"]')).toBeNull();

    // No numbering, no history disclosure, no action.
    expect(section.querySelector('details')).toBeNull();
    expect(section.querySelector('.sale-delivery-attempt')).toBeNull();
    expect(section.textContent).not.toContain('teslimat denemesi');
    expect(section.textContent).not.toContain('Önceki denemeler');
    expect(section.textContent).not.toContain('Henüz planlanmadı');
    expect(section.querySelectorAll('button')).toHaveLength(0);

    // The existing delivery card stays reachable through the legacy facts.
    const fallback = section.querySelector('[data-sale-delivery-link="true"]')!;
    expect(fallback.querySelector('a')?.getAttribute('href')).toBe('/jobs/delivery-1');
    expect(fallback.querySelector('a')?.textContent).toBe('Teslim işini aç');
  });

  it('shows the "another staff member" sentence for an invalid chain without an id', async () => {
    const fetch = vi.fn(async () => Response.json(continuity({
      chainStatus: 'INVALID',
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      reconciliationRequired: true,
    })));
    await renderSection({ linkedDelivery: { id: null, status: 'CANCELLED' } }, fetch);
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.textContent).toContain('başka bir personel teslim ediyor');
    expect(section.querySelector('a')).toBeNull();
    expect(section.querySelectorAll('.sale-delivery-warning')).toHaveLength(1);
  });
});

describe('JobDetail SALE delivery regression', () => {
  let host: HTMLDivElement;
  let root: Root;

  const lifecycle: JobLifecycleFacts = {
    createdAt: '2026-12-01T08:00:00.000Z', acceptedAt: null, acceptedBy: null,
    startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
    approvedAt: null, approvedBy: null, approvalNote: null,
    revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
    cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
  };

  function context(): JobWorkflowContext {
    return {
      allowedCommands: [], allowedActions: ['VIEW_NOTES'],
      startLocationCaptureEnabled: false, submitLocationCaptureEnabled: false,
      lifecycle, submissionReadiness: null,
    };
  }

  function card(overrides: Partial<JobCard>): JobCard {
    return {
      id: 'sale-1', organizationId: 'org-1', type: 'SALE', engagementKind: null,
      status: 'COMPLETED', version: 7, title: 'Kasım anlaşması', description: null,
      customerId: 'c1', contactId: null, assignedTo: manager.id, createdBy: manager.id,
      priority: 'normal', dueDate: null, scheduledAt: null, scheduledEndsAt: null,
      assignee: { id: manager.id, name: manager.name },
      customer: { id: 'c1', name: 'ABC Klinik' }, contact: null,
      followUpContext: null, followUpProposal: null,
      earlyStartAuthorization: null, submitLocationComparison: null,
      changeRequest: null, assignmentOffer: null,
      hasOpenOverdueIncident: false, correctionDueAt: null,
      retrospectiveRecordedAt: null,
      pastMeetingRecordAvailable: false,
      pastMeetingResultPending: false,
      meetingHeldDecisionAvailable: false,
      meetingHeldDeclaration: null,
      workflowContext: context(),
      ...overrides,
    };
  }

  const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };

  function detailFetch(job: JobCard, continuityBody: DeliveryContinuity) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'https://test.invalid');
      const path = url.pathname;
      if (path.endsWith('/delivery-continuity')) return Response.json(continuityBody);
      if (path.endsWith('/sale-details')) {
        return Response.json({
          jobCardId: job.id, jobCardVersion: job.version, soldAt: '2026-12-01T09:30:00.000Z',
          saleContact: null, sourceVisit: { kind: 'STANDALONE' }, items: [],
        });
      }
      if (path.endsWith('/sale-create-context')) throw new Error('Unexpected sale-create-context');
      if (path.endsWith('/sales')) return Response.json({ ...emptyPage, limit: 20 });
      if (path.endsWith('/activity')) return Response.json({ ...emptyPage, limit: 50 });
      if (path === '/api/notifications/read-by-entity') return Response.json({ updated: 0 });
      if (path.endsWith('/notes')) return Response.json({ ...emptyPage, nextCursor: null });
      if (path.endsWith('/overdue-incidents')) return Response.json(emptyPage);
      if (path.endsWith('/follow-ups')) return Response.json({ ...emptyPage, limit: 100 });
      if (path.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (path === '/api/calendar/assignees') return Response.json({ items: [] });
      if (path === '/api/staff') return Response.json([]);
      if (path === `/api/job-cards/${job.id}`) return Response.json(job);
      throw new Error(`Unexpected request: ${url.pathname}`);
    });
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders the read-only Teslimat section on a SALE detail', async () => {
    const job = card({ linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' } });
    const fetch = detailFetch(job, continuity());
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={job.id} user={manager} onChanged={() => {}} />);
      await flush(); await flush(); await flush();
    });
    expect(host.textContent).toContain('Satış anlaşması');
    expect(host.querySelector('[data-sale-delivery-section="ready"]')).not.toBeNull();
    // Peer section of "Satış anlaşması": a plain h2, not the compact card heading.
    const heading = host.querySelector('[data-sale-delivery-section="ready"] h2');
    expect(heading?.textContent).toBe('Teslimat');
    expect(heading?.classList.contains('sale-pair-heading')).toBe(false);
    expect(host.querySelector('[data-sale-delivery-section="ready"] a')?.getAttribute('href'))
      .toBe('/jobs/delivery-1');
    // Slice B never renders a write control on this section.
    const sectionButtons = host.querySelector('[data-sale-delivery-section="ready"]')!
      .querySelectorAll('button');
    expect(sectionButtons).toHaveLength(0);
  });

  it('keeps the PRODUCT_DELIVERY provenance line unchanged', async () => {
    const job = card({
      id: 'delivery-9', type: 'PRODUCT_DELIVERY', status: 'NEW',
      title: 'ABC Klinik ürün teslimi', scheduledAt: '2026-12-12T09:00:00.000Z',
      deliverySourceSaleId: 'sale-1',
    });
    const fetch = detailFetch(job, continuity());
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={job.id} user={manager} onChanged={() => {}} />);
      await flush(); await flush(); await flush();
    });
    const provenance = host.querySelector('[data-delivery-provenance="true"]');
    expect(provenance?.textContent).toContain('Satış kaydından oluşturuldu');
    expect(provenance?.querySelector('a')?.getAttribute('href')).toBe('/jobs/sale-1');
    expect(host.querySelector('[data-sale-delivery-section]')).toBeNull();
    expect(fetch.mock.calls.some(([input]) => String(input).endsWith('/delivery-continuity'))).toBe(false);
  });

  const staffUser: CurrentUser = {
    ...manager, id: 'staff-1', name: 'Ayşe Personel', email: 'a@x', role: 'STAFF',
  };

  function invalidChain(): DeliveryContinuity {
    return continuity({
      chainStatus: 'INVALID',
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      reconciliationRequired: true,
      blockedReason: 'RECONCILIATION',
    });
  }

  it('renders the invalid chain for a MANAGER without attempt numbering or history', async () => {
    const job = card({ linkedDelivery: { id: 'delivery-1', status: 'CANCELLED' } });
    const fetch = detailFetch(job, invalidChain());
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={job.id} user={manager} onChanged={() => {}} />);
      await flush(); await flush(); await flush();
    });
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.getAttribute('data-delivery-chain')).toBe('invalid');
    expect(section.querySelectorAll('.sale-delivery-warning')).toHaveLength(1);
    expect(section.querySelector('details')).toBeNull();
    // No attempt numbering and no history; SALE-003.1C adds the disabled
    // reconciliation action whose label names the replacement, not a number.
    expect(section.querySelector('.sale-delivery-attempt')).toBeNull();
    expect(section.textContent).not.toMatch(/\d+\. teslimat denemesi/);
    const action = section.querySelector('button');
    expect(action?.textContent).toBe('Yeni teslimat denemesi oluştur');
    expect(action?.getAttribute('aria-disabled')).toBe('true');
    expect(action?.hasAttribute('disabled')).toBe(false);
    expect(action?.getAttribute('aria-describedby')).toBe(
      section.querySelector('.sale-delivery-warning')?.id,
    );
    expect(section.querySelector('[data-sale-delivery-link="true"] a')?.getAttribute('href'))
      .toBe('/jobs/delivery-1');
  });

  it('renders the invalid chain for a STAFF sale owner with a hidden attempt id', async () => {
    const job = card({
      assignedTo: staffUser.id,
      assignee: { id: staffUser.id, name: staffUser.name },
      linkedDelivery: { id: null, status: 'CANCELLED' },
    });
    const fetch = detailFetch(job, invalidChain());
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={job.id} user={staffUser} onChanged={() => {}} />);
      await flush(); await flush(); await flush();
    });
    const section = host.querySelector('[data-sale-delivery-section="ready"]')!;
    expect(section.getAttribute('data-delivery-chain')).toBe('invalid');
    expect(section.textContent).toContain('başka bir personel teslim ediyor');
    expect(section.querySelectorAll('.sale-delivery-warning')).toHaveLength(1);
    expect(section.querySelector('a')).toBeNull();
    expect(section.querySelector('details')).toBeNull();
  });
});

describe('SALE delivery realtime refresh', () => {
  let host: HTMLDivElement;
  let root: Root;

  class FakeRealtimeEventSource implements RealtimeEventSource {
    private readonly listeners = new Map<string, Set<EventListener>>();

    addEventListener(type: string, listener: EventListener) {
      const listeners = this.listeners.get(type) ?? new Set<EventListener>();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type: string, listener: EventListener) {
      this.listeners.get(type)?.delete(listener);
    }

    close() {}

    private emit(type: string, event: Event) {
      this.listeners.get(type)?.forEach((listener) => listener(event));
    }

    open() { this.emit('open', new Event('open')); }

    jobUpdated(resourceKey: string) {
      this.emit('servora.change', new MessageEvent('servora.change', {
        data: JSON.stringify({
          id: String(Date.now()),
          type: 'job.updated',
          entity: { type: 'job-card', id: 'sale-1' },
          resourceKeys: [resourceKey],
          occurredAt: '2026-12-12T10:00:00.000Z',
        }),
      }));
    }
  }

  const lifecycle: JobLifecycleFacts = {
    createdAt: '2026-12-01T08:00:00.000Z', acceptedAt: null, acceptedBy: null,
    startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
    approvedAt: null, approvedBy: null, approvalNote: null,
    revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
    cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
  };

  function saleCard(version: number): JobCard {
    return {
      id: 'sale-1', organizationId: 'org-1', type: 'SALE', engagementKind: null,
      status: 'COMPLETED', version, title: 'Kasım anlaşması', description: null,
      customerId: 'c1', contactId: null, assignedTo: manager.id, createdBy: manager.id,
      priority: 'normal', dueDate: null, scheduledAt: null, scheduledEndsAt: null,
      assignee: { id: manager.id, name: manager.name },
      customer: { id: 'c1', name: 'ABC Klinik' }, contact: null,
      followUpContext: null, followUpProposal: null,
      earlyStartAuthorization: null, submitLocationComparison: null,
      changeRequest: null, assignmentOffer: null,
      hasOpenOverdueIncident: false, correctionDueAt: null,
      retrospectiveRecordedAt: null,
      pastMeetingRecordAvailable: false,
      pastMeetingResultPending: false,
      meetingHeldDecisionAvailable: false,
      meetingHeldDeclaration: null,
      linkedDelivery: { id: 'delivery-1', status: 'COMPLETED' },
      workflowContext: {
        allowedCommands: [], allowedActions: ['VIEW_NOTES'],
        startLocationCaptureEnabled: false, submitLocationCaptureEnabled: false,
        lifecycle, submissionReadiness: null,
      },
    };
  }

  /** Mutable server state: the realtime read must observe the newer snapshot. */
  function mutableFetch(server: {
    job: JobCard;
    continuity: DeliveryContinuity;
    detailReads: number;
    continuityReads: number;
  }) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'https://test.invalid').pathname;
      if (path.endsWith('/delivery-continuity')) {
        server.continuityReads += 1;
        return Response.json(server.continuity);
      }
      if (path.endsWith('/sale-details')) {
        return Response.json({
          jobCardId: server.job.id, jobCardVersion: server.job.version,
          soldAt: '2026-12-01T09:30:00.000Z', saleContact: null,
          sourceVisit: { kind: 'STANDALONE' }, items: [],
        });
      }
      if (path.endsWith('/sales')) return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
      if (path.endsWith('/activity')) return Response.json({ items: [], total: 0, limit: 50, offset: 0 });
      if (path === '/api/notifications/read-by-entity') return Response.json({ updated: 0 });
      if (path.endsWith('/notes')) return Response.json({ items: [], total: 0, limit: 25, offset: 0, nextCursor: null });
      if (path.endsWith('/overdue-incidents')) return Response.json({ items: [], total: 0, limit: 25, offset: 0 });
      if (path.endsWith('/follow-ups')) return Response.json({ items: [], total: 0, limit: 100, offset: 0 });
      if (path.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (path === '/api/calendar/assignees') return Response.json({ items: [] });
      if (path === '/api/staff') return Response.json([]);
      if (path === '/api/job-cards/sale-1') {
        server.detailReads += 1;
        return Response.json(server.job);
      }
      throw new Error(`Unexpected request: ${path}`);
    });
  }

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function settle() {
    await act(async () => {
      await flush(); await flush(); await flush();
    });
  }

  async function renderScreen(source: FakeRealtimeEventSource, fetch: ReturnType<typeof vi.fn>) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="sale-1" user={manager} onChanged={() => {}} />
      </RealtimeProvider>);
    });
    await settle();
  }

  it('re-reads the canonical detail and the continuity view on a job-detail invalidation', async () => {
    const source = new FakeRealtimeEventSource();
    const server = {
      job: saleCard(7),
      continuity: continuity(),
      detailReads: 0,
      continuityReads: 0,
    };
    const fetch = mutableFetch(server);
    await renderScreen(source, fetch);

    const initialDetailReads = server.detailReads;
    const initialContinuityReads = server.continuityReads;
    expect(initialDetailReads).toBeGreaterThan(0);
    expect(initialContinuityReads).toBe(1);
    expect(host.querySelector('.status-chip')?.getAttribute('data-status')).toBe('COMPLETED');

    // The linked delivery changed: the sale version and the continuity view move.
    server.job = { ...saleCard(8), linkedDelivery: { id: 'delivery-1', status: 'IN_PROGRESS' } };
    server.continuity = continuity({
      saleVersion: 8,
      current: {
        attemptNumber: 1, id: 'delivery-1', version: 5, status: 'IN_PROGRESS',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
    });
    await act(async () => {
      source.jobUpdated('job-detail:sale-1');
    });
    await settle();

    expect(server.detailReads).toBeGreaterThan(initialDetailReads);
    expect(server.continuityReads).toBeGreaterThan(initialContinuityReads);
    expect(host.querySelector('[data-sale-delivery-section="ready"] .status-chip')
      ?.getAttribute('data-status')).toBe('IN_PROGRESS');
  });

  it('re-reads both on a reconnect reconcile', async () => {
    const source = new FakeRealtimeEventSource();
    const server = {
      job: saleCard(7),
      continuity: continuity(),
      detailReads: 0,
      continuityReads: 0,
    };
    const fetch = mutableFetch(server);
    await renderScreen(source, fetch);

    // First open: the provider's initial reconciliation. Let it settle so the
    // reconnect below is the only new signal.
    await act(async () => { source.open(); });
    await settle();
    const detailReadsBeforeReconnect = server.detailReads;
    const continuityReadsBeforeReconnect = server.continuityReads;

    server.job = { ...saleCard(9), linkedDelivery: { id: 'delivery-1', status: 'IN_PROGRESS' } };
    server.continuity = continuity({
      saleVersion: 9,
      current: {
        attemptNumber: 1, id: 'delivery-1', version: 6, status: 'IN_PROGRESS',
        scheduledAt: '2026-12-12T09:00:00.000Z',
      },
    });
    await act(async () => { source.open(); });
    await settle();

    expect(server.detailReads).toBeGreaterThan(detailReadsBeforeReconnect);
    expect(server.continuityReads).toBeGreaterThan(continuityReadsBeforeReconnect);
    expect(host.querySelector('[data-sale-delivery-section="ready"] .status-chip')
      ?.getAttribute('data-status')).toBe('IN_PROGRESS');
  });
});
