/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InterventionCenterPage } from '../src/jobs/InterventionCenterPage';
import { renderWithRoute, routeTestManager } from './route-test-helpers';

const { useInterventionQueue } = vi.hoisted(() => ({ useInterventionQueue: vi.fn() }));
vi.mock('../src/jobs/useInterventionQueue', () => ({ useInterventionQueue }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const queuePage = {
  evaluatedAt: '2026-11-30T08:00:00.000Z', nextRefreshAt: null, policyVersion: 1 as const,
  nextCursor: null, totals: { jobs: 2, cases: 3 },
  filterCounts: { ALL: 2, APPOINTMENT_RISK: 1, CHANGE_REQUEST: 1, ASSIGNMENT_OFFER: 1, UNACCEPTED_PAST_START: 0 },
  items: [
    {
      jobCardId: 'job-first', jobPath: '/jobs/job-first', title: 'İmplant teslimatı', type: 'PRODUCT_DELIVERY' as const,
      status: 'ACCEPTED' as const, priority: 'high' as const,
      customer: { id: 'customer-1', name: 'Örnek Diş Kliniği' }, assignee: { id: 'staff-1', name: 'Ayşe Yılmaz', active: true },
      scheduledAt: '2026-11-30T10:00:00.000Z', scheduledEndsAt: '2026-11-30T11:00:00.000Z', proposal: null,
      recoveryRisk: { policyVersion: 1 as const, evaluatedAt: '2026-11-30T08:00:00.000Z', nextEvaluationAt: null,
        overallLevel: 'CRITICAL' as const, reasons: [
          { code: 'OPEN_CHANGE_REQUEST', level: 'WATCH', source: 'CHANGE_REQUEST', sourceId: 'request-1',
            facts: { requestedAt: '2026-11-30T07:00:00.000Z', boundaryAt: null } },
          { code: 'LATE_START_BOUNDARY_REACHED', level: 'CRITICAL', source: 'SCHEDULE', sourceId: 'job-first',
            facts: { scheduledAt: '2026-11-30T10:00:00.000Z', scheduledEndsAt: '2026-11-30T11:00:00.000Z',
              boundaryAt: '2026-11-30T11:00:00.000Z' } },
        ] }, decisionSinceAt: null,
      cases: [{ kind: 'CHANGE_REQUEST' as const, sourceId: 'request-1', decisionSinceAt: '2026-11-30T07:00:00.000Z', reasonCode: 'OTHER' }],
    },
    {
      jobCardId: 'job-second', jobPath: '/jobs/job-second', title: 'Klinik ziyareti', type: 'SALES_MEETING' as const,
      status: 'NEW' as const, priority: 'normal' as const,
      customer: { id: 'customer-2', name: 'İkinci Klinik' }, assignee: { id: 'staff-2', name: 'Mehmet Demir', active: true },
      scheduledAt: null, scheduledEndsAt: null, proposal: null,
      recoveryRisk: { policyVersion: 1 as const, evaluatedAt: '2026-11-30T08:00:00.000Z', nextEvaluationAt: null,
        overallLevel: 'UNKNOWN' as const, reasons: [] }, decisionSinceAt: null,
      cases: [{ kind: 'ASSIGNMENT_OFFER' as const, sourceId: 'offer-1', decisionSinceAt: null, state: 'OPEN', assigneeId: 'staff-2', urgency: null, acceptanceDueAt: '2026-11-30T09:00:00.000Z', closeReason: null }],
    },
  ],
};

describe('intervention center active queue', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    useInterventionQueue.mockReturnValue({ page: queuePage, phase: 'ready', issue: null, refreshing: false, appending: false, refresh: vi.fn(), loadMore: vi.fn() });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); useInterventionQueue.mockReset();
    vi.unstubAllGlobals();
  });

  it('renders each server-ordered job once with risk separated from recorded priority', async () => {
    await renderWithRoute(root, '/jobs/interventions', <InterventionCenterPage user={routeTestManager} />);
    expect(host.querySelector('[data-intervention-phase="active"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-intervention-card]')).toHaveLength(2);
    expect(host.querySelectorAll('[data-intervention-card]')[0]?.getAttribute('data-intervention-card')).toBe('job-first');
    expect(host.textContent).toContain('Risk: Kritik');
    expect(host.querySelector('[data-intervention-card="job-first"] .intervention-risk-reason')?.textContent)
      .toBe('Planlanan bitiş sınırına ulaşıldı');
    expect(host.querySelector('[data-intervention-card="job-second"] .intervention-risk-reason')).toBeNull();
    expect(host.textContent).toContain('Kayıtlı öncelik: Yüksek');
    expect(host.textContent).toContain('Planlanan zaman');
    expect(host.textContent).toContain('Personel talebi');
    expect(host.querySelector('a[href="/jobs/job-first"]')?.textContent).toBe('İşi incele');
  });

  it('uses accessible wrapping filters and requests the selected server filter', async () => {
    await renderWithRoute(root, '/jobs/interventions', <InterventionCenterPage user={routeTestManager} />);
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-intervention-filter]'))
      .find((entry) => entry.dataset.interventionFilter === 'offers')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await act(async () => button.click());
    expect(useInterventionQueue).toHaveBeenLastCalledWith('ASSIGNMENT_OFFER');
    expect(host.querySelector('[data-intervention-filter="offers"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('reads only the C3 endpoint when the Yanıt beklenenler tab is activated', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      evaluatedAt: '2026-12-02T12:00:00.000Z', totalJobs: 0,
      items: [], nextCursor: null, nextRefreshAt: null,
    }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await renderWithRoute(root, '/jobs/interventions', <InterventionCenterPage user={routeTestManager} />);
    expect(fetch).not.toHaveBeenCalled();
    const trackingTab = host.querySelector<HTMLAnchorElement>('[role="tab"][href$="?view=tracking"]');
    expect(trackingTab?.textContent).toBe('Yanıt beklenenler');
    useInterventionQueue.mockClear();
    await act(async () => trackingTab?.click());
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/api/job-cards/interventions/tracking?limit=25');
    expect(useInterventionQueue).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Yanıt bekleyen müdahale yok.');
  });
});
