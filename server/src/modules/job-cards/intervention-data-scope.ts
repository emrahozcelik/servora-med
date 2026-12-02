import { validation } from './validation.js';

export const INTERVENTION_DATA_SCOPES = ['ALL', 'BUSINESS', 'DEMO'] as const;
export type InterventionDataScope = (typeof INTERVENTION_DATA_SCOPES)[number];

export function isInterventionDataScope(value: unknown): value is InterventionDataScope {
  return INTERVENTION_DATA_SCOPES.some(scope => scope === value);
}

export function parseInterventionDataScope(value: unknown): InterventionDataScope | undefined {
  if (value === undefined) return undefined;
  if (!isInterventionDataScope(value)) throw validation('dataScope');
  return value;
}

/** The caller still owns its authenticated organization predicate. */
export function interventionDataScopeSql(job: string, scope: string) {
  return `(${scope}::text = 'ALL' OR ${job}.data_class = ${scope}::text)`;
}
