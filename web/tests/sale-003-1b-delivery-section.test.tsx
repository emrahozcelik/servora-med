/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { SaleDeliverySection } from '../src/jobs/SaleDeliveryLinks';
import type { DeliveryContinuity } from '../src/jobs/delivery-continuity-api';
import type { JobCard, JobLifecycleFacts, JobWorkflowContext } from '../src/jobs/jobs-api';
import type { CurrentUser } from '../src/services/api';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const manager: CurrentUser = {
  id: 'manager-1', organizationId: 'org-1', name: 'Mehmet Yönetici', email: 'm@x',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};

const RECONCILIATION_DECLARED = 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel '
  + 'teslimat beyanı bulunuyor. Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.';
const RECONCILIATION_UNVERIFIABLE = 'Mutabakat gerekiyor: Önceki teslimat geçmişi doğrulanamıyor.';

function continuity(overrides: Partial<DeliveryContinuity> = {}): DeliveryContinuity {
  return {
    saleId: 'sale-1',
    saleVersion: 7,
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
    props: { saleId?: string; linkedDelivery?: { id: string | null; status: 'NEW' } | null; refreshKey?: number },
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
});
