/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InterventionFilter, InterventionPage } from '../src/jobs/intervention-queue-api';

const mock = vi.hoisted(() => ({
  getPage: vi.fn(), onInvalidate: null as null | (() => void),
}));
vi.mock('../src/jobs/intervention-queue-api', async () => {
  const actual = await vi.importActual<typeof import('../src/jobs/intervention-queue-api')>('../src/jobs/intervention-queue-api');
  return { ...actual, getInterventionPage: mock.getPage };
});
vi.mock('../src/realtime/RealtimeProvider', () => ({
  useRealtimeInvalidation: (_keys: readonly string[], callback: () => void) => { mock.onInvalidate = callback; },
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
      .mockResolvedValueOnce(page(['server-second'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['server-first']);
    act(() => current.loadMore());
    await flush();
    expect(mock.getPage.mock.calls.map(call => call.slice(0, 2))).toEqual([['ALL', undefined], ['ALL', 'opaque-cursor']]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['server-first', 'server-second']);
  });

  it('drops an append invalidated by a delivered event and replaces from page one', async () => {
    const append = deferred<InterventionPage>();
    mock.getPage.mockResolvedValueOnce(page(['before'], 'cursor'))
      .mockReturnValueOnce(append.promise)
      .mockResolvedValueOnce(page(['canonical-after-event'], null));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => current.loadMore());
    act(() => mock.onInvalidate?.());
    await flush();
    append.resolve(page(['stale-append'], null));
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, 'cursor', undefined]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['canonical-after-event']);
    expect(current.phase).toBe('ready');
  });

  it('refreshes canonical page one after a missed event invalidation', async () => {
    mock.getPage.mockResolvedValueOnce(page(['old-order'], 'old-cursor'))
      .mockResolvedValueOnce(page(['new-earlier-row', 'old-order'], 'new-cursor'));
    await act(async () => { root.render(<Probe filter="ALL" />); await Promise.resolve(); });
    act(() => mock.onInvalidate?.());
    await flush();
    expect(mock.getPage.mock.calls.map(call => call[1])).toEqual([undefined, undefined]);
    expect(current.page?.items.map(item => item.jobCardId)).toEqual(['new-earlier-row', 'old-order']);
  });
});
