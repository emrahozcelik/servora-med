import type { FastifyInstance } from 'fastify';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { ENG_ROLLOUT } from './registry.js';

type Decision = { enabled: boolean; version: number };
type Event = { actor_kind: string; operator_id: string; event_type: string; old_value: Decision; new_value: Decision };

// Absence is pre-activation only. Read state and the complete ordered operator
// history in one snapshot. A missing row with retained audit is never a reset.
export async function readEngDecision(db: Pool | PoolClient): Promise<Decision> {
  const { rows: [row] } = await db.query(`SELECT s.enabled,s.version,s.source,s.updated_by_operator_id,
    (SELECT jsonb_agg(to_jsonb(a) ORDER BY (a.new_value->>'version')::integer)
       FROM operator_audit_events a WHERE a.module_key=$1) AS history
    FROM (VALUES(1)) v(n) LEFT JOIN installation_module_state s ON s.module_key=$1`, [ENG_ROLLOUT]);
  const invalid = () => new AppError('MODULE_STATE_UNAVAILABLE', 503, 'ENG geçiş kaydı doğrulanamadı.');
  if (!row) throw invalid();
  if (row.version === null && row.history === null) return { enabled: false, version: 0 };
  const events: Event[] = row.history;
  if (!events?.length || events.length !== row.version || row.source !== 'OPERATOR') throw invalid();
  let enabled = false;
  for (const [i,event] of events.entries()) {
    if (event.actor_kind !== 'OPERATOR' || !event.operator_id || event.event_type !== 'MODULE_STATE_CHANGED'
      || event.old_value?.version !== i || event.old_value.enabled !== enabled
      || event.new_value?.version !== i+1 || event.new_value.enabled !== !enabled) throw invalid();
    enabled = !enabled;
  }
  if (enabled !== row.enabled || events.at(-1)?.operator_id !== row.updated_by_operator_id) throw invalid();
  return { enabled, version: row.version };
}

// A missing state row cannot be locked with FOR SHARE. Use the same
// transaction lock for first activation, pause and every writing transaction.
export async function acquireEngLock(client: PoolClient, exclusive: boolean) {
  await client.query(exclusive ? 'SELECT pg_advisory_xact_lock(872014012)'
    : 'SELECT pg_advisory_xact_lock_shared(872014012)');
}

export async function lockEngDecision(client: PoolClient, exclusive: boolean) {
  await acquireEngLock(client, exclusive);
  return readEngDecision(client);
}

export class EngAdmission {
  private readonly scope = new AsyncLocalStorage<Decision>();
  constructor(private readonly pool: Pool, private readonly legacy = false) {}
  get writing() { return this.legacy ? undefined : this.scope.getStore()?.enabled === true; }
  async run<T>(work: () => T) {
    return this.scope.run(await readEngDecision(this.pool), work);
  }
  // Both sibling plugins share the JobCard repository and its transaction checks.
  bindRoutes(app: FastifyInstance) {
    const admission = this;
    app.addHook('onRoute', route => {
      const handler = route.handler;
      route.handler = function (request, reply) {
        return admission.run(() => handler.call(this, request, reply));
      };
    });
  }
  async check(client: PoolClient) {
    const current = await lockEngDecision(client, false);
    if (this.legacy && current.version === 0) return;
    const admitted = this.scope.getStore();
    if (!admitted || current.version !== admitted.version || current.enabled !== admitted.enabled) {
      throw new AppError('VERSION_CONFLICT', 409, 'Görüşme kabul durumu değişti. Yenileyin.');
    }
  }
}
