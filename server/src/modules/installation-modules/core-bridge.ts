import { acquireEngLock, readEngDecision } from './eng-rollout.js';
import type { Pool } from 'pg';
import { ENG_ROLLOUT, INSTALLATION_MODULES, JOB_CARD_KEYS } from './registry.js';
import { MODULE_STATE_COLUMNS, type ModuleStateDbRow } from './state.js';

type AuditEvent = {
  module_key: string;
  event_type: string;
  actor_kind: string;
  operator_id: string | null;
  old_value: { enabled?: unknown; version?: unknown } | null;
  new_value: { enabled?: unknown; version?: number; source?: unknown } | null;
};

function invalid(key: string): never {
  throw new Error(`Invalid module state or audit for ${key}; controlled recovery required`);
}

// Use version order, not timestamps or UUIDs. Takeover writes no version
// in the initial payload. Every actual operator change increments it once.
function checkHistory(row: ModuleStateDbRow, events: AuditEvent[]) {
  const key = row.module_key;
  const initial = events.filter(event => event.event_type !== 'MODULE_STATE_CHANGED');
  if (initial.length !== 1 || events.length !== row.version) invalid(key);
  const first = initial[0]!;
  if (first.event_type !== 'MODULE_STATE_TAKEN_OVER' && first.event_type !== 'MODULE_STATE_INITIALIZED') {
    invalid(key);
  }
  const source = first.event_type === 'MODULE_STATE_TAKEN_OVER' ? 'ENV_TAKEOVER' : 'FRESH_INSTALL';
  if (first.actor_kind !== 'SYSTEM' || first.operator_id !== null || first.old_value !== null
    || first.new_value?.source !== source || typeof first.new_value.enabled !== 'boolean'
    || Object.keys(first.new_value).length !== 2
    || (source === 'FRESH_INSTALL' && !first.new_value.enabled)) invalid(key);

  let enabled = first.new_value.enabled;
  let version = 1;
  let operator: string | null = null;
  const changes = events.filter(event => event.event_type === 'MODULE_STATE_CHANGED');
  changes.sort((a, b) => (a.new_value?.version ?? 0) - (b.new_value?.version ?? 0));
  for (const event of changes) {
    if (event.actor_kind !== 'OPERATOR' || !event.operator_id
      || event.old_value?.version !== version || event.old_value.enabled !== enabled
      || event.new_value?.version !== version + 1 || event.new_value.enabled !== !enabled
      || Object.keys(event.old_value).length !== 2 || Object.keys(event.new_value).length !== 2) invalid(key);
    operator = event.operator_id;
    enabled = !enabled;
    version++;
  }
  if (enabled !== row.enabled || operator !== row.updated_by_operator_id
    || row.source !== (operator ? 'OPERATOR' : source)) invalid(key);
}

/** Verify existing evidence at every startup. Only explicit provisioning may initialize it. */
export async function assertCoreBridgeReady(pool: Pool, prerequisites: boolean, engReader = false): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    // A first activation can insert a previously absent row between the
    // state and audit reads. Serialize with it before locking any Core row.
    await acquireEngLock(client, false);
    // Same order as the bridge writer. A bridge reservation holding FOR SHARE
    // must commit before we take the next statement's snapshot.
    const { rows } = await client.query<ModuleStateDbRow>(
      `SELECT ${MODULE_STATE_COLUMNS} FROM installation_module_state ORDER BY module_key FOR UPDATE`,
    );
    const state = new Map<string, ModuleStateDbRow>(rows.map(row => [row.module_key, row]));
    for (const { key } of INSTALLATION_MODULES) {
      if (!state.has(key)) invalid(key);
    }
    const rollout = rows.some(row => String(row.module_key) === ENG_ROLLOUT);
    if (engReader && !(await readEngDecision(client)).version) {
      const evidence = await client.query(`SELECT 1 WHERE
        EXISTS (SELECT FROM job_card_meeting_details WHERE detail_format=1)
        OR EXISTS (SELECT FROM job_card_meeting_submissions)
        OR EXISTS (SELECT FROM visit_origin_evidence)
        OR EXISTS (SELECT FROM processed_actions WHERE operation_key IN
          ('INDEPENDENT_ROUTINE_START','FOLLOW_UP_BRING_FORWARD'))`);
      if (evidence.rowCount) invalid(ENG_ROLLOUT);
    }
    if (state.size !== INSTALLATION_MODULES.length + Number(engReader && rollout)) invalid('unknown key');
    const history = await client.query<AuditEvent>(`
      SELECT module_key, event_type, actor_kind, operator_id, old_value, new_value
        FROM operator_audit_events
       WHERE module_key = ANY($1::text[]) OR (module_key IS NOT NULL AND NOT (module_key = ANY($2::text[])))`,
    [JOB_CARD_KEYS, [...state.keys()]]);
    if (history.rows.some(event => !state.has(event.module_key))) invalid('unknown audit key');
    for (const key of JOB_CARD_KEYS) {
      checkHistory(state.get(key)!, history.rows.filter(event => event.module_key === key));
    }
    const closed = JOB_CARD_KEYS.find(key => !state.get(key)!.enabled);
    if (closed) throw new Error(`Core transition blocked: ${closed} is closed`);
    if (!prerequisites) throw new Error('Core transition blocked: V3 prerequisites unavailable');
    const pending = await client.query(`SELECT 1 FROM job_card_lifecycle_intents
      WHERE command IN ('RECORD_PAST_MEETING','APPLY_OUTCOME','REPORT_OUTCOME')
        AND state='PENDING' AND expires_at > clock_timestamp() LIMIT 1`);
    if (pending.rowCount) throw new Error('Core transition blocked: unexpired JobCard reservation');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
