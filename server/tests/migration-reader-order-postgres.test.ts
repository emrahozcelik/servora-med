import { bindFixture, restoreLogin } from './support/outcome-restore.js';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { compareMigrationState, loadMigrationCatalog, type MigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { assertStartupSchemaCompatible, checkDatabaseSchemaCompatibility } from '../src/db/schema-compatibility.js';
import { createPostgresReadiness } from '../src/modules/health/postgres-readiness.js';
import { validateRestoredDatabase } from '../src/modules/backup/restore/postgres.js';

const base = process.env.TEST_DATABASE_URL;
const loader=base?restoreLogin(base):null;
const url=loader?.url;
const schema = `migration_order_${randomUUID().replaceAll('-', '')}`;
const admin = base ? new Pool({ connectionString: base }) : null;
const pool = url ? new Pool({ connectionString: new URL('/'+schema,url).toString() }) : null;
const release = fileURLToPath(new URL('../../', import.meta.url));
const migrations = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const deployProbe = path.join(release, 'ops/scripts/migration-state.mjs');
let catalog: MigrationCatalog;
let previousRelease: string;

function cli(script: string, args: string[] = []) {
  const databaseUrl = new URL(url!);
  databaseUrl.pathname='/'+schema;
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: databaseUrl.toString(), HEALTH_SCHEMA_VERSION: undefined },
  });
}

async function history() {
  return (await pool!.query('SELECT version, applied_at, xmin::text FROM schema_migrations ORDER BY version ASC')).rows;
}

async function expectIncompatibleReaders(expected: 'BEHIND' | 'AHEAD' | 'DIVERGED' | 'EMPTY', deployStatus: string,
  targetCatalog = catalog, targetRelease = release) {
  const before = await history();
  const applied = await new PostgresMigrationStore(pool!).getAppliedVersions();
  expect(compareMigrationState(targetCatalog, applied).status).toBe(expected);
  expect((await checkDatabaseSchemaCompatibility({ pool: pool!, catalog: targetCatalog })).status).toBe(expected);
  await expect(assertStartupSchemaCompatible({ pool: pool!, catalog: targetCatalog })).rejects.toThrow(expected);
  expect(await createPostgresReadiness(pool!, targetCatalog).check()).toBe('unavailable');
  const startup = cli(path.join(targetRelease, 'server/dist/db/schema-check.js'));
  expect(startup.error).toBeUndefined();
  expect(startup.status).toBe(1);
  expect(startup.stderr).toContain(`Schema check: ${expected}`);
  const deploy = cli(deployProbe, [targetRelease]);
  // The probe returns classification data; its caller enforces the deploy gate.
  expect(deploy.error).toBeUndefined();
  expect(deploy.status).toBe(0);
  expect(deploy.stdout).toContain(`migration_status=${deployStatus}\n`);
  expect(deploy.stdout).toContain('exact_catalog=false\n');
  expect(deploy.stdout + deploy.stderr).not.toContain('postgresql://');
  expect(await history()).toEqual(before);
  return deploy.stdout;
}

beforeAll(async () => {
  if (!pool || !admin) return;
  await loader!.create(admin);
  await admin.query(`CREATE DATABASE ${schema} OWNER ${loader!.role}`);
  catalog = await loadMigrationCatalog(migrations);
  await runMigrations({ migrationsDirectory: migrations, store: new PostgresMigrationStore(pool) });
  // A disposable 055 release catalog models the pre-056 application's guard.
  previousRelease = await mkdtemp(path.join(tmpdir(), 'servora-order-055-'));
  await mkdir(path.join(previousRelease, 'server'), { recursive: true });
  await cp(path.join(release, 'server/dist'), path.join(previousRelease, 'server/dist'), { recursive: true });
  await writeFile(path.join(previousRelease, 'server/package.json'), '{"type":"module"}\n');
  await symlink(path.join(release, 'server/node_modules'), path.join(previousRelease, 'server/node_modules'), 'dir');
  await rm(path.join(previousRelease, 'server/dist/db/migrations/056_meeting_met_contact.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/057_sale_from_visit.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/058_sale_integer_quantity.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/059_crm_duplicate_read_indexes.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/060_crm_duplicate_review_decisions.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/061_weekly_report_removal.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/062_follow_up_cycle_end_reason.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/063_job_card_early_start_authorizations.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/064_job_card_change_requests.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/065_job_card_assignment_offers.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/066_overdue_correction_deadline_and_extension.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/067_overdue_delivery_identity_per_incident.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/068_weekly_report_workweek.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/069_lateness_alerts_and_quiet_hours.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/070_overdue_incident_invalidation_closure.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/071_sale_standalone_and_delivery_link.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/072_sale_submit_without_start.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/073_assignment_offer_time_proposal.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/074_installation_operator_and_module_state.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/075_installation_module_registry_widening.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/076_assignment_offer_suggested_solution.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/077_change_request_acknowledged_only.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/078_sale_delivery_attempt_foundation.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/079_sale_delivery_attempts_writer.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/080_demo_data_retirement.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/081_user_avatars.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/082_past_meeting_recovery.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/083_outcome_review.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/084_outcome_review_continuity.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/085_outcome_withdrawal_review.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/086_outcome_followup_withdrawal.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/087_eng_meeting_history.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/088_eng_declaration_guard.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/089_callback_source_evidence.sql'));
  await rm(path.join(previousRelease, 'server/dist/db/migrations/090_eng_visit_ledger.sql'));
});

beforeEach(async () => {
  if (!pool) return;
  await pool.query('DELETE FROM schema_migrations');
  // Alternate timestamps deliberately interleave adjacent canonical versions.
  await pool.query(`INSERT INTO schema_migrations (version, applied_at)
    SELECT version, TIMESTAMPTZ '2026-07-01 00:00:00+00'
      + ((CASE WHEN ordinal % 2 = 0 THEN 1000 - ordinal ELSE ordinal END) * INTERVAL '1 second')
    FROM unnest($1::text[]) WITH ORDINALITY AS versions(version, ordinal)`,
  [catalog.entries.map((entry) => entry.version)]);
});

afterAll(async () => {
  if (previousRelease) await rm(previousRelease, { recursive: true, force: true });
  await pool?.end();
  if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${schema}`); await loader!.end(admin); await admin.end(); }
});

describe.skipIf(!url)('migration reader ordering — disposable PostgreSQL', () => {
  it('accepts the same complete 060 history despite interleaved timestamps in every reader', async () => {
    const before = await history();
    const applied = await new PostgresMigrationStore(pool!).getAppliedVersions();
    expect(applied).toEqual(catalog.entries.map((entry) => entry.version));
    expect(compareMigrationState(catalog, applied).status).toBe('COMPATIBLE');
    expect((await checkDatabaseSchemaCompatibility({ pool: pool!, catalog })).status).toBe('COMPATIBLE');
    await expect(assertStartupSchemaCompatible({ pool: pool!, catalog })).resolves.toBeUndefined();
    expect(await createPostgresReadiness(pool!, catalog).check()).toBe('ok');
    const restoredUrl = new URL(url!);
    restoredUrl.pathname='/'+schema;
    await expect(validateRestoredDatabase(restoredUrl.toString(), {
      database: { engine: 'postgresql', serverVersion: '17', dumpVersion: 'synthetic',
        dumpToolVersion: '17', schemaVersion: catalog.head!.version },
    }, catalog, await bindFixture(pool!,schema))).resolves.toMatchObject({ schemaVersion: catalog.head!.version });
    const startup = cli(path.join(release, 'server/dist/db/schema-check.js'));
    expect(startup.error).toBeUndefined();
    expect(startup.status).toBe(0);
    expect(startup.stdout).toContain('Schema check: COMPATIBLE');
    const deploy = cli(deployProbe, [release]);
    expect(deploy.error).toBeUndefined();
    expect(deploy.status).toBe(0);
    expect(deploy.stdout).toContain('migration_status=EXACT\n');
    expect(deploy.stdout).toContain('applied_count=90\n');
    expect(deploy.stdout).toContain('pending_count=0\n');
    expect(deploy.stdout).toContain('unexpected_count=0\n');
    expect(await history()).toEqual(before);
  });

  it('reports 089 as BEHIND with only 090 pending despite interleaved timestamps', async () => {
    await pool!.query('DELETE FROM schema_migrations WHERE version = $1', [catalog.head!.version]);
    const output = await expectIncompatibleReaders('BEHIND', 'PREFIX_WITH_PENDING');
    expect(output).toContain('pending_count=1\n');
    expect(output).toContain('pending_versions=090_eng_visit_ledger\n');
    expect(output).toContain('applied_head=089_callback_source_evidence\n');
  });

  it('reports a synthetic future canonical version as AHEAD in all readers', async () => {
    await pool!.query("INSERT INTO schema_migrations (version, applied_at) VALUES ('091_future_feature', '2000-01-01')");
    const output = await expectIncompatibleReaders('AHEAD', 'DATABASE_AHEAD');
    expect(output).toContain('unexpected_versions=091_future_feature\n');
  });

  it('keeps a missing middle migration DIVERGED', async () => {
    await pool!.query('DELETE FROM schema_migrations WHERE version = $1', [catalog.entries[24]!.version]);
    await expectIncompatibleReaders('DIVERGED', 'DIVERGENT');
  });

  it('keeps an alternative branch migration DIVERGED', async () => {
    await pool!.query("UPDATE schema_migrations SET version = '090_alternative_branch' WHERE version = $1", [catalog.head!.version]);
    await expectIncompatibleReaders('DIVERGED', 'DIVERGENT');
  });

  it('rejects duplicate version numbers even when identifiers differ', async () => {
    await pool!.query("INSERT INTO schema_migrations (version) VALUES ('056_alternative_branch')");
    await expectIncompatibleReaders('DIVERGED', 'DUPLICATE_HISTORY');
  });

  it('rejects invalid versions without copying them into deployment output', async () => {
    await pool!.query("INSERT INTO schema_migrations (version) VALUES ('000 invalid version')");
    const output = await expectIncompatibleReaders('DIVERGED', 'DIVERGENT');
    expect(output).not.toContain('000 invalid version');
    expect(output).toContain('INVALID');
  });

  it('keeps empty history incompatible and reports every version pending', async () => {
    await pool!.query('DELETE FROM schema_migrations');
    const output = await expectIncompatibleReaders('EMPTY', 'PREFIX_WITH_PENDING');
    expect(output).toContain('pending_count=90\n');
  });

  it('keeps the pre-056 release catalog AHEAD fail-closed against a 065 database', async () => {
    const previousCatalog = await loadMigrationCatalog(path.join(previousRelease, 'server/dist/db/migrations'));
    expect(previousCatalog.head!.version).toBe('055_job_submit_location_comparison');
    const output = await expectIncompatibleReaders('AHEAD', 'DATABASE_AHEAD', previousCatalog, previousRelease);
    expect(output).toContain('unexpected_versions=056_meeting_met_contact,057_sale_from_visit,058_sale_integer_quantity,059_crm_duplicate_read_indexes,060_crm_duplicate_review_decisions,061_weekly_report_removal,062_follow_up_cycle_end_reason,063_job_card_early_start_authorizations,064_job_card_change_requests,065_job_card_assignment_offers,066_overdue_correction_deadline_and_extension,067_overdue_delivery_identity_per_incident,068_weekly_report_workweek,069_lateness_alerts_and_quiet_hours,070_overdue_incident_invalidation_closure,071_sale_standalone_and_delivery_link,072_sale_submit_without_start,073_assignment_offer_time_proposal,074_installation_operator_and_module_state,075_installation_module_registry_widening,076_assignment_offer_suggested_solution,077_change_request_acknowledged_only,078_sale_delivery_attempt_foundation,079_sale_delivery_attempts_writer,080_demo_data_retirement,081_user_avatars,082_past_meeting_recovery,083_outcome_review,084_outcome_review_continuity,085_outcome_withdrawal_review,086_outcome_followup_withdrawal,087_eng_meeting_history,088_eng_declaration_guard,089_callback_source_evidence,090_eng_visit_ledger\n');
  });
});
