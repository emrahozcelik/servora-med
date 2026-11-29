import { useEffect, useRef, useState } from 'react';

import type { JobCard } from './jobs-api';

/**
 * JOB-015 / RESCUE-004/D3B boundary refresh. The server supplies one
 * `evaluatedAt` instant and the next boundary that can change the reason set.
 * This owner schedules a single canonical read for that boundary using the
 * monotonic duration between the two server instants. It never derives risk,
 * level, reasons or an intervention boundary from the browser clock.
 */

/** A tiny allowance for timer coalescing, never a policy threshold. */
export const RECOVERY_RISK_TIMER_GRACE_MS = 25;
/** One bounded retry if the server still reports the same evaluation instant. */
export const RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS = 1_500;
/** Deferred timer work (mutation in flight) is retried without a hot loop. */
export const RECOVERY_RISK_DEFERRED_RETRY_MS = 750;
const MAX_DEFERRED_RETRIES = 8;
const MAX_TIMER_DELAY_MS = 2_147_000_000;

export type RecoveryRiskRefreshPhase = 'inactive' | 'scheduled' | 'refreshing' | 'stale';

export type RecoveryRiskRefreshView = {
  phase: RecoveryRiskRefreshPhase;
  stale: boolean;
  refreshing: boolean;
  nextEvaluationAt: string | null;
  /** Manual path for a failed or same-boundary refresh. */
  retry: () => void;
};

type Episode = {
  key: string;
  evaluatedAt: string;
  nextEvaluationAt: string;
  remainingMs: number;
  receivedAtMonotonic: number;
  sameBoundaryRetried: boolean;
  deferredRetries: number;
  phase: RecoveryRiskRefreshPhase;
};

export type RecoveryRiskRefreshResult = 'fresh' | 'blocked' | 'stale';

function monotonicNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * The episode identity includes every record fact that can change which risk
 * reasons apply, plus the two server instants. Ordinary re-renders and
 * identical payloads do not reset the timer.
 */
export function recoveryRiskEpisodeKey(job: JobCard | null): string | null {
  if (job === null) return null;
  const risk = job.recoveryRisk;
  if (risk === undefined || risk.policyVersion !== 1) return null;
  return [
    job.id,
    job.version,
    job.status,
    job.type,
    job.assignmentOffer?.id ?? 'no-offer',
    job.changeRequest?.id ?? 'no-request',
    risk.evaluatedAt,
    risk.nextEvaluationAt ?? 'no-next',
  ].join('|');
}

/**
 * Remaining wall-clock duration between the server evaluation instant and the
 * next evaluation boundary. The result is a duration only; it does not become
 * a client-side risk decision. A malformed or non-future pair yields null.
 */
export function recoveryRiskBoundaryRemainingMs(job: JobCard | null): number | null {
  if (job === null) return null;
  const risk = job.recoveryRisk;
  if (risk === undefined || risk.policyVersion !== 1) return null;
  if (risk.overallLevel === 'NOT_APPLICABLE' || risk.nextEvaluationAt === null) return null;
  const evaluatedAt = Date.parse(risk.evaluatedAt);
  const nextEvaluationAt = Date.parse(risk.nextEvaluationAt);
  if (!Number.isFinite(evaluatedAt) || !Number.isFinite(nextEvaluationAt)) return null;
  const remaining = nextEvaluationAt - evaluatedAt;
  return remaining > 0 ? remaining : null;
}

export function recoveryRiskRefreshDelayMs(
  remainingMs: number,
  elapsedMs: number,
): number | null {
  if (!Number.isFinite(remainingMs) || !Number.isFinite(elapsedMs)) return null;
  const left = remainingMs - elapsedMs;
  if (left <= 0) return 0;
  return Math.min(Math.ceil(left) + RECOVERY_RISK_TIMER_GRACE_MS, MAX_TIMER_DELAY_MS);
}

/**
 * Detail-level owner for the risk boundary timer. Both the detail section and
 * the manager drawer read the same state; neither runs its own time budget.
 * A canonical read is requested once per boundary and once on foreground
 * return, and a failed read stops automatic work until the manager retries or
 * a newer canonical snapshot arrives.
 */
export function useRecoveryRiskBoundaryRefresh(input: {
  enabled: boolean;
  job: JobCard | null;
  /** Canonical detail read; `blocked` means a mutation owns the screen. */
  refresh: () => Promise<RecoveryRiskRefreshResult>;
  /** Latest committed canonical job, updated before React state commits. */
  getLatestJob: () => JobCard | null;
  /** A mutation/pending command owns reads; defer instead of failing risk. */
  isBlocked?: () => boolean;
}): RecoveryRiskRefreshView {
  const { enabled, job, refresh, getLatestJob, isBlocked } = input;
  const [phase, setPhase] = useState<RecoveryRiskRefreshPhase>('inactive');
  const [nextEvaluationAt, setNextEvaluationAt] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const episodeRef = useRef<Episode | null>(null);
  const phaseRef = useRef<RecoveryRiskRefreshPhase>('inactive');
  const inFlightRef = useRef<Promise<void> | null>(null);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const latestJobRef = useRef(getLatestJob);
  latestJobRef.current = getLatestJob;
  const blockedRef = useRef(isBlocked);
  blockedRef.current = isBlocked;

  const episodeKey = enabled ? recoveryRiskEpisodeKey(job) : null;

  function updatePhase(next: RecoveryRiskRefreshPhase) {
    phaseRef.current = next;
    setPhase(next);
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function arm(delayMs: number) {
    clearTimer();
    const delay = Math.max(0, Math.min(delayMs, MAX_TIMER_DELAY_MS));
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void tick('timer');
    }, delay);
  }

  function isCurrentEpisode(episode: Episode): boolean {
    return episodeRef.current === episode;
  }

  function markStale(episode: Episode) {
    if (!isCurrentEpisode(episode)) return;
    clearTimer();
    updatePhase('stale');
  }

  async function tick(reason: 'timer' | 'visibility' | 'focus' | 'manual') {
    const episode = episodeRef.current;
    if (!episode || !isCurrentEpisode(episode)) return;
    if (inFlightRef.current !== null) return;
    if (reason !== 'manual' && blockedRef.current?.()) {
      if (episode.deferredRetries >= MAX_DEFERRED_RETRIES) {
        markStale(episode);
        return;
      }
      episode.deferredRetries += 1;
      updatePhase('scheduled');
      arm(RECOVERY_RISK_DEFERRED_RETRY_MS);
      return;
    }
    if (reason !== 'manual' && typeof document !== 'undefined' && document.hidden) {
      // Background timers are throttled; the visibility listener resumes from
      // the monotonic elapsed duration without refreshing while hidden.
      return;
    }
    clearTimer();
    updatePhase('refreshing');
    const operation = (async () => {
      try {
        const result = await refreshRef.current();
        if (!isCurrentEpisode(episode)) return;
        if (result === 'blocked') {
          if (episode.deferredRetries >= MAX_DEFERRED_RETRIES) {
            markStale(episode);
            return;
          }
          episode.deferredRetries += 1;
          updatePhase('scheduled');
          arm(RECOVERY_RISK_DEFERRED_RETRY_MS);
          return;
        }
        if (result === 'stale') {
          markStale(episode);
          return;
        }
        const latest = latestJobRef.current();
        const latestRisk = latest?.recoveryRisk;
        const latestEvaluatedAt = latestRisk?.policyVersion === 1
          ? latestRisk.evaluatedAt
          : null;
        if (latestEvaluatedAt !== null && latestEvaluatedAt !== episode.evaluatedAt) {
          // A newer server snapshot will replace the episode on commit; leave
          // the timer to the new episode instead of recomputing it here.
          updatePhase('scheduled');
          return;
        }
        const elapsed = monotonicNow() - episode.receivedAtMonotonic;
        const remaining = episode.remainingMs - elapsed;
        if (remaining > 0) {
          updatePhase('scheduled');
          arm(recoveryRiskRefreshDelayMs(episode.remainingMs, elapsed) ?? 0);
          return;
        }
        if (!episode.sameBoundaryRetried) {
          // The server still reports the same evaluation instant. One bounded
          // retry covers a timer that fired just before the server boundary.
          episode.sameBoundaryRetried = true;
          updatePhase('scheduled');
          arm(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
          return;
        }
        markStale(episode);
      } catch {
        markStale(episode);
      }
    })();
    inFlightRef.current = operation;
    try {
      await operation;
    } finally {
      if (inFlightRef.current === operation) {
        inFlightRef.current = null;
      }
    }
  }

  function retry() {
    const episode = episodeRef.current;
    if (!episode || inFlightRef.current !== null) return;
    void tick('manual');
  }

  // One timer owner per canonical episode. Re-renders that keep the same
  // episode identity do not re-arm or resample a positive duration.
  useEffect(() => {
    clearTimer();
    inFlightRef.current = null;
    if (!enabled || episodeKey === null || job === null) {
      episodeRef.current = null;
      setNextEvaluationAt(null);
      updatePhase('inactive');
      return;
    }
    const risk = job.recoveryRisk;
    const remainingMs = recoveryRiskBoundaryRemainingMs(job);
    if (risk === undefined || risk.overallLevel === 'NOT_APPLICABLE'
      || risk.nextEvaluationAt === null || remainingMs === null) {
      episodeRef.current = null;
      setNextEvaluationAt(risk?.nextEvaluationAt ?? null);
      updatePhase('inactive');
      return;
    }
    const episode: Episode = {
      key: episodeKey,
      evaluatedAt: risk.evaluatedAt,
      nextEvaluationAt: risk.nextEvaluationAt,
      remainingMs,
      receivedAtMonotonic: monotonicNow(),
      sameBoundaryRetried: false,
      deferredRetries: 0,
      phase: 'scheduled',
    };
    episodeRef.current = episode;
    setNextEvaluationAt(risk.nextEvaluationAt);
    updatePhase('scheduled');
    arm(remainingMs + RECOVERY_RISK_TIMER_GRACE_MS);
    return () => {
      clearTimer();
      if (episodeRef.current === episode) episodeRef.current = null;
    };
    // Episode identity is the primitive key; job and risk are read at arm time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, episodeKey]);

  useEffect(() => {
    function onVisible() {
      if (typeof document !== 'undefined' && document.hidden) return;
      const episode = episodeRef.current;
      if (episode === null || phaseRef.current === 'refreshing' || phaseRef.current === 'stale') {
        return;
      }
      // Once the single same-boundary retry is armed, a foreground return must
      // not turn it into an unbounded extra read.
      if (episode.sameBoundaryRetried && phaseRef.current === 'scheduled') return;
      const elapsed = monotonicNow() - episode.receivedAtMonotonic;
      const remaining = episode.remainingMs - elapsed;
      if (remaining <= 0) {
        void tick('visibility');
      } else if (phaseRef.current === 'scheduled') {
        arm(recoveryRiskRefreshDelayMs(episode.remainingMs, elapsed) ?? 0);
      }
    }
    function onFocus() {
      onVisible();
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
    // The listener set is mounted once; episode and phase are read from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    clearTimer();
    episodeRef.current = null;
  }, []);

  const refreshing = phase === 'refreshing';
  const stale = phase === 'stale';
  return {
    phase,
    stale,
    refreshing,
    nextEvaluationAt,
    retry,
  };
}
