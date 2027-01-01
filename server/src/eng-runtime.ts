import type { Pool } from 'pg';
import { verifyStartup, type Release } from './db/eng-gates.js';
import { PLATFORM_ACCESS_V13_HEAD } from './db/platform-access.js';
import { EngAdmission } from './modules/installation-modules/eng-rollout.js';
import { createFollowUpPlanReader, createVisitHistoryReader } from './modules/job-cards/follow-up-plans.js';
import { PostgresJobCardRepository } from './modules/job-cards/repository.js';

export async function createJobCardRuntime(release: Release, pool: Pool, env: NodeJS.ProcessEnv, versions: string[]) {
  await verifyStartup(release, pool, env, versions);
  if (env.ENG_RUNTIME_MODE !== undefined) throw new Error('ENG_RUNTIME_ENV_UNSUPPORTED');
  if (release.kind !== 'v5b' || release.head !== PLATFORM_ACCESS_V13_HEAD
    || release.record.profileVersion !== 3) return { jobCards: new PostgresJobCardRepository(pool, undefined, undefined, undefined, new EngAdmission(pool, true)) };

  const admission = new EngAdmission(pool);
  return {
    jobCards: new PostgresJobCardRepository(pool, 'ledger', undefined, 'snapshot-v1', admission),
    engRoutes: {
      visitHistory: createVisitHistoryReader(pool),
      followUpPlans: createFollowUpPlanReader(pool),
      independentRoutineEnabled: true,
      routineStartV2Enabled: true,
      admission,
      bringForwardEnabled: true,
      // Keep receipt lookups registered during a pause. The repository
      // controls new preferences, previews, typed drafts and submissions.
      draftFollowUpTimeEnabled: true,
      draftTimePreferenceEnabled: true,
    } as const,
  };
}

export type EngRoutes = Awaited<ReturnType<typeof createJobCardRuntime>>['engRoutes'];
