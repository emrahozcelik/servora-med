/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterventionFilter, InterventionPage } from '../src/jobs/intervention-queue-api';
import { ApiError } from '../src/services/api';

const mock = vi.hoisted(() => ({
  getPage: vi.fn(), onInvalidate: null as null | ((reason: 'change' | 'initial' | 'reconcile' | 'fallback') => void),
}));
vi.mock('../src/jobs/intervention-queue-api', async () => {
  const actual = await vi.importActual<typeof import('../src/jobs/intervention-queue-api')>('../src/jobs/intervention-queue-api');
  return { ...actual, getInterventionPage: mock.getPage };
});
vi.mock('../src/realtime/RealtimeProvider', () => ({
  useRealtimeInvalidationWithReason: (_keys: readonly string[], callback: (reason: 'change' | 'initial' | 'reconcile' | 'fallback') => void) => { mock.onInvalidate = callback; },
}));
import { useInterventionQueue } from '../src/jobs/useInterventionQueue';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let current: ReturnType<typeof useInterventionQueue>;
function Probe({ filter }: { filter: InterventionFilter }) { current = useInterventionQueue(filter); return null; }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function page(ids: string[], cursor: string | null): InterventionPage {
  return {
    evaluatedAt: '2026-11-30T10:00:00.000Z', nextRefreshAt: null, policyVersion: 1,
    items: ids.map(jobCardId => ({ jobCardId } as InterventionPage['items'][number])), nextCursor: cursor,
    totals: { jobs: 12, cases: 12 },
    filterCounts: { ALL: 12, APPOINTMENT_RISK: 2, CHANGE_REQUEST: 4, ASSIGNMENT_OFFER: 5, UNACCEPTED_PAST_START: 1 },
  };
}
async function flush() { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); }

beforeEach(() => {
  mock.getPage.mockReset(); mock.onInvalidate = null;
  const container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); });

describe('useInterventionQueue', () => {
  it('keeps server page order and uses its cursor for continuation', async () => {
    mock.getPage.mockResolvedValueOnce(page(['server-first'], 'opaque-cursor'))
      .mockResolvedValueOnce(page(['server-first', 'server-second'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['server-first']);
    act(() => current.loadMore());
    await flush();
    expect(mock.getPage.mock.calls.map(call => call.slice(0, 2))).toEqual([['ALL', undefined], ['ALL', 'opaque-cursor']]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['server-first', 'server-second']);
  });

  it('keeps rows stale after a delivered job-list event during append until manual first-page refresh', async () => {
    const append = deferred<InterventionPage>();
    mock.getPage.mockResolvedValueOnce(page(['before'], 'cursor'))
      .mockReturnValueOnce(append.promise)
      .mockResolvedValueOnce(page(['canonical-after-event'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => current.loadMore());
    act(() => mock.onInvalidate?.('change'));
    expect(current.phase).toBe('stale');
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['before']);
    expect(current.appending).toBe(false);
    expect(mock.getPage).toHaveBeenCalledTimes(2);
    await flush();
    append.resolve(page(['stale-append'], null));
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, 'cursor']);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['before']);
    mock.getPage.mockResolvedValueOnce(page(['canonical-after-event'], null));
    act(() => current.refresh());
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, 'cursor', undefined]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['canonical-after-event']);
    expect(current.phase).toBe('ready');
  });

  it('refreshes canonical page one after a missed event is detected on visibility return', async () => {
    mock.getPage.mockResolvedValueOnce(page(['old-order'], 'old-cursor'))
      .mockResolvedValueOnce(page(['new-earlier-row', 'old-order'], 'new-cursor'));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => mock.onInvalidate?.('reconcile'));
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, undefined]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['new-earlier-row', 'old-order']);
  });

  it('ignores disconnected fallback reconciliation for this queue', async () => {
    mock.getPage.mockResolvedValueOnce(page(['current'], 'cursor'));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => mock.onInvalidate?.('fallback'));
    await flush();
    expect(mock.getPage).toHaveBeenCalledTimes(1);
    expect(current.phase).toBe('ready');
  });

  it.each([
    ['expired cursor', new ApiError(409, 'CURSOR_RESTART_REQUIRED', 'expired')],
    ['server-restart cursor', new ApiError(400, 'VALIDATION_ERROR', 'cursor invalid after restart', false, { fieldErrors: { cursor: 'invalid' } })],
  ])('retains current rows and waits for manual refresh on %s', async (_label, cursorError) => {
    mock.getPage.mockResolvedValueOnce(page(['visible'], 'cursor'))
      .mockRejectedValueOnce(cursorError)
      .mockResolvedValueOnce(page(['fresh'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => current.loadMore());
    await flush();
    expect(current.phase).toBe('stale');
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['visible']);
    expect(mock.getPage).toHaveBeenCalledTimes(2);
    act(() => current.refresh());
    await flush();
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['fresh']);
  });

  it('automatically reads once at the first-page boundary using evaluatedAt-relative time', async () => {
    vi.useFakeTimers();
    const boundaryPage = { ...page(['boundary'], null), nextRefreshAt: '2026-11-30T10:00:05.000Z' };
    mock.getPage.mockResolvedValueOnce(boundaryPage).mockResolvedValueOnce(boundaryPage);
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(4_999); });
    expect(mock.getPage).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(mock.getPage).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(mock.getPage).toHaveBeenCalledTimes(2);
  });

  it('keeps the original boundary after an append and leaves a failed refresh for manual retry', async () => {
    vi.useFakeTimers();
    const nextRefreshAt = '2026-11-30T10:00:05.000Z';
    mock.getPage.mockResolvedValueOnce({ ...page(['first'], 'cursor'), nextRefreshAt })
      .mockResolvedValueOnce({ ...page(['second'], null), nextRefreshAt })
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Yenileme başarısız'))
      .mockResolvedValueOnce(page(['fresh'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });

    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    act(() => current.loadMore());
    await flush();
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['first', 'second']);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_999); });
    expect(mock.getPage).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(mock.getPage).toHaveBeenCalledTimes(3);
    expect(current.phase).toBe('stale');
    expect(current.issue).toBe('Yenileme başarısız');
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['first', 'second']);

    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(mock.getPage).toHaveBeenCalledTimes(3);
    act(() => current.refresh());
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, 'cursor', undefined, undefined]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['fresh']);
  });
});
