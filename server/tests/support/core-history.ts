import type { Pool } from 'pg';
import type { JOB_CARD_KEYS } from '../../src/modules/installation-modules/registry.js';

// Model a committed pre-bridge decision in disposable PG17 fixtures. The
// operator API and repository can no longer produce these historical rows.
export async function seedCoreChange(
  pool: Pool, operatorId: string, key: typeof JOB_CARD_KEYS[number], enabled: boolean,
) {
  const result = await pool.query(`
    WITH decision AS (
      UPDATE installation_module_state
         SET enabled=$3, version=version+1, source='OPERATOR',
             updated_by_operator_id=$1, updated_at=now()
       WHERE module_key=$2 AND enabled<>$3
       RETURNING module_key, enabled, version, updated_at, updated_by_operator_id
    )
    INSERT INTO operator_audit_events
      (actor_kind, operator_id, event_type, module_key, old_value, new_value, occurred_at)
    SELECT 'OPERATOR', updated_by_operator_id, 'MODULE_STATE_CHANGED', module_key,
           jsonb_build_object('enabled', NOT enabled, 'version', version-1),
           jsonb_build_object('enabled', enabled, 'version', version), updated_at
      FROM decision`, [operatorId, key, enabled]);
  if (result.rowCount !== 1) throw new Error('Expected a historical Core state change');
}
