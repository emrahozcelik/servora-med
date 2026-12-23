import type { PoolClient } from 'pg';
import { boundedTrimmedString, isoInstant, requireActionId, validation } from './validation.js';

const reasons = new Set(['CUSTOMER_REQUEST', 'CUSTOMER_UNAVAILABLE', 'AWAITING_EVALUATION',
  'STAFF_AVAILABILITY', 'ROUTE_PLAN', 'EARLIER_ATTENTION', 'OTHER']);
const fields = new Set(['clientActionId', 'expectedVersion', 'contextId', 'selectedAt', 'reason', 'explanation']);

export function parseTimePreference(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !fields.has(key))) throw validation('body');
  const { clientActionId, expectedVersion, contextId, selectedAt, reason, explanation } = body as Record<string, unknown>;
  if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion)
    || expectedVersion < 1 || expectedVersion > 2147483647) {
    throw validation('expectedVersion');
  }
  if (typeof contextId !== 'string' || !/^[0-9a-f]{64}$/.test(contextId)) throw validation('contextId');
  if (reason != null && (typeof reason !== 'string' || !reasons.has(reason))) throw validation('reason');
  if (reason !== 'OTHER' && explanation != null) throw validation('explanation');
  const note = reason === 'OTHER' ? boundedTrimmedString(explanation, 'explanation', 1, 240) : null;
  if (note?.includes('\0')) throw validation('explanation');
  return { clientActionId: requireActionId(clientActionId), expectedVersion, contextId,
    selectedAt: isoInstant(selectedAt, 'selectedAt'), reason: reason ?? null, explanation: note };
}

export type DraftTimePreference = {
  savedVersion: number;
  suggestion: { jobCardId: string; assignedTo: string; scheduledAt: string; contextId: string };
  selectedAt: string;
  reason: string | null;
  explanation: string | null;
};

export async function recordPreference(client: PoolClient, org: string, activity: string, p: DraftTimePreference) {
  await client.query(`INSERT INTO draft_time_preferences
    (organization_id,job_card_id,staff_id,saved_version,activity_id,suggestion,selected_at,reason,explanation)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [org, p.suggestion.jobCardId, p.suggestion.assignedTo, p.savedVersion, activity, p.suggestion,
    p.selectedAt, p.reason, p.explanation]);
}

export async function lastPreference(client: PoolClient, org: string, id: string, staff: string) {
  const { rows } = await client.query(`SELECT saved_version, suggestion, selected_at, reason, explanation
    FROM draft_time_preferences WHERE organization_id=$1 AND job_card_id=$2 AND staff_id=$3
    ORDER BY saved_version DESC LIMIT 1`, [org, id, staff]);
  const row = rows[0];
  return row ? { savedVersion: row.saved_version, suggestion: row.suggestion,
    selectedAt: row.selected_at.toISOString(), reason: row.reason, explanation: row.explanation } : null;
}
