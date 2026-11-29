/** @vitest-environment jsdom */
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { JobCard, JobRecoveryRisk } from '../src/jobs/jobs-api';
import {
  RECOVERY_RISK_TIMER_GRACE_MS,
  RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS,
  recoveryRiskBoundaryRemainingMs,
  recoveryRiskRefreshDelayMs,
  useRecoveryRiskBoundaryRefresh,
  type RecoveryRiskRefreshResult,
} from '../src/jobs/recovery-risk-refresh';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function changeRequestRisk(
  overrides: Partial<JobRecoveryRisk> = {},
): JobRecoveryRisk {
  return {
    policyVersion: 1,
    evaluatedAt: '2026-11-29T10:00:00.000Z',
    nextEvaluationAt: '2026-11-29T10:30:00.000Z',
    overallLevel: 'WATCH',
    reasons: [{
      code: 'OPEN_CHANGE_REQUEST',
      level: 'WATCH',
      source: 'CHANGE_REQUEST',
      sourceId: 'req-1',
      facts: { requestedAt: '2026-11-29T09:00:00.000Z', boundaryAt: null },
    }],
    ...overrides,
  };
}

function makeJob(risk: JobRecoveryRisk | undefined): JobCard {
  return {
    id: 'job-1',
    version: 3,
    status: 'NEW',
    type: 'PRODUCT_DELIVERY',
    assignedTo: 'staff-1',
    scheduledAt: '2026-11-29T11:00:00.000Z',
    scheduledEndsAt: '2026-11-29T12:00:00.000Z',
    assignmentOffer: null,
    changeRequest: {
      id: 'req-1',
      reasonCode: 'OTHER',
      reasonText: 'Saat uygun değil.',
      requestedAt: '2026-11-29T09:00:00.000Z',
      requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    },
    recoveryRisk: risk,
  } as unknown as JobCard;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function Harness({
  initialJob,
  refresh,
  latest,
  enabled = true,
}: {
  initialJob: JobCard;
  refresh: () => Promise<RecoveryRiskRefreshResult>;
  latest: () => JobCard | null;
  enabled?: boolean;
}) {
  const [job, setJob] = useState(initialJob);
  const view = useRecoveryRiskBoundaryRefresh({
    enabled,
    job,
    refresh: async () => {
      const result = await refresh();
      const next = latest();
      if (next !== null) setJob(next);
      return result;
    },
    getLatestJob: latest,
  });
  return (
    <div data-phase={view.phase} data-stale={view.stale ? 'true' : 'false'}>
      <button type="button" data-retry="true" onClick={view.retry}>retry</button>
    </div>
  );
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('RESCUE-004/D3B recovery risk boundary refresh', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('arms exactly once at the server boundary and does not rearm on identical renders', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    expect(host.firstElementChild?.getAttribute('data-phase')).toBe('scheduled');
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000 - 1);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();

    // Identical object/risk payloads are not a new episode.
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(1 + RECOVERY_RISK_TIMER_GRACE_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('uses the supplied server instants rather than wall-clock risk calculations', () => {
    expect(recoveryRiskRefreshDelayMs(30 * 60 * 1000, 0))
      .toBe(30 * 60 * 1000 + RECOVERY_RISK_TIMER_GRACE_MS);
    expect(recoveryRiskRefreshDelayMs(30 * 60 * 1000, 30 * 60 * 1000)).toBe(0);
    expect(recoveryRiskRefreshDelayMs(30 * 60 * 1000, 30 * 60 * 1000 + 5)).toBe(0);
    expect(recoveryRiskBoundaryRemainingMs(makeJob(changeRequestRisk()))).toBe(30 * 60 * 1000);
    expect(recoveryRiskBoundaryRemainingMs(makeJob(changeRequestRisk({
      nextEvaluationAt: null,
    })))).toBeNull();
    expect(recoveryRiskBoundaryRemainingMs(makeJob(changeRequestRisk({
      overallLevel: 'NOT_APPLICABLE',
      reasons: [],
    })))).toBeNull();
    expect(recoveryRiskBoundaryRemainingMs(makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:30:00.000Z',
      nextEvaluationAt: '2026-11-29T10:00:00.000Z',
    })))).toBeNull();
  });

  it('recovers a throttled background timer on visibility return without computing severity', async () => {
    let hidden = true;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();

    hidden = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('recovers on window focus too', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    // Same evaluatedAt after the boundary gets one bounded retry, not a loop.
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('coalesces overlapping canonical reads for the same episode', async () => {
    const gate = deferred<RecoveryRiskRefreshResult>();
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(() => gate.promise);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    fireEventButton(host, '[data-retry="true"]');
    fireEventButton(host, '[data-retry="true"]');
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      gate.resolve('fresh');
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('marks a failed refresh stale, stops automatic retries and exposes the manual path', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn()
      .mockResolvedValueOnce('stale' as const)
      .mockResolvedValue('fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000 + RECOVERY_RISK_TIMER_GRACE_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(host.firstElementChild?.getAttribute('data-phase')).toBe('stale');
    expect(host.firstElementChild?.getAttribute('data-stale')).toBe('true');

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    fireEventButton(host, '[data-retry="true"]');
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('performs at most one same-boundary retry and then stays stale', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000 + RECOVERY_RISK_TIMER_GRACE_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(host.firstElementChild?.getAttribute('data-phase')).toBe('stale');

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('cleans up the boundary timer on unmount', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => root.unmount());
    await act(async () => {
      vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    });
    expect(refresh).not.toHaveBeenCalled();
    // The afterEach unmount sees an already-unmounted root; recreate a detached
    // root so the hook runs with a clean container.
    root = createRoot(document.createElement('div'));
  });

  it('stays inactive for NOT_APPLICABLE or unsupported risk payloads', async () => {
    const notApplicable = makeJob(changeRequestRisk({
      overallLevel: 'NOT_APPLICABLE',
      reasons: [],
      nextEvaluationAt: null,
    }));
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={notApplicable} refresh={refresh} latest={() => notApplicable} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();
    expect(host.firstElementChild?.getAttribute('data-phase')).toBe('inactive');
  });
});

function fireEventButton(host: ParentNode, selector: string) {
  const button = host.querySelector<HTMLButtonElement>(selector);
  if (button === null) throw new Error(`button not found: ${selector}`);
  act(() => {
    button.click();
  });
}
