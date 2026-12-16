/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InterventionCenterPage } from '../src/jobs/InterventionCenterPage';
import type { HistoryItem, HistoryPage } from '../src/jobs/intervention-history-api';
import { ResolvedIdentityProvider } from '../src/shell/resolved-identity';
import { RouteNavigationProvider } from '../src/shell/route-navigation-provider';
import { matchRouteIdentity } from '../src/shell/route-identity';
import { renderWithRoute, routeTestManager } from './route-test-helpers';

const { useInterventionQueue, useInterventionHistory } = vi.hoisted(() => ({
  useInterventionQueue: vi.fn(), useInterventionHistory: vi.fn(),
}));
vi.mock('../src/jobs/useInterventionQueue', () => ({ useInterventionQueue }));
vi.mock('../src/jobs/useInterventionHistory', () => ({ useInterventionHistory }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function LocationProbe() {
  const location = useLocation();
  return <output data-location>{`${location.pathname}${location.search}${location.hash}`}</output>;
}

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
    expect(host.textContent).toContain('İş önceliği Yüksek');
    expect(host.textContent).toContain('Planlanan zaman');
    expect(host.textContent).toContain('Personel talebi');
    expect(host.querySelector('a[href="/jobs/job-first"]')?.textContent).toBe('İşi incele');
  });

  it('keeps the offer decision separate from a request and priority independent from risk', async () => {
    const [critical, other] = queuePage.items;
    const page = { ...queuePage, items: [
      { ...critical, priority: 'normal', cases: [
        { ...other.cases[0], state: 'DECLINED' }, ...critical.cases,
      ] },
      { ...other, priority: 'high', recoveryRisk: { ...other.recoveryRisk, overallLevel: 'NORMAL' } },
    ] };
    useInterventionQueue.mockReturnValue({ page, phase: 'ready', issue: null, refreshing: false });
    await renderWithRoute(root, '/jobs/interventions', <InterventionCenterPage user={routeTestManager} />);
    const [first, second] = host.querySelectorAll('[data-intervention-card]');
    expect(first.querySelector('.intervention-risk')?.textContent).toContain('Kritik');
    expect(first.querySelector('.intervention-priority')?.textContent).toBe('İş önceliği Normal');
    expect(first.querySelector('.intervention-offer-declined')?.textContent).toBe('Teklif reddedildi');
    expect(first.querySelector('.intervention-offer-declined + span')?.textContent).toContain('Personel talebi');
    expect(first.querySelector('.intervention-case-summary')?.textContent).toContain('reddedildi · Personel');
    expect(second.querySelector('.intervention-risk')?.textContent).toContain('Normal');
    expect(second.querySelector('.intervention-priority')?.textContent).toBe('İş önceliği Yüksek');
    expect(second.querySelector('.intervention-offer-declined')).toBeNull();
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

  it('renders no data-scope control and drops a retired data-scope link without passing it on', async () => {
    const match = matchRouteIdentity('/jobs/interventions');
    if (!match) throw new Error('expected intervention route identity');
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/jobs/interventions?dataScope=DEMO&ref=bookmark']}>
        <ResolvedIdentityProvider match={match} role={routeTestManager.role}>
          <RouteNavigationProvider user={routeTestManager}>
            <Routes>
              <Route path="/jobs/interventions" element={<><LocationProbe />
                <InterventionCenterPage user={routeTestManager} /></>} />
            </Routes>
          </RouteNavigationProvider>
        </ResolvedIdentityProvider>
      </MemoryRouter>,
    ));
    await act(async () => { await new Promise(requestAnimationFrame); });
    // Only the retired key is dropped; any other query parameter stays.
    expect(host.querySelector('[data-location]')?.textContent).toBe('/jobs/interventions?ref=bookmark');
    expect(host.querySelector('.intervention-data-scope')).toBeNull();
    expect([...host.querySelectorAll('label')].some(label => label.textContent?.includes('Veri kapsamı'))).toBe(false);
    expect(useInterventionQueue).toHaveBeenLastCalledWith('ALL');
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

const historyItem: HistoryItem = {
  sourceKind: 'CHANGE_REQUEST', sourceId: 'request-9', jobCardId: 'job-current', jobType: 'PRODUCT_DELIVERY',
  eventAt: '2026-12-01T09:00:00.000Z', sourceCaseAt: '2026-12-01T08:00:00.000Z', physicalClosedAt: null,
  hasClosedBy: true, outcomeCode: 'REQUEST_LINK_RECORDED', proposalApprovedAt: null, offer: null,
  request: { reasonCode: 'OTHER', linkedJobCardId: 'job-linked' },
  currentContext: {
    jobTitle: 'İmplant teslimatı', customer: { name: 'Örnek Diş Kliniği', status: 'active' },
    offerAssignee: null, closedBy: { id: 'm1', name: 'M', active: true }, resolutionActor: null,
    linkedJobAvailable: true,
  },
};
const historyPage: HistoryPage = {
  evaluatedAt: '2026-12-02T12:00:00.000Z',
  range: { fromDate: '2026-11-26', toDate: '2026-12-02', timeZone: 'Europe/Istanbul' },
  totalEpisodes: 1, items: [historyItem], nextCursor: null,
};
const returnKey = `servora.interventions.return:${routeTestManager.organizationId}:${routeTestManager.id}`;

describe('intervention center history return focus', () => {
  let host: HTMLDivElement;
  let root: Root;

  async function renderHistory() {
    const match = matchRouteIdentity('/jobs/interventions');
    if (!match) throw new Error('expected intervention route identity');
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/jobs/interventions?view=history']}>
        <ResolvedIdentityProvider match={match} role={routeTestManager.role}>
          <RouteNavigationProvider user={routeTestManager}>
            <Routes>
              <Route path="/jobs/interventions" element={<InterventionCenterPage user={routeTestManager} />} />
              <Route path="/jobs/:jobId" element={<p data-job-detail-stub>İş detayı</p>} />
            </Routes>
          </RouteNavigationProvider>
        </ResolvedIdentityProvider>
      </MemoryRouter>,
    ));
    await act(async () => { await new Promise(requestAnimationFrame); });
  }

  function link(label: string) {
    return Array.from(host.querySelectorAll<HTMLAnchorElement>('[data-history-episode] a'))
      .find((entry) => entry.textContent === label)!;
  }

  beforeEach(() => {
    sessionStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    useInterventionHistory.mockReturnValue({
      page: historyPage, phase: 'ready', issue: null, paginationIssue: false,
      refreshing: false, appending: false, refresh: vi.fn(), loadMore: vi.fn(),
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove(); useInterventionHistory.mockReset(); sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('gives each history link its own return target and refocuses the linked-job link on return', async () => {
    await renderHistory();
    const current = link('İşin güncel durumunu aç');
    const linked = link('Bağlantılı işi aç');
    expect(current.getAttribute('data-return-target')).toBe('CHANGE_REQUEST:request-9:current');
    expect(linked.getAttribute('data-return-target')).toBe('CHANGE_REQUEST:request-9:linked');
    expect(linked.getAttribute('href')).toBe('/jobs/job-linked');

    await act(async () => linked.click());
    expect(host.querySelector('[data-job-detail-stub]')).not.toBeNull();
    expect(JSON.parse(sessionStorage.getItem(returnKey) ?? 'null')).toMatchObject({
      view: 'history', target: 'CHANGE_REQUEST:request-9:linked', search: '?view=history',
    });

    await act(async () => root.unmount());
    root = createRoot(host);
    await renderHistory();
    expect(document.activeElement?.textContent).toBe('Bağlantılı işi aç');
    expect(document.activeElement?.getAttribute('data-return-target')).toBe('CHANGE_REQUEST:request-9:linked');
  });

  it('falls back to the history heading for an episode-level target stored before per-link targets', async () => {
    sessionStorage.setItem(returnKey, JSON.stringify({
      view: 'history', target: 'CHANGE_REQUEST:request-9', scrollY: 0, search: '?view=history',
    }));
    await renderHistory();
    expect(document.activeElement?.textContent).toBe('Geçmiş kayıtları');
    expect(document.activeElement?.hasAttribute('data-intervention-return-fallback')).toBe(true);
  });
});
