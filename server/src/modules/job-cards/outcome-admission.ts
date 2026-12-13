import type { PoolClient } from 'pg';
import { moduleStateUnavailable } from '../installation-modules/gate.js';
import { readModuleEnabledOrFalse, type ModuleStateLogger, type ModuleStateReader } from '../installation-modules/state.js';
import type { JobCardTransaction } from './repository.js';
import type { AppConfig } from '../../config.js';

export function pastMeetingAdmission(reader: ModuleStateReader, logger: ModuleStateLogger) {
  return (tx?: JobCardTransaction) => tx
    ? tx.pastMeetingRecoveryEnabled()
    : readModuleEnabledOrFalse(reader, 'PAST_MEETING_RECOVERY', logger);
}

export function outcomePrerequisites(config: AppConfig): boolean {
  return config.assignmentWindow?.enabled === true
    && config.latenessAlerts?.enabled === true;
}

export type OutcomeAdmission = Readonly<{ enabled: boolean; version: number }>;
export type OutcomeReader = (client: PoolClient, write: boolean) => Promise<OutcomeAdmission>;

// Always use the caller's transaction. FOR SHARE serializes writes with the
// operator's FOR UPDATE. The read-only endpoint uses its repeatable snapshot.
export async function readOutcomeAdmission(client: PoolClient, write: boolean): Promise<OutcomeAdmission> {
  // Operator updates always lock V3 before PM. Keep cleanup available
  // even if a restored installation has V3 on but PM off.
  const sql = `SELECT module_key, enabled, version FROM installation_module_state
    WHERE module_key IN ('JOB_OUTCOME_REVIEW','PAST_MEETING_RECOVERY') ORDER BY module_key`;
  const { rows } = await client.query<OutcomeAdmission & { module_key: string }>(
    write ? sql + ' FOR SHARE' : sql,
  );
  const review = rows.find(row => row.module_key === 'JOB_OUTCOME_REVIEW');
  const pm = rows.find(row => row.module_key === 'PAST_MEETING_RECOVERY');
  if (!review || !pm) throw moduleStateUnavailable();
  return { enabled: review.enabled && pm.enabled, version: review.version };
}
