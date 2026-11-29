import { useEffect, useRef, useState } from 'react';

import type { JobCard } from './jobs-api';

/**
 * JOB-015 / RESCUE-004/D3B boundary refresh. The server supplies one
 * `evaluatedAt` instant and the next boundary that can change the reason set.
 * This owner schedules a single canonical read for that boundary using the
 * monotonic duration between the two server instants. It never derives risk,
 * level, reasons or an intervention boundary from the browser clock.
 */

/** A tiny allowance for re-armed timers, never a policy threshold. */
export const RECOVERY_RISK_TIMER_GRACE_MS = 25;
/** One bounded retry if the server still reports the same evaluation instant. */
export const RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS = 1_500;
/** Deferred timer work (mutation in flight) is retried without a hot loop. */
export const RECOVERY_RISK_DEFERRED_RETRY_MS = 750;
/** Largest delay a JavaScript timer accepts without an early re-arm. */
export const RECOVERY_RISK_MAX_TIMER_DELAY_MS = 2_147_000_000;
const MAX_DEFERRED_RETRIES = 8;
/** The scheduled boundary read plus at most one automatic retry. */
const MAX_AUTOMATIC_BOUNDARY_READS = 2;

export type RecoveryRiskRefreshPhase = 'inactive' | 'scheduled' | 'refreshing' | 'stale';

export type RecoveryRiskRefreshView = {
  phase: RecoveryRiskRefreshPhase;
  stale: boolean;
  refreshing: boolean;
  /**
   * True only while the current risk snapshot may back the recommendation.
   * It becomes false as soon as a boundary is due and stays false until a
   * canonical read proves an evaluation at or after that boundary. Failure,
   * deferral, an in-flight read and a pre-boundary response all withhold it.
   */
  trusted: boolean;
  nextEvaluationAt: string | null;
  /** Manual canonical read, including risk with no scheduled boundary. */
  retry: () => void;
};

type Episode = {
  key: string;
  boundaryKey: string;
  evaluatedAt: string;
  nextEvaluationAt: string;
  remainingMs: number;
  receivedAtMonotonic: number;
  deferredRetries: number;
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
 * The retry budget is shared across evaluation instants that point at the same
 * server boundary. A timer that fires just before the server boundary can
 * produce a newer `evaluatedAt` with an identical `nextEvaluationAt`; that is
 * still one boundary and must not become an unbounded retry chain.
 */
export function recoveryRiskBoundaryKey(job: JobCard | null): string | null {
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
  return Math.min(Math.ceil(left) + RECOVERY_RISK_TIMER_GRACE_MS, RECOVERY_RISK_MAX_TIMER_DELAY_MS);
}

/**
 * Detail-level owner for the risk boundary timer. Both the detail section and
 * the manager drawer read the same state; neither runs its own time budget.
 * A canonical read is requested once per boundary and once on foreground
 * return, and a failed read stops automatic work until the manager retries or
 * a newer canonical snapshot arrives. Risk-aware recommendations are withheld
 * from the moment a boundary is due until a canonical read verifies a newer
 * evaluation.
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
  const [withheld, setWithheld] = useState(false);
  const [nextEvaluationAt, setNextEvaluationAt] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const episodeRef = useRef<Episode | null>(null);
  const phaseRef = useRef<RecoveryRiskRefreshPhase>('inactive');
  const inFlightRef = useRef<Promise<void> | null>(null);
  /** Automatic reads per canonical boundary, independent of evaluatedAt. */
  const boundaryReadsRef = useRef<Map<string, number>>(new Map());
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

  function updateWithheld(next: boolean) {
    setWithheld(next);
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function arm(delayMs: number) {
    clearTimer();
    const delay = Math.max(0, Math.min(delayMs, RECOVERY_RISK_MAX_TIMER_DELAY_MS));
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
    updateWithheld(true);
    updatePhase('stale');
  }

  async function tick(reason: 'timer' | 'visibility' | 'focus' | 'manual') {
    const episode = episodeRef.current;
    if (!episode || !isCurrentEpisode(episode)) return;
    if (inFlightRef.current !== null) {
      if (reason !== 'manual') {
        // A canonical read started by an older episode still owns the detail
        // read. Re-check after it settles instead of issuing a second request.
        arm(RECOVERY_RISK_DEFERRED_RETRY_MS);
      }
      return;
    }
    const elapsed = monotonicNow() - episode.receivedAtMonotonic;
    const remaining = episode.remainingMs - elapsed;
    const due = remaining <= 0;
    if (!due) {
      if (reason === 'timer') {
        // A JavaScript timer capped by its maximum delay (or one that fired
        // early) must re-arm without an early network read.
        updatePhase('scheduled');
        arm(remaining);
        return;
      }
      if (reason === 'visibility' || reason === 'focus') {
        updatePhase('scheduled');
        arm(recoveryRiskRefreshDelayMs(episode.remainingMs, elapsed) ?? 0);
        return;
      }
      // A manual verification before the boundary is safe and does not
      // withhold the current verified snapshot.
    } else {
      // The server boundary is due: the prior snapshot can no longer back a
      // risk-aware recommendation until this read proves a newer evaluation.
      updateWithheld(true);
    }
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
      updatePhase('scheduled');
      return;
    }
    clearTimer();
    const automatic = reason !== 'manual';
    let attempts = boundaryReadsRef.current.get(episode.boundaryKey) ?? 0;
    if (automatic) {
      if (attempts >= MAX_AUTOMATIC_BOUNDARY_READS) {
        markStale(episode);
        return;
      }
      attempts += 1;
      boundaryReadsRef.current.set(episode.boundaryKey, attempts);
    }
    updatePhase('refreshing');
    const operation = (async () => {
      try {
        const result = await refreshRef.current();
        if (!isCurrentEpisode(episode)) return;
        if (result === 'blocked') {
          if (automatic) {
            // The read never started; return the attempt so a pending
            // mutation cannot consume the one automatic retry.
            const current = boundaryReadsRef.current.get(episode.boundaryKey) ?? 0;
            if (current > 0) {
              boundaryReadsRef.current.set(episode.boundaryKey, current - 1);
            }
          }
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
        const latestKey = recoveryRiskEpisodeKey(latest);
        if (latestKey !== null && latestKey !== episode.key) {
          // The canonical read produced a newer snapshot. Its episode owns the
          // next boundary; the shared boundary budget already prevents a new
          // evaluatedAt for the same boundary from creating another retry.
          updatePhase('scheduled');
          return;
        }
        const latestRisk = latest?.recoveryRisk;
        if (latest === null || latestRisk === undefined || latestRisk.policyVersion !== 1) {
          // The payload disappeared; the next render deactivates the episode.
          updatePhase('scheduled');
          return;
        }
        const boundaryMs = Date.parse(episode.nextEvaluationAt);
        const latestEvaluatedMs = Date.parse(latestRisk.evaluatedAt);
        const nextChanged = latestRisk.nextEvaluationAt !== episode.nextEvaluationAt;
        if (Number.isFinite(latestEvaluatedMs) && latestEvaluatedMs >= boundaryMs && nextChanged) {
          updateWithheld(false);
          updatePhase('scheduled');
          return;
        }
        const currentAttempts = boundaryReadsRef.current.get(episode.boundaryKey) ?? 0;
        if (!automatic) {
          // An explicit read before the boundary is a harmless verification of
          // the same snapshot. Once the boundary is due, an explicit retry
          // never starts an automatic chain: stay explicitly stale/unknown.
          if (!due) {
            updatePhase('scheduled');
            arm(Math.max(
              0,
              episode.remainingMs - (monotonicNow() - episode.receivedAtMonotonic),
            ));
            return;
          }
          markStale(episode);
          return;
        }
        if (currentAttempts >= MAX_AUTOMATIC_BOUNDARY_READS) {
          markStale(episode);
          return;
        }
        // A valid risk always has a positive server interval. The same
        // evaluation instant after the boundary means the server has not
        // crossed it yet; give it one short bounded retry.
        updatePhase('scheduled');
        arm(RECOVERY_RISK_SAME_BOUNDARY_RETRY_MS);
      } catch {
        if (isCurrentEpisode(episode)) markStale(episode);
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
    if (!enabled || episodeKey === null || inFlightRef.current !== null) return;
    if (episodeRef.current !== null) {
      void tick('manual');
    } else {
      // A realtime failure can make a snapshot stale even without a future
      // boundary. The canonical detail loader owns pending and coalescing.
      void refreshRef.current();
    }
  }

  // One timer owner per canonical episode. Re-renders that keep the same
  // episode identity do not re-arm or resample a positive duration. The
  // boundary budget survives evaluatedAt changes until a different boundary.
  useEffect(() => {
    clearTimer();
    if (!enabled || episodeKey === null || job === null) {
      episodeRef.current = null;
      setNextEvaluationAt(null);
      updateWithheld(false);
      updatePhase('inactive');
      return;
    }
    const risk = job.recoveryRisk;
    const remainingMs = recoveryRiskBoundaryRemainingMs(job);
    if (risk === undefined || risk.overallLevel === 'NOT_APPLICABLE'
      || risk.nextEvaluationAt === null || remainingMs === null) {
      episodeRef.current = null;
      setNextEvaluationAt(risk?.nextEvaluationAt ?? null);
      updateWithheld(false);
      updatePhase('inactive');
      return;
    }
    const boundaryKey = recoveryRiskBoundaryKey(job);
    if (boundaryKey === null) {
      episodeRef.current = null;
      setNextEvaluationAt(risk.nextEvaluationAt);
      updateWithheld(false);
      updatePhase('inactive');
      return;
    }
    const attempts = boundaryReadsRef.current.get(boundaryKey) ?? 0;
    const episode: Episode = {
      key: episodeKey,
      boundaryKey,
      evaluatedAt: risk.evaluatedAt,
      nextEvaluationAt: risk.nextEvaluationAt,
      remainingMs,
      receivedAtMonotonic: monotonicNow(),
      deferredRetries: 0,
    };
    episodeRef.current = episode;
    setNextEvaluationAt(risk.nextEvaluationAt);
    if (attempts >= MAX_AUTOMATIC_BOUNDARY_READS) {
      // A previous evaluation instant already used the scheduled read and its
      // one retry for this same boundary. Hold stale/unknown instead of
      // looping on a newer evaluatedAt that still points at the same boundary.
      updateWithheld(true);
      updatePhase('stale');
      return;
    }
    updateWithheld(attempts > 0);
    updatePhase('scheduled');
    // The first timer aims at the exact server-derived duration. A re-armed
    // boundary keeps the small grace used for coalescing.
    arm(remainingMs + (attempts > 0 ? RECOVERY_RISK_TIMER_GRACE_MS : 0));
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
      const elapsed = monotonicNow() - episode.receivedAtMonotonic;
      const remaining = episode.remainingMs - elapsed;
      if (remaining <= 0) {
        // An armed boundary/retry timer already owns this read. Focus or
        // visibility must not add a duplicate request ahead of it.
        if (timerRef.current !== null) return;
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
    boundaryReadsRef.current.clear();
  }, []);

  const stale = phase === 'stale';
  return {
    phase,
    stale,
    refreshing: phase === 'refreshing',
    trusted: !stale && !withheld,
    nextEvaluationAt,
    retry,
  };
}
