/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryPage, HistorySelection } from '../src/jobs/intervention-history-api';
import { ApiError } from '../src/services/api';

const mock = vi.hoisted(() => ({ getHistory: vi.fn() }));
vi.mock('../src/jobs/intervention-history-api', async () => {
  const actual = await vi.importActual<typeof import('../src/jobs/intervention-history-api')>('../src/jobs/intervention-history-api');
  return { ...actual, getInterventionHistory: mock.getHistory };
});
vi.mock('../src/realtime/RealtimeProvider', () => ({
  useRealtimeInvalidationWithReason: () => {},
}));
import { useInterventionHistory } from '../src/jobs/useInterventionHistory';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const selection: HistorySelection = { filter: 'ALL' };
let root: Root;
let current: ReturnType<typeof useInterventionHistory>;
function Probe() { current = useInterventionHistory(selection); return null; }

function page(ids: string[], cursor: string | null): HistoryPage {
  return {
    evaluatedAt: '2026-12-03T10:00:00.000Z',
    range: { fromDate: '2026-11-27', toDate: '2026-12-03', timeZone: 'Europe/Istanbul' },
    totalEpisodes: ids.length,
    items: ids.map(id => ({
      sourceKind: 'ASSIGNMENT_OFFER' as const,
      sourceId: id,
      jobCardId: id,
      jobType: 'SALES_MEETING' as const,
      eventAt: '2026-12-03T09:00:00.000000Z',
      sourceCaseAt: '2026-12-03T08:00:00.000000Z',
      physicalClosedAt: null,
      hasClosedBy: false,
      outcomeCode: 'OFFER_DECLINED' as const,
      proposalApprovedAt: null,
      offer: null,
      request: null,
      currentContext: null,
    })),
    nextCursor: cursor,
  };
}
async function flush() { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); }

beforeEach(() => {
  mock.getHistory.mockReset();
  root = createRoot(document.createElement('div'));
});
afterEach(() => { act(() => root.unmount()); });

describe('useInterventionHistory cursor restart', () => {
  it.each([
    ['expired cursor (409)', new ApiError(409, 'CURSOR_RESTART_REQUIRED', 'Müdahale geçmişi güncel değil.')],
    ['previous-process cursor (400)', new ApiError(400, 'VALIDATION_ERROR', 'cursor geçersizdir.', false, {
      fieldErrors: { cursor: 'cursor geçersizdir.' },
    })],
  ])('keeps rows stale after %s and restarts from the first page', async (_label, cursorError) => {
    mock.getHistory.mockResolvedValueOnce(page(['visible'], 'cursor'))
      .mockRejectedValueOnce(cursorError)
      .mockResolvedValueOnce(page(['fresh'], null));
    await act(async () => { root.render(<Probe />); await Promise.resolve(); });
    expect(current.page?.items.map(item => item.sourceId)).toEqual(['visible']);

    act(() => current.loadMore());
    await flush();
    expect(current.phase).toBe('stale');
    expect(current.paginationIssue).toBe(true);
    expect(current.issue).toBe('Sayfalama oturumu sona erdi. İlk sayfayı yenileyin.');
    expect(current.page?.items.map(item => item.sourceId)).toEqual(['visible']);
    expect(mock.getHistory.mock.calls.map(call => call[1])).toEqual([null, 'cursor']);

    act(() => current.refresh());
    await flush();
    expect(mock.getHistory.mock.calls.map(call => call[1])).toEqual([null, 'cursor', null]);
    expect(current.phase).toBe('ready');
    expect(current.page?.items.map(item => item.sourceId)).toEqual(['fresh']);
  });

  it('shows a non-cursor 400 as an ordinary pagination error and keeps the page', async () => {
    mock.getHistory.mockResolvedValueOnce(page(['visible'], 'cursor'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'limit geçersizdir.', false, {
        fieldErrors: { limit: 'limit geçersizdir.' },
      }));
    await act(async () => { root.render(<Probe />); await Promise.resolve(); });

    act(() => current.loadMore());
    await flush();
    expect(mock.getHistory).toHaveBeenCalledTimes(2);
    expect(current.phase).toBe('ready');
    expect(current.issue).toBe('Sonraki sayfa yüklenemedi.');
    expect(current.paginationIssue).toBe(true);
    expect(current.appending).toBe(false);
    expect(current.page?.items.map(item => item.sourceId)).toEqual(['visible']);
  });
});
