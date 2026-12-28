import { readOptionalModuleDefaults } from '../config.js';
import { INSTALLATION_MODULES, JOB_CARD_KEYS } from '../modules/installation-modules/registry.js';
import type { PostgresMigrationStore } from './index.js';
import { compareMigrationState, loadMigrationCatalog } from './migration-catalog.js';
import { runMigrations } from './migrate-runner.js';

/** Explicit provisioning only. Neither ordinary migrations nor API startup
 * may infer a fresh installation from missing records or an empty ledger. */
export async function provisionFreshInstallation(
  store: PostgresMigrationStore,
  migrationsDirectory: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const defaults = readOptionalModuleDefaults(env);
  const catalog = await loadMigrationCatalog(migrationsDirectory);
  await store.withMigrationLock(async (session, connection) => {
    const existing = await connection.query(
      `SELECT 1 WHERE current_schema() IS NULL
          OR EXISTS (SELECT FROM pg_class WHERE relnamespace = current_schema()::regnamespace)`,
    );
    if (existing.rows.length) throw new Error('FRESH_INSTALL_REQUIRES_NEW_SCHEMA');

    const { appliedVersions } = await runMigrations({
      store: session, migrationsDirectory, requireOrderedPrefix: true,
    });
    if (compareMigrationState(catalog, appliedVersions).status !== 'COMPATIBLE') {
      throw new Error('FRESH_INSTALL_INCOMPLETE_CATALOG');
    }

    // Keep the provisioning lock until state and history commit together.
    // Any interrupted attempt leaves a non-empty schema and cannot be replayed.
    const initial = INSTALLATION_MODULES.map(({ key, capability }) => {
      if (capability !== null) return { key, enabled: defaults[capability], source: 'ENV_TAKEOVER' };
      if (!JOB_CARD_KEYS.some(core => core === key)) throw new Error('FRESH_INSTALL_UNKNOWN_MODULE');
      return { key, enabled: true, source: 'FRESH_INSTALL' };
    });
    await connection.query(`
      WITH initialized AS (
        INSERT INTO installation_module_state (module_key, enabled, source)
        SELECT key, enabled, source
          FROM jsonb_to_recordset($1::jsonb) AS m(key text, enabled boolean, source text)
        RETURNING module_key, enabled, source, updated_at
      )
      INSERT INTO operator_audit_events (actor_kind, event_type, module_key, new_value, occurred_at)
      SELECT 'SYSTEM', CASE source WHEN 'FRESH_INSTALL' THEN 'MODULE_STATE_INITIALIZED'
                                  ELSE 'MODULE_STATE_TAKEN_OVER' END,
             module_key, jsonb_build_object('enabled', enabled, 'source', source), updated_at
        FROM initialized`, [JSON.stringify(initial)]);
  });
}
