/** @vitest-environment jsdom */
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { JobCard, JobRecoveryRisk } from '../src/jobs/jobs-api';
import {
  RECOVERY_RISK_MAX_TIMER_DELAY_MS,
  RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS,
  RECOVERY_RISK_TIMER_GRACE_MS,
  recoveryRiskBoundaryKey,
  recoveryRiskBoundaryRemainingMs,
  recoveryRiskEpisodeKey,
  recoveryRiskRefreshDelayMs,
  useRecoveryRiskBoundaryRefresh,
  type RecoveryRiskRefreshResult,
} from '../src/jobs/recovery-risk-refresh';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const EVALUATED_AT = '2026-11-29T10:00:00.000Z';
const NEXT_EVALUATION_AT = '2026-11-29T10:30:00.000Z';

function changeRequestRisk(
  overrides: Partial<JobRecoveryRisk> = {},
): JobRecoveryRisk {
  return {
    policyVersion: 1,
    evaluatedAt: EVALUATED_AT,
    nextEvaluationAt: NEXT_EVALUATION_AT,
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
  isBlocked,
}: {
  initialJob: JobCard;
  refresh: () => Promise<RecoveryRiskRefreshResult>;
  latest: () => JobCard | null;
  enabled?: boolean;
  isBlocked?: () => boolean;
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
    isBlocked,
  });
  return (
    <div
      data-phase={view.phase}
      data-stale={view.stale ? 'true' : 'false'}
      data-trusted={view.trusted ? 'true' : 'false'}
    >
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

function hostState(host: HTMLDivElement) {
  return {
    phase: host.firstElementChild?.getAttribute('data-phase'),
    stale: host.firstElementChild?.getAttribute('data-stale'),
    trusted: host.firstElementChild?.getAttribute('data-trusted'),
  };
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

  it('arms the initial timer at the exact server duration and does not rearm on identical renders', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'true' });
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000 - 1);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();

    // An identical render is not a new episode and must not shift the timer.
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(1);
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

  it('shares the retry identity across evaluatedAt changes that point at the same boundary', () => {
    const first = makeJob(changeRequestRisk());
    const later = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:29:59.000Z',
    }));
    expect(recoveryRiskEpisodeKey(first)).not.toBe(recoveryRiskEpisodeKey(later));
    expect(recoveryRiskBoundaryKey(first)).toBe(recoveryRiskBoundaryKey(later));
    expect(recoveryRiskBoundaryKey(makeJob(changeRequestRisk({
      nextEvaluationAt: '2026-11-29T11:00:00.000Z',
    })))).not.toBe(recoveryRiskBoundaryKey(first));
  });

  it('recovers a throttled background timer on visibility return without an early read', async () => {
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
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'false' });

    hidden = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('does not turn focus into a duplicate of an already armed boundary retry', async () => {
    const job = makeJob(changeRequestRisk());
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'false' });

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(hostState(host)).toEqual({ phase: 'stale', stale: 'true', trusted: 'false' });

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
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

  it('withholds the recommendation while a due read is in flight and restores it only for a newer evaluation', async () => {
    const gate = deferred<RecoveryRiskRefreshResult>();
    const job = makeJob(changeRequestRisk());
    const updated = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:30:00.000Z',
      nextEvaluationAt: '2026-11-29T11:00:00.000Z',
    }));
    let latest: JobCard = job;
    const refresh = vi.fn(() => gate.promise);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => latest} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hostState(host)).toEqual({ phase: 'refreshing', stale: 'false', trusted: 'false' });

    fireEventButton(host, '[data-retry="true"]');
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    latest = updated;
    await act(async () => {
      gate.resolve('fresh');
    });
    await flush();
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'true' });
  });

  it('holds stale/unknown through a deferred mutation read, then verifies once unblocked', async () => {
    let blocked = true;
    const job = makeJob(changeRequestRisk());
    const updated = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:30:00.000Z',
      nextEvaluationAt: '2026-11-29T11:00:00.000Z',
    }));
    let latest: JobCard = job;
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness
        initialJob={job}
        refresh={refresh}
        latest={() => latest}
        isBlocked={() => blocked}
      />);
    });

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'false' });

    blocked = false;
    latest = updated;
    await act(async () => {
      vi.advanceTimersByTime(750);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'true' });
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
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hostState(host)).toEqual({ phase: 'stale', stale: 'true', trusted: 'false' });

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
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(hostState(host)).toEqual({ phase: 'stale', stale: 'true', trusted: 'false' });

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('caps the boundary read budget even when evaluatedAt changes just before the same boundary', async () => {
    const initial = makeJob(changeRequestRisk());
    const preBoundaryOne = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:29:59.000Z',
    }));
    const preBoundaryTwo = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:29:59.500Z',
    }));
    const jobs = [initial, preBoundaryOne, preBoundaryTwo];
    let index = 0;
    const refresh = vi.fn(async () => {
      index = Math.min(index + 1, jobs.length - 1);
      return 'fresh' as const;
    });
    await act(async () => {
      root.render(<Harness
        initialJob={initial}
        refresh={refresh}
        latest={() => jobs[index]}
      />);
    });

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'false' });

    // The retry is scheduled from the pre-boundary evaluation instant, not a
    // fresh client-side risk decision.
    await act(async () => {
      vi.advanceTimersByTime(1_000 + RECOVERY_RISK_TIMER_GRACE_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(hostState(host)).toEqual({ phase: 'stale', stale: 'true', trusted: 'false' });

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('trusts a retry that verifies a newer boundary after a pre-boundary response', async () => {
    const initial = makeJob(changeRequestRisk());
    const preBoundary = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:29:59.000Z',
    }));
    const verified = makeJob(changeRequestRisk({
      evaluatedAt: '2026-11-29T10:30:00.000Z',
      nextEvaluationAt: '2026-11-29T11:00:00.000Z',
    }));
    const jobs = [initial, preBoundary, verified];
    let index = 0;
    const refresh = vi.fn(async () => {
      index = Math.min(index + 1, jobs.length - 1);
      return 'fresh' as const;
    });
    await act(async () => {
      root.render(<Harness
        initialJob={initial}
        refresh={refresh}
        latest={() => jobs[index]}
      />);
    });

    await act(async () => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    await flush();
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'false' });
    await act(async () => {
      vi.advanceTimersByTime(1_000 + RECOVERY_RISK_TIMER_GRACE_MS);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'true' });
  });

  it('re-arms a timer capped by the JavaScript maximum without an early fetch', async () => {
    const longRisk = changeRequestRisk({
      nextEvaluationAt: '2026-12-29T10:00:00.000Z',
    });
    const job = makeJob(longRisk);
    const refresh = vi.fn(async () => 'fresh' as const);
    await act(async () => {
      root.render(<Harness initialJob={job} refresh={refresh} latest={() => job} />);
    });

    await act(async () => {
      vi.advanceTimersByTime(RECOVERY_RISK_MAX_TIMER_DELAY_MS);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();
    expect(hostState(host)).toEqual({ phase: 'scheduled', stale: 'false', trusted: 'true' });

    const remainingAfterCap = 30 * 24 * 60 * 60 * 1000 - RECOVERY_RISK_MAX_TIMER_DELAY_MS;
    await act(async () => {
      vi.advanceTimersByTime(remainingAfterCap - 1);
    });
    await flush();
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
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
    expect(hostState(host)).toEqual({ phase: 'inactive', stale: 'false', trusted: 'true' });
  });
});

function fireEventButton(host: ParentNode, selector: string) {
  const button = host.querySelector<HTMLButtonElement>(selector);
  if (button === null) throw new Error(`button not found: ${selector}`);
  act(() => {
    button.click();
  });
}
