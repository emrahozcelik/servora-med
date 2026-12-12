import type { PoolClient } from 'pg';
import { moduleStateUnavailable } from '../installation-modules/gate.js';
import type { AppConfig } from '../../config.js';

export function outcomePrerequisites(config: AppConfig): boolean {
  return config.assignmentWindow?.enabled === true
    && config.pastMeetingRecovery?.enabled === true
    && config.latenessAlerts?.enabled === true;
}

export type OutcomeAdmission = Readonly<{ enabled: boolean; version: number }>;
export type OutcomeReader = (client: PoolClient, write: boolean) => Promise<OutcomeAdmission>;

// Always use the caller's transaction. FOR SHARE serializes writes with the
// operator's FOR UPDATE. The read-only endpoint uses its repeatable snapshot.
export async function readOutcomeAdmission(client: PoolClient, write: boolean): Promise<OutcomeAdmission> {
  const sql = `SELECT enabled, version FROM installation_module_state
    WHERE module_key = 'JOB_OUTCOME_REVIEW'`;
  const result = await client.query<OutcomeAdmission>(write ? sql + ' FOR SHARE' : sql);
  if (!result.rows[0]) throw moduleStateUnavailable();
  return result.rows[0];
}
