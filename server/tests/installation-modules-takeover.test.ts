import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assertCoreBridgeReady } from '../src/modules/installation-modules/core-bridge.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import type { InstallationModuleKey } from '../src/modules/installation-modules/registry.js';
import {
  PostgresModuleStateReader,
  readModuleCapabilities,
  readModuleEnabledOrFalse,
  staticModuleStateReader,
} from '../src/modules/installation-modules/state.js';
import {
  legacyModuleValues,
  takeOverInstallationModules,
} from '../src/modules/installation-modules/takeover.js';

const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const databaseUrl = process.env.TEST_DATABASE_URL;
const schema = `modstate_${randomUUID().replaceAll('-', '')}`;
let admin: Pool | null = null;
let pool: Pool | null = null;

beforeAll(async () => {
  if (!databaseUrl) return;
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
});

afterAll(async () => {
  await pool?.end();
  await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin?.end();
});

async function reset() {
  await pool!.query('DELETE FROM operator_audit_events');
  await pool!.query('DELETE FROM installation_module_state');
}

describe('installation module pure helpers (R0)', () => {
  it('staticModuleStateReader supports boolean and partial map forms', async () => {
    const allOn = staticModuleStateReader(true);
    expect(await allOn.read('OVERVIEW')).toMatchObject({ key: 'OVERVIEW', enabled: true, source: 'ENV_TAKEOVER' });

    const allOff = staticModuleStateReader(false);
    expect(await allOff.read('OVERVIEW')).toMatchObject({ key: 'OVERVIEW', enabled: false, source: 'ENV_TAKEOVER' });

    const mappedOn = staticModuleStateReader({ OVERVIEW: true });
    expect(await mappedOn.read('OVERVIEW')).toMatchObject({ key: 'OVERVIEW', enabled: true });
    expect(await mappedOn.read('CALENDAR' as InstallationModuleKey)).toBeNull();

    const emptyMap = staticModuleStateReader({});
    expect(await emptyMap.read('OVERVIEW')).toBeNull();
  });

  it('readModuleCapabilities projects each registry module and fails closed on missing rows', async () => {
    const logged: string[] = [];
    const logger = { error: (_fields: object, message: string) => { logged.push(message); } };

    expect(await readModuleCapabilities(staticModuleStateReader({ OVERVIEW: true, MESSAGING: false }), logger)).toEqual({
      overviewDashboard: true,
      messaging: false,
    });
    expect(await readModuleCapabilities(staticModuleStateReader({}), logger)).toEqual({
      overviewDashboard: false,
      messaging: false,
    });
    expect(logged).toHaveLength(2);
  });

  it('legacyModuleValues extracts capabilities for modules with legacyEnvKey', () => {
    expect(legacyModuleValues(undefined)).toEqual({ OVERVIEW: false, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false });
    expect(legacyModuleValues({
      overviewDashboard: true,
      calendar: true,
      messaging: false,
      backup: false,
    })).toEqual({ OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false });
  });
});

describe.skipIf(!databaseUrl)('installation module takeover (MOD-002)', () => {
  it('takes an existing enabled outcome flag over exactly once without projecting it on login', async () => {
    await reset();
    await takeOverInstallationModules(pool!, legacyModuleValues(undefined, { outcomeReview: { enabled: true }, pastMeetingRecovery: { enabled: true } }));
    await takeOverInstallationModules(pool!, legacyModuleValues(undefined));
    const reader = new PostgresModuleStateReader(pool!);
    expect(await reader.read('PAST_MEETING_RECOVERY')).toMatchObject({ enabled: true, version: 1, source: 'ENV_TAKEOVER' });
    expect(await reader.read('JOB_OUTCOME_REVIEW')).toMatchObject({ enabled: true, version: 1, source: 'ENV_TAKEOVER' });
    expect(await readModuleCapabilities(reader, console)).toEqual({ overviewDashboard: false, messaging: false });
  });

  it('takes the env value over once and writes one system audit event', async () => {
    await reset();
    const at = new Date('2026-11-26T10:00:00.000Z');
    await takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false }, () => at);
    const row = await new PostgresModuleStateReader(pool!).read('OVERVIEW');
    expect(row).toMatchObject({ enabled: true, version: 1, source: 'ENV_TAKEOVER', updatedByOperatorId: null });

    // Restart with a different env value: no effect, no second event.
    await takeOverInstallationModules(pool!, { OVERVIEW: false, MESSAGING: true, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false });
    expect((await new PostgresModuleStateReader(pool!).read('OVERVIEW'))?.enabled).toBe(true);
    const events = await pool!.query(
      "SELECT actor_kind, operator_id, module_key, new_value, occurred_at FROM operator_audit_events WHERE event_type = 'MODULE_STATE_TAKEN_OVER' ORDER BY module_key",
    );
    expect(events.rows).toHaveLength(4);
    expect(events.rows.find((r) => r.module_key === 'OVERVIEW')).toMatchObject({
      actor_kind: 'SYSTEM', operator_id: null, module_key: 'OVERVIEW',
      new_value: { enabled: true, source: 'ENV_TAKEOVER' }, occurred_at: at,
    });
  });

  it('takes an unset env (false) over as disabled on an empty database', async () => {
    await reset();
    await takeOverInstallationModules(pool!, { OVERVIEW: false, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false });
    expect((await new PostgresModuleStateReader(pool!).read('OVERVIEW'))?.enabled).toBe(false);
  });

  it('concurrent startups produce exactly one row and one event', async () => {
    await reset();
    await Promise.all([
      takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false }),
      takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false }),
      takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false }),
    ]);
    expect((await pool!.query('SELECT 1 FROM installation_module_state')).rowCount).toBe(4);
    expect((await pool!.query(
      "SELECT 1 FROM operator_audit_events WHERE event_type = 'MODULE_STATE_TAKEN_OVER'",
    )).rowCount).toBe(4);
  });

  it('fails closed when the row is missing but a takeover event exists', async () => {
    await reset();
    await takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false });
    await pool!.query('DELETE FROM installation_module_state');
    await expect(takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false })).rejects.toThrow(/controlled recovery/);
    expect((await pool!.query('SELECT 1 FROM installation_module_state')).rowCount).toBe(0);
  });

  it('fails closed when a non-registry module key exists in installation_module_state', async () => {
    await reset();
    await pool!.query(
      `INSERT INTO installation_module_state (module_key, enabled, version, source, updated_at)
       VALUES ('CALENDAR', true, 1, 'ENV_TAKEOVER', now())`,
    );
    await expect(takeOverInstallationModules(pool!, { OVERVIEW: true, MESSAGING: false, JOB_OUTCOME_REVIEW: false, PAST_MEETING_RECOVERY: false })).rejects.toThrow(
      /outside the registry: CALENDAR; controlled recovery required/,
    );
    expect((await pool!.query('SELECT module_key FROM installation_module_state')).rows).toEqual([
      { module_key: 'CALENDAR' },
    ]);
  });

  it('fails startup when a legacyEnvKey module is missing from legacy input', async () => {
    await reset();
    await expect(takeOverInstallationModules(pool!, {})).rejects.toThrow(/Missing legacy value/);
    expect((await pool!.query('SELECT 1 FROM installation_module_state')).rowCount).toBe(0);
  });

  it('reports a missing row or a read failure as capability off and logs it', async () => {
    await reset();
    const logged: string[] = [];
    const logger = { error: (_fields: object, message: string) => { logged.push(message); } };
    expect(await readModuleEnabledOrFalse(new PostgresModuleStateReader(pool!), 'OVERVIEW', logger)).toBe(false);
    const failing = { read: async () => { throw new Error('db down'); } };
    expect(await readModuleEnabledOrFalse(failing, 'OVERVIEW', logger)).toBe(false);
    expect(logged).toHaveLength(2);
  });
});

describe.skipIf(!databaseUrl)('MOD-011 bridge startup', () => {
  const both = { ...legacyModuleValues(undefined), JOB_OUTCOME_REVIEW: true, PAST_MEETING_RECOVERY: true };
  const snapshot = async () => ({
    state: (await pool!.query('SELECT * FROM installation_module_state ORDER BY module_key')).rows,
    audit: (await pool!.query('SELECT * FROM operator_audit_events ORDER BY id')).rows,
  });

  it.each(['PAST_MEETING_RECOVERY', 'JOB_OUTCOME_REVIEW'])(
    'refuses missing, contradictory and duplicate history for %s without reseeding', async key => {
      for (const damage of [
        'DELETE FROM operator_audit_events WHERE module_key=$1',
        'DELETE FROM installation_module_state WHERE module_key=$1',
        'WITH lost AS (DELETE FROM operator_audit_events WHERE module_key=$1) DELETE FROM installation_module_state WHERE module_key=$1',
        `UPDATE operator_audit_events SET new_value=jsonb_set(new_value,'{enabled}','false') WHERE module_key=$1`,
        `UPDATE installation_module_state SET version=2 WHERE module_key=$1`,
        `INSERT INTO operator_audit_events(actor_kind,event_type,module_key,new_value)
           SELECT actor_kind,event_type,module_key,new_value FROM operator_audit_events WHERE module_key=$1`,
      ]) {
        await reset();
        await takeOverInstallationModules(pool!, both);
        await pool!.query(damage, [key]);
        const before = await snapshot();
        await expect(assertCoreBridgeReady(pool!, true), damage).rejects.toThrow(/controlled recovery/);
        expect(await snapshot()).toEqual(before);
      }
    },
  );

  it('refuses unknown state or audit keys before serving requests', async () => {
    await reset();
    await takeOverInstallationModules(pool!, both);
    await pool!.query(`INSERT INTO installation_module_state (module_key,enabled,source)
      VALUES ('UNKNOWN_KEY',false,'ENV_TAKEOVER')`);
    await expect(assertCoreBridgeReady(pool!, true)).rejects.toThrow(/controlled recovery/);
    await pool!.query("DELETE FROM installation_module_state WHERE module_key='UNKNOWN_KEY'");
    await pool!.query(`INSERT INTO operator_audit_events(actor_kind,event_type,module_key,new_value)
      VALUES ('SYSTEM','MODULE_STATE_TAKEN_OVER','UNKNOWN_KEY','{"enabled":false,"source":"ENV_TAKEOVER"}')`);
    await expect(assertCoreBridgeReady(pool!, true)).rejects.toThrow(/controlled recovery/);
  });

  it('never infers fresh provisioning from absence and accepts intact initialization evidence', async () => {
    await reset();
    await expect(assertCoreBridgeReady(pool!, true)).rejects.toThrow(/controlled recovery/);
    expect(await snapshot()).toEqual({ state: [], audit: [] });
    await takeOverInstallationModules(pool!, both);
    await pool!.query(`UPDATE installation_module_state SET source='FRESH_INSTALL' WHERE enabled`);
    await pool!.query(`UPDATE operator_audit_events SET event_type='MODULE_STATE_INITIALIZED',
      new_value='{"enabled":true,"source":"FRESH_INSTALL"}' WHERE (new_value->>'enabled')::boolean`);
    const before = await snapshot();
    await expect(assertCoreBridgeReady(pool!, false)).rejects.toThrow(/prerequisites/);
    await assertCoreBridgeReady(pool!, true);
    await assertCoreBridgeReady(pool!, true);
    expect(await snapshot()).toEqual(before);
  });
});

describe.skipIf(!databaseUrl)('MOD-011 first installation', () => {
  it('initializes Core only in explicit provisioning and never reseeds an upgrade or restore', async () => {
    const fresh = 'fresh_' + randomUUID().replaceAll('-', '');
    await admin!.query('CREATE SCHEMA ' + fresh);
    const url = new URL(databaseUrl!);
    url.searchParams.set('options', '-c search_path=' + fresh + ',public');
    const target = new Pool({ connectionString: url.href });
    const migrate = (...args: string[]) => promisify(execFile)(process.execPath, ['dist/db/migrate.js', ...args], {
      env: {
        PATH: process.env.PATH, DATABASE_URL: url.href, NODE_ENV: 'test',
        PAST_MEETING_RECOVERY_ENABLED: 'false', JOB_OUTCOME_REVIEW_ENABLED: 'false',
        OVERVIEW_DASHBOARD_ENABLED: 'true', MESSAGING_ENABLED: 'false',
      },
    });
    try {
      // An interrupted setup with an empty ledger is still an existing installation.
      await target.query('CREATE TABLE schema_migrations (version text PRIMARY KEY)');
      await expect(migrate('--fresh-install')).rejects.toThrow(/FRESH_INSTALL_REQUIRES_NEW_SCHEMA/);
      expect((await target.query('SELECT * FROM schema_migrations')).rows).toEqual([]);
      await target.query('DROP TABLE schema_migrations');
      await migrate('--fresh-install');
      await assertCoreBridgeReady(target, true);
      const snapshot = async () => ({
        state: (await target.query('SELECT module_key,enabled,version,source FROM installation_module_state ORDER BY module_key')).rows,
        events: (await target.query('SELECT * FROM operator_audit_events ORDER BY id')).rows,
      });
      const before = await snapshot();
      expect(before.state).toEqual([
        { module_key: 'JOB_OUTCOME_REVIEW', enabled: true, version: 1, source: 'FRESH_INSTALL' },
        { module_key: 'MESSAGING', enabled: false, version: 1, source: 'ENV_TAKEOVER' },
        { module_key: 'OVERVIEW', enabled: true, version: 1, source: 'ENV_TAKEOVER' },
        { module_key: 'PAST_MEETING_RECOVERY', enabled: true, version: 1, source: 'FRESH_INSTALL' },
      ]);
      expect(before.events).toHaveLength(4);
      await migrate();
      await expect(migrate('--fresh-install')).rejects.toThrow(/FRESH_INSTALL_REQUIRES_NEW_SCHEMA/);
      expect(await snapshot()).toEqual(before);
      await target.query('DELETE FROM operator_audit_events; DELETE FROM installation_module_state');
      await migrate();
      await expect(migrate('--fresh-install')).rejects.toThrow(/FRESH_INSTALL_REQUIRES_NEW_SCHEMA/);
      await expect(assertCoreBridgeReady(target, true)).rejects.toThrow(/controlled recovery/);
      expect(await snapshot()).toEqual({ state: [], events: [] });
    } finally {
      await target.end();
      await admin!.query('DROP SCHEMA ' + fresh + ' CASCADE');
    }
  }, 60000);
});
