import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations, type MigrationStore } from '../src/db/migrate-runner.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function createMigrationsDirectory(files: Record<string, string>) {
  const directory = await mkdtemp(path.join(tmpdir(), 'servora-med-migrations-'));
  temporaryDirectories.push(directory);
  await Promise.all(
    Object.entries(files).map(([name, sql]) => writeFile(path.join(directory, name), sql, 'utf8')),
  );
  return directory;
}

class MemoryMigrationStore implements MigrationStore {
  initialized = false;
  appliedVersions: string[];
  applications: Array<{ version: string; sql: string }> = [];

  constructor(appliedVersions: string[] = []) {
    this.appliedVersions = appliedVersions;
  }

  async initialize() {
    this.initialized = true;
  }

  async getAppliedVersions() {
    return this.appliedVersions;
  }

  async applyMigration(version: string, sql: string) {
    this.applications.push({ version, sql });
    this.appliedVersions.push(version);
  }
}

describe('runMigrations', () => {
  it('ships the complete ordered migration set through operational-note storage', async () => {
    const migrationsDirectory = fileURLToPath(
      new URL('../src/db/migrations', import.meta.url),
    );

    const files = await readdir(migrationsDirectory);
    const migrations = files
      .filter((file) => file.endsWith('.sql'))
      .sort()
      .map((name) => ({ name }));
    const expectedSchemaVersion = migrations.length;

    expect(migrations.map((migration) => migration.name)).toEqual([
      '001_auth_foundation.sql',
      '002_delivery_tracer.sql',
      '003_people.sql',
      '004_crm_contacts.sql',
      '005_product_catalog.sql',
      '006_jobcard_workspace.sql',
      '007_sales_meeting.sql',
      '008_meeting_approval_withdrawal.sql',
      '009_job_acceptance_and_scheduling.sql',
      '010_entity_delete_audit.sql',
      '011_create_realtime_events.sql',
      '012_create_in_app_notifications.sql',
      '013_create_job_action_locations.sql',
      '014_create_web_push.sql',
      '015_job_card_engagement_kind.sql',
      '016_google_reverse_geocoding.sql',
      '017_calendar.sql',
      '018_messaging.sql',
      '019_job_card_operational_note_context.sql',
      '020_job_card_transition_note_contexts.sql',
      '021_job_card_note_added_notification_kind.sql',
      '022_job_card_follow_up_links.sql',
      '023_staff_confidential_notes.sql',
      '024_job_card_notes_invoice_number.sql',
      '025_messaging_context_ready.sql',
      '026_messaging_participant_lifecycle.sql',
      '027_follow_up_proposals.sql',
      '028_notification_center_dismissal.sql',
      '029_messaging_conversation_archive.sql',
      '030_backup_domain_foundation.sql',
      '031_backup_engine_failure_taxonomy_and_dump_version.sql',
      '032_backup_r2_failure_taxonomy.sql',
      '033_backup_worker_runtime.sql',
      '034_demo_data_foundation.sql',
      '035_demo_data_purge_foundation.sql',
      '036_job_card_invalidated.sql',
      '037_staff_offboarding_audit.sql',
      '038_demo_dataset_audit_types.sql',
      '039_contact_deleted_audit.sql',
      '040_demo_lifecycle_simplification.sql',
      '041_user_lifecycle_reconciliation.sql',
      '042_unsuccessful_visit_reason.sql',
      '043_job_card_schedule_and_assignment_history.sql',
      '044_job_card_accountability_facts.sql',
      '045_calendar_request_hash.sql',
      '046_notification_state_realtime.sql',
      '047_job_card_overdue_incidents.sql',
      '048_overdue_episode_activation_legacy_first.sql',
      '049_job_card_lifecycle_intents.sql',
      '050_overdue_incident_scanner_source.sql',
      '051_weekly_report_foundation.sql',
      '052_weekly_report_recurrence.sql',
      '053_overdue_submission_reminders.sql',
      '054_job_action_locations_submit_approval.sql',
      '055_job_submit_location_comparison.sql',
      '056_meeting_met_contact.sql',
      '057_sale_from_visit.sql',
      '058_sale_integer_quantity.sql', '059_crm_duplicate_read_indexes.sql', '060_crm_duplicate_review_decisions.sql', '061_weekly_report_removal.sql', '062_follow_up_cycle_end_reason.sql', '063_job_card_early_start_authorizations.sql', '064_job_card_change_requests.sql', '065_job_card_assignment_offers.sql', '066_overdue_correction_deadline_and_extension.sql', '067_overdue_delivery_identity_per_incident.sql', '068_weekly_report_workweek.sql', '069_lateness_alerts_and_quiet_hours.sql', '070_overdue_incident_invalidation_closure.sql', '071_sale_standalone_and_delivery_link.sql', '072_sale_submit_without_start.sql', '073_assignment_offer_time_proposal.sql', '074_installation_operator_and_module_state.sql', '075_installation_module_registry_widening.sql', '076_assignment_offer_suggested_solution.sql', '077_change_request_acknowledged_only.sql', '078_sale_delivery_attempt_foundation.sql', '079_sale_delivery_attempts_writer.sql', '080_demo_data_retirement.sql', '081_user_avatars.sql', '082_past_meeting_recovery.sql', '083_outcome_review.sql', '084_outcome_review_continuity.sql', '085_outcome_withdrawal_review.sql', '086_outcome_followup_withdrawal.sql', '087_eng_meeting_history.sql', '088_eng_declaration_guard.sql', '089_callback_source_evidence.sql', '090_eng_visit_ledger.sql',
    ]);
    expect(migrations.at(-1)?.name).toBe('090_eng_visit_ledger.sql');
    expect(expectedSchemaVersion).toBe(90);
  });

  it('applies pending SQL files in lexical order and skips applied versions', async () => {
    const directory = await createMigrationsDirectory({
      '003_third.sql': 'SELECT 3;',
      '001_first.sql': 'SELECT 1;',
      '002_second.sql': 'SELECT 2;',
      'README.md': 'not a migration',
    });
    const store = new MemoryMigrationStore(['002_second']);

    const result = await runMigrations({ migrationsDirectory: directory, store });

    expect(store.initialized).toBe(true);
    expect(store.applications).toEqual([
      { version: '001_first', sql: 'SELECT 1;' },
      { version: '003_third', sql: 'SELECT 3;' },
    ]);
    expect(result).toEqual({ appliedVersions: ['001_first', '003_third'] });
  });

  it('accepts an empty migration directory', async () => {
    const directory = await createMigrationsDirectory({});
    const store = new MemoryMigrationStore();

    await expect(runMigrations({ migrationsDirectory: directory, store })).resolves.toEqual({
      appliedVersions: [],
    });
  });
});

describe('PostgresMigrationStore', () => {
  it('applies one migration in a transaction and releases the client', async () => {
    const calls: Array<{ sql: string; values?: unknown[] }> = [];
    let released = false;
    const client = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values });
        return { rows: [] };
      },
      release() {
        released = true;
      },
    };
    const pool = {
      async query() {
        return { rows: [] };
      },
      async connect() {
        return client;
      },
    };
    const store = new PostgresMigrationStore(pool);

    await store.applyMigration('001_auth', 'CREATE TABLE users (id uuid);');

    expect(calls).toEqual([
      { sql: 'BEGIN', values: undefined },
      { sql: 'CREATE TABLE users (id uuid);', values: undefined },
      {
        sql: 'INSERT INTO schema_migrations (version) VALUES ($1)',
        values: ['001_auth'],
      },
      { sql: 'COMMIT', values: undefined },
    ]);
    expect(released).toBe(true);
  });

  it('rolls back and releases the client when migration SQL fails', async () => {
    const calls: string[] = [];
    let released = false;
    const client = {
      async query(sql: string) {
        calls.push(sql);
        if (sql === 'BROKEN SQL') {
          throw new Error('migration failed');
        }
        return { rows: [] };
      },
      release() {
        released = true;
      },
    };
    const pool = {
      async query() {
        return { rows: [] };
      },
      async connect() {
        return client;
      },
    };
    const store = new PostgresMigrationStore(pool);

    await expect(store.applyMigration('001_broken', 'BROKEN SQL')).rejects.toThrow(
      'migration failed',
    );

    expect(calls).toEqual(['BEGIN', 'BROKEN SQL', 'ROLLBACK']);
    expect(released).toBe(true);
  });
});
