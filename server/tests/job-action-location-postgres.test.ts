import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { addRealtimeDeliveryLinkColumn } from './support/realtime-delivery-link-column.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrations = [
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
  '024_job_card_notes_invoice_number.sql',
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
  '042_unsuccessful_visit_reason.sql',
  '043_job_card_schedule_and_assignment_history.sql',
  '044_job_card_accountability_facts.sql',
  '047_job_card_overdue_incidents.sql',
  '048_overdue_episode_activation_legacy_first.sql',
  '049_job_card_lifecycle_intents.sql',
  '050_overdue_incident_scanner_source.sql',
  '053_overdue_submission_reminders.sql',
  '054_job_action_locations_submit_approval.sql',
  '055_job_submit_location_comparison.sql', '056_meeting_met_contact.sql', '057_sale_from_visit.sql', '058_sale_integer_quantity.sql', '059_crm_duplicate_read_indexes.sql', '060_crm_duplicate_review_decisions.sql', '062_follow_up_cycle_end_reason.sql', '063_job_card_early_start_authorizations.sql', '064_job_card_change_requests.sql', '065_job_card_assignment_offers.sql', '066_overdue_correction_deadline_and_extension.sql', '071_sale_standalone_and_delivery_link.sql', '072_sale_submit_without_start.sql', '073_assignment_offer_time_proposal.sql', '076_assignment_offer_suggested_solution.sql', '077_change_request_acknowledged_only.sql', '078_sale_delivery_attempt_foundation.sql', '079_sale_delivery_attempts_writer.sql', '080_demo_data_retirement.sql', '081_user_avatars.sql', '082_past_meeting_recovery.sql',
] as const;

async function applyMigrations(pool: Pool) {
  for (const migration of migrations) {
    const path = fileURLToPath(
      new URL(`../src/db/migrations/${migration}`, import.meta.url),
    );
    await pool.query(await readFile(path, 'utf8'));
  }
  await addRealtimeDeliveryLinkColumn(pool);
}

async function withMigratedDatabase(run: (pool: Pool) => Promise<void>) {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `job_action_locations_${randomUUID().replaceAll('-', '')}`;
  let pool: Pool | null = null;

  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    await applyMigrations(pool);
    await run(pool);
  } finally {
    await pool?.end();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  }
}

async function createOrganization(pool: Pool, name = 'Location test') {
  return (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name) VALUES ($1) RETURNING id`,
    [name],
  )).rows[0]!.id;
}

async function createUser(pool: Pool, organizationId: string, role = 'STAFF') {
  return (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, 'Field Staff', $2, 'unused-test-hash', $3)
     RETURNING id`,
    [organizationId, `${randomUUID()}@test.local`, role],
  )).rows[0]!.id;
}

async function createStartedJob(
  pool: Pool,
  organizationId: string,
  actorUserId: string,
) {
  const jobCardId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        started_at)
     VALUES ($1, 'GENERAL_TASK', 'IN_PROGRESS', 'Location test job', $2, $2,
             '2026-07-21T12:00:00.000Z')
     RETURNING id`,
    [organizationId, actorUserId],
  )).rows[0]!.id;
  await insertCreationRevision(pool, organizationId, jobCardId, actorUserId);
  return jobCardId;
}

async function createAcceptedJob(
  pool: Pool,
  organizationId: string,
  actorUserId: string,
) {
  const jobCardId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        accepted_at, accepted_by)
     VALUES ($1, 'GENERAL_TASK', 'ACCEPTED', 'Location start integration',
             $2, $2, '2026-07-21T11:55:00.000Z', $2)
     RETURNING id`,
    [organizationId, actorUserId],
  )).rows[0]!.id;
  await insertCreationRevision(pool, organizationId, jobCardId, actorUserId);
  return jobCardId;
}

async function insertCreationRevision(
  pool: Pool,
  organizationId: string,
  jobCardId: string,
  createdBy: string,
) {
  await pool.query(
    `INSERT INTO job_card_schedule_revisions
       (organization_id, job_card_id, revision_no, organization_timezone, source, created_by)
     VALUES ($1, $2, 1, 'Europe/Istanbul', 'CREATE', $3)`,
    [organizationId, jobCardId, createdBy],
  );
}

async function createActivity(
  pool: Pool,
  organizationId: string,
  jobCardId: string,
  actorUserId: string,
  eventType = 'JOB_STARTED',
) {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [organizationId, jobCardId, actorUserId, eventType],
  )).rows[0]!.id;
}

describe.skipIf(!databaseUrl)('013 job action locations PostgreSQL migration', () => {
  it('atomically starts, stores location, emits realtime, and replays without geocoding', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createAcceptedJob(pool, organizationId, actorUserId);
      let reverseCalls = 0;
      const service = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-21T12:00:00.000Z'),
        undefined,
        {
          enabled: true,
          reverseGeocoder: {
            reverse: async () => {
              reverseCalls += 1;
              return {
                neighborhood: 'Kızılay', district: 'Çankaya', city: 'Ankara',
                approximateLabel: 'Kızılay, Çankaya / Ankara',
              };
            },
          },
        },
      );
      const actor = { id: actorUserId, organizationId, role: 'STAFF' as const };
      const request = {
        clientActionId: randomUUID(),
        expectedVersion: 1,
        locationCapture: {
          outcome: 'captured' as const,
          latitude: 39.92077,
          longitude: 32.85411,
          accuracyMeters: 24,
          capturedAt: '2026-07-21T11:59:58.000Z',
        },
      };

      const first = await service.start(actor, jobCardId, request);
      const replay = await service.start(actor, jobCardId, request);

      expect(replay).toEqual(first);
      expect(reverseCalls).toBe(1);
      const persisted = await pool.query<{
        status: string;
        version: number;
        activityCount: number;
        locationCount: number;
        realtimeCount: number;
        actionCount: number;
        approximateLabel: string;
      }>(
        `SELECT j.status, j.version,
           (SELECT COUNT(*)::int FROM job_card_activity_logs a
             WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id
               AND a.event_type = 'JOB_STARTED') AS "activityCount",
           (SELECT COUNT(*)::int FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "locationCount",
           (SELECT COUNT(*)::int FROM realtime_events r
             WHERE r.organization_id = j.organization_id AND r.entity_id = j.id
               AND r.event_type = 'job.started') AS "realtimeCount",
           (SELECT COUNT(*)::int FROM processed_actions p
             WHERE p.organization_id = j.organization_id AND p.user_id = $3
               AND p.client_action_id = $2) AS "actionCount",
           (SELECT l.approximate_label FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "approximateLabel"
         FROM job_cards j WHERE j.organization_id = $1 AND j.id = $4`,
        [organizationId, request.clientActionId, actorUserId, jobCardId],
      );
      expect(persisted.rows[0]).toEqual({
        status: 'IN_PROGRESS', version: 2, activityCount: 1, locationCount: 1,
        realtimeCount: 1, actionCount: 1,
        approximateLabel: 'Kızılay, Çankaya / Ankara',
      });
      const history = await service.listActivity(actor, jobCardId, { limit: 50, offset: 0 });
      expect(history.items[0]?.details).toMatchObject({
        kind: 'STATUS_TRANSITION',
        startLocation: {
          outcome: 'CAPTURED',
          approximateLabel: 'Kızılay, Çankaya / Ankara',
          accuracyMeters: 24,
          capturedAt: '2026-07-21T11:59:58.000Z',
          geocodingProvider: 'GOOGLE',
        },
      });
      const provider = await pool.query<{ geocoding_provider: string | null }>(
        `SELECT geocoding_provider FROM job_action_locations
          WHERE organization_id = $1 AND job_card_id = $2`,
        [organizationId, jobCardId],
      );
      expect(provider.rows[0]?.geocoding_provider).toBe('GOOGLE');
      expect(JSON.stringify(history)).not.toMatch(/latitude|longitude|39\.92077|32\.85411/);
    });
  });

  it('atomically starts with an unavailable capture, persists evidence, and replays identically', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createAcceptedJob(pool, organizationId, actorUserId);
      let reverseCalls = 0;
      const service = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-21T12:00:00.000Z'),
        undefined,
        {
          enabled: true,
          reverseGeocoder: {
            reverse: async () => {
              reverseCalls += 1;
              return {
                neighborhood: 'Kızılay', district: 'Çankaya', city: 'Ankara',
                approximateLabel: 'Kızılay, Çankaya / Ankara',
              };
            },
          },
        },
      );
      const actor = { id: actorUserId, organizationId, role: 'STAFF' as const };
      const request = {
        clientActionId: randomUUID(),
        expectedVersion: 1,
        locationCapture: { outcome: 'unavailable' as const, reason: 'PERMISSION_DENIED' as const },
      };

      const first = await service.start(actor, jobCardId, request);
      const replay = await service.start(actor, jobCardId, request);

      // #347: an unavailable capture starts the job and keeps one evidence row.
      expect(replay).toEqual(first);
      expect(reverseCalls).toBe(0);
      expect(first).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
      const persisted = await pool.query<{
        status: string;
        version: number;
        activityCount: number;
        locationCount: number;
        realtimeCount: number;
        actionCount: number;
        captureOutcome: string;
        failureReason: string | null;
        geocodingStatus: string;
      }>(
        `SELECT j.status, j.version,
           (SELECT COUNT(*)::int FROM job_card_activity_logs a
             WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id
               AND a.event_type = 'JOB_STARTED') AS "activityCount",
           (SELECT COUNT(*)::int FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "locationCount",
           (SELECT COUNT(*)::int FROM realtime_events r
             WHERE r.organization_id = j.organization_id AND r.entity_id = j.id
               AND r.event_type = 'job.started') AS "realtimeCount",
           (SELECT COUNT(*)::int FROM processed_actions p
             WHERE p.organization_id = j.organization_id AND p.user_id = $3
               AND p.client_action_id = $2) AS "actionCount",
           (SELECT l.capture_outcome FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "captureOutcome",
           (SELECT l.failure_reason FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "failureReason",
           (SELECT l.geocoding_status FROM job_action_locations l
             WHERE l.organization_id = j.organization_id AND l.job_card_id = j.id) AS "geocodingStatus"
         FROM job_cards j WHERE j.organization_id = $1 AND j.id = $4`,
        [organizationId, request.clientActionId, actorUserId, jobCardId],
      );
      expect(persisted.rows[0]).toEqual({
        status: 'IN_PROGRESS', version: 2, activityCount: 1, locationCount: 1,
        realtimeCount: 1, actionCount: 1,
        captureOutcome: 'UNAVAILABLE', failureReason: 'PERMISSION_DENIED',
        geocodingStatus: 'NOT_REQUESTED',
      });
      const history = await service.listActivity(actor, jobCardId, { limit: 50, offset: 0 });
      expect(history.items[0]?.details).toMatchObject({
        kind: 'STATUS_TRANSITION',
        startLocation: { outcome: 'UNAVAILABLE', reason: 'PERMISSION_DENIED' },
      });
      expect(JSON.stringify(history)).not.toMatch(/latitude|longitude|39\.92077|32\.85411/);
    });
  });

  it('stores a captured location for its JOB_STARTED activity', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
      );

      const capturedAt = new Date('2026-07-21T12:00:00.000Z');
      const inserted = await pool.query<{
        activityId: string;
        latitude: string;
        longitude: string;
        accuracyMeters: string;
        capturedAt: Date;
      }>(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'CAPTURED',
                 39.920770, 32.854110, 32.500, $5, 'NOT_REQUESTED')
         RETURNING activity_id AS "activityId", latitude::text AS latitude,
                   longitude::text AS longitude,
                   accuracy_meters::text AS "accuracyMeters",
                   captured_at AS "capturedAt"`,
        [organizationId, jobCardId, activityId, actorUserId, capturedAt],
      );

      expect(inserted.rows[0]).toEqual({
        activityId,
        latitude: '39.920770',
        longitude: '32.854110',
        accuracyMeters: '32.500',
        capturedAt,
      });
    });
  });

  it('enforces the captured and unavailable field sets', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activities = await Promise.all(Array.from({ length: 4 }, () =>
        createActivity(pool, organizationId, jobCardId, actorUserId)));

      const insert = (activityId: string, values: string) => pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, latitude, longitude,
            accuracy_meters, captured_at, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', ${values})`,
        [organizationId, jobCardId, activityId, actorUserId],
      );

      await expect(insert(
        activities[0]!,
        `'CAPTURED', NULL, NULL, 32.854110, 32.500,
         '2026-07-21T12:00:00.000Z', 'NOT_REQUESTED'`,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(insert(
        activities[1]!,
        `'CAPTURED', 'UNKNOWN', 39.920770, 32.854110, 32.500,
         '2026-07-21T12:00:00.000Z', 'NOT_REQUESTED'`,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(insert(
        activities[2]!,
        `'UNAVAILABLE', NULL, NULL, NULL, NULL, NULL, 'NOT_REQUESTED'`,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(insert(
        activities[3]!,
        `'UNAVAILABLE', 'TIMEOUT', 39.920770, 32.854110, 32.500,
         NULL, 'NOT_REQUESTED'`,
      )).rejects.toMatchObject({ code: '23514' });
    });
  });

  it('rejects a location actor that does not own the linked activity', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const activityActorId = await createUser(pool, organizationId);
      const otherActorId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, activityActorId);
      const activityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        activityActorId,
      );

      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, activityId, otherActorId],
      )).rejects.toMatchObject({ code: '23503' });
    });
  });

  it('allows only one location outcome for a start activity', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
      );
      const insert = () => pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, activityId, actorUserId],
      );

      await insert();
      await expect(insert()).rejects.toMatchObject({ code: '23505' });
    });
  });

  it('enforces the action vocabulary and captured numeric bounds', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activities = await Promise.all([
        createActivity(pool, organizationId, jobCardId, actorUserId),
        createActivity(pool, organizationId, jobCardId, actorUserId),
        createActivity(pool, organizationId, jobCardId, actorUserId),
        createActivity(pool, organizationId, jobCardId, actorUserId),
        createActivity(pool, organizationId, jobCardId, actorUserId),
      ]);
      const acceptedActivityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
        'JOB_ACCEPTED',
      );

      const captured = (
        activityId: string,
        latitude: number,
        longitude: number,
        accuracyMeters: number,
        geocodingStatus = 'NOT_REQUESTED',
      ) => pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'CAPTURED', $5, $6, $7,
                 '2026-07-21T12:00:00.000Z', $8)`,
        [
          organizationId,
          jobCardId,
          activityId,
          actorUserId,
          latitude,
          longitude,
          accuracyMeters,
          geocodingStatus,
        ],
      );

      await expect(captured(
        activities[0]!,
        90.000001,
        32.854110,
        32.5,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(captured(
        activities[1]!,
        39.920770,
        -180.000001,
        32.5,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(captured(
        activities[2]!,
        39.920770,
        32.854110,
        0,
      )).rejects.toMatchObject({ code: '23514' });
      await expect(captured(
        activities[3]!,
        39.920770,
        32.854110,
        32.5,
        'UNKNOWN',
      )).rejects.toMatchObject({ code: '23514' });
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'NETWORK_ERROR',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, activities[4], actorUserId],
      )).rejects.toMatchObject({ code: '23514' });
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_ACCEPTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, acceptedActivityId, actorUserId],
      )).rejects.toMatchObject({ code: '23514' });
    });
  });

  it('keeps derived address fields consistent with geocoding status', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activities = await Promise.all(Array.from({ length: 3 }, () =>
        createActivity(pool, organizationId, jobCardId, actorUserId)));

      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status, approximate_label)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED', 'Unexpected address')`,
        [organizationId, jobCardId, activities[0], actorUserId],
      )).rejects.toMatchObject({ code: '23514' });
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status, city)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'CAPTURED', 39.920770,
                 32.854110, 32.500, '2026-07-21T12:00:00.000Z', 'FAILED',
                 'Ankara')`,
        [organizationId, jobCardId, activities[1], actorUserId],
      )).rejects.toMatchObject({ code: '23514' });
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'CAPTURED', 39.920770,
                 32.854110, 32.500, '2026-07-21T12:00:00.000Z', 'RESOLVED')`,
        [organizationId, jobCardId, activities[2], actorUserId],
      )).rejects.toMatchObject({ code: '23514' });
    });
  });

  it('rejects cross-organization, wrong-job, and non-start activity links', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationOne = await createOrganization(pool, 'Location one');
      const organizationTwo = await createOrganization(pool, 'Location two');
      const actorOne = await createUser(pool, organizationOne);
      const actorTwo = await createUser(pool, organizationTwo);
      const jobOne = await createStartedJob(pool, organizationOne, actorOne);
      const otherJob = await createStartedJob(pool, organizationOne, actorOne);
      const activityOne = await createActivity(
        pool,
        organizationOne,
        jobOne,
        actorOne,
      );
      const acceptedActivity = await createActivity(
        pool,
        organizationOne,
        jobOne,
        actorOne,
        'JOB_ACCEPTED',
      );
      await createStartedJob(pool, organizationTwo, actorTwo);

      const unavailable = (
        organizationId: string,
        jobCardId: string,
        activityId: string,
        actorUserId: string,
        action = 'JOB_STARTED',
      ) => pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, $5, 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, activityId, actorUserId, action],
      );

      await expect(unavailable(
        organizationTwo,
        jobOne,
        activityOne,
        actorTwo,
      )).rejects.toMatchObject({ code: '23503' });
      await expect(unavailable(
        organizationOne,
        otherJob,
        activityOne,
        actorOne,
      )).rejects.toMatchObject({ code: '23503' });
      await expect(unavailable(
        organizationOne,
        jobOne,
        acceptedActivity,
        actorOne,
        'JOB_ACCEPTED',
      )).rejects.toMatchObject({ code: '23514' });
    });
  });

  it('indexes activity uniqueness and authorized JobCard history lookup', async () => {
    await withMigratedDatabase(async (pool) => {
      const indexes = await pool.query<{ indexname: string }>(
        `SELECT indexname
           FROM pg_indexes
          WHERE schemaname = current_schema()
            AND tablename = 'job_action_locations'`,
      );

      expect(indexes.rows.map((row) => row.indexname)).toEqual(
        expect.arrayContaining([
          'job_action_locations_activity_unique',
          'job_action_locations_job_time_idx',
        ]),
      );
    });
  });

  it('appends a captured outcome through the JobCard transaction port', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
      );
      const repository = new PostgresJobCardRepository(pool);
      const capturedAt = new Date('2026-07-21T12:00:00.000Z');

      const result = await repository.executeCriticalAction({
        organizationId,
        userId: actorUserId,
        clientActionId: randomUUID(),
        operationKey: 'JOB_CARD_START',
      }, async (transaction) => {
        const location = await transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId,
          actorUserId,
          action: 'JOB_STARTED',
          capture: {
            outcome: 'CAPTURED',
            latitude: 39.92077,
            longitude: 32.85411,
            accuracyMeters: 32.5,
            capturedAt,
            geocodingStatus: 'RESOLVED',
            geocodingProvider: 'GOOGLE',
            neighborhood: 'Kızılay',
            district: 'Çankaya',
            city: 'Ankara',
            approximateLabel: 'Kızılay Mahallesi, Çankaya / Ankara',
          },
        });
        return { response: location, realtimeEvents: [] };
      });

      expect(result).toMatchObject({
        kind: 'completed',
        response: {
          organizationId,
          jobCardId,
          activityId,
          actorUserId,
          action: 'JOB_STARTED',
          capture: {
            outcome: 'CAPTURED',
            latitude: 39.92077,
            longitude: 32.85411,
            accuracyMeters: 32.5,
            capturedAt,
            geocodingStatus: 'RESOLVED',
            geocodingProvider: 'GOOGLE',
            neighborhood: 'Kızılay',
            district: 'Çankaya',
            city: 'Ankara',
            approximateLabel: 'Kızılay Mahallesi, Çankaya / Ankara',
          },
        },
      });
    });
  });

  it('appends an unavailable outcome through the JobCard transaction port', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
      );
      const repository = new PostgresJobCardRepository(pool);

      const result = await repository.executeCriticalAction({
        organizationId,
        userId: actorUserId,
        clientActionId: randomUUID(),
        operationKey: 'JOB_CARD_START',
      }, async (transaction) => {
        const location = await transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId,
          actorUserId,
          action: 'JOB_STARTED',
          capture: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
        });
        return { response: location, realtimeEvents: [] };
      });

      expect(result).toMatchObject({
        kind: 'completed',
        response: {
          organizationId,
          jobCardId,
          activityId,
          actorUserId,
          action: 'JOB_STARTED',
          capture: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
        },
      });
    });
  });

  it('rolls back the activity, location, and action claim together', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const repository = new PostgresJobCardRepository(pool);
      const clientActionId = randomUUID();

      await expect(repository.executeCriticalAction({
        organizationId,
        userId: actorUserId,
        clientActionId,
        operationKey: 'JOB_CARD_START',
      }, async (transaction) => {
        const activity = await transaction.appendActivity({
          organizationId,
          jobCardId,
          actorId: actorUserId,
          event: 'JOB_STARTED',
          clientActionId,
        });
        await transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId: activity.id,
          actorUserId,
          action: 'JOB_STARTED',
          capture: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
        });
        throw new Error('force location transaction rollback');
      })).rejects.toThrow('force location transaction rollback');

      const persisted = await pool.query<{
        activityCount: number;
        locationCount: number;
        actionCount: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM job_card_activity_logs
             WHERE organization_id = $1 AND job_card_id = $2
               AND client_action_id = $3) AS "activityCount",
           (SELECT COUNT(*)::int FROM job_action_locations
             WHERE organization_id = $1 AND job_card_id = $2) AS "locationCount",
           (SELECT COUNT(*)::int FROM processed_actions
             WHERE organization_id = $1 AND user_id = $4
               AND client_action_id = $3) AS "actionCount"`,
        [organizationId, jobCardId, clientActionId, actorUserId],
      );
      expect(persisted.rows[0]).toEqual({
        activityCount: 0,
        locationCount: 0,
        actionCount: 0,
      });
    });
  });

  it('054 accepts a SUBMIT location for its JOB_SUBMITTED_FOR_APPROVAL activity', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const capturedActivityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
        'JOB_SUBMITTED_FOR_APPROVAL',
      );
      const unavailableActivityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
        'JOB_SUBMITTED_FOR_APPROVAL',
      );

      const capturedAt = new Date('2026-07-21T14:37:00.000Z');
      const captured = await pool.query<{
        action: string;
        latitude: string;
        longitude: string;
        accuracyMeters: string;
        capturedAt: Date;
      }>(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'CAPTURED',
                 39.920770, 32.854110, 18.250, $5, 'NOT_REQUESTED')
         RETURNING action, latitude::text AS latitude,
                   longitude::text AS longitude,
                   accuracy_meters::text AS "accuracyMeters",
                   captured_at AS "capturedAt"`,
        [organizationId, jobCardId, capturedActivityId, actorUserId, capturedAt],
      );
      expect(captured.rows[0]).toEqual({
        action: 'JOB_SUBMITTED_FOR_APPROVAL',
        latitude: '39.920770',
        longitude: '32.854110',
        accuracyMeters: '18.250',
        capturedAt,
      });

      await pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'UNAVAILABLE',
                 'PERMISSION_DENIED', 'NOT_REQUESTED')`,
        [organizationId, jobCardId, unavailableActivityId, actorUserId],
      );
      const unavailable = await pool.query<{ failureReason: string }>(
        `SELECT failure_reason AS "failureReason" FROM job_action_locations
          WHERE activity_id = $1`,
        [unavailableActivityId],
      );
      expect(unavailable.rows[0]).toEqual({ failureReason: 'PERMISSION_DENIED' });
    });
  });

  it('054 still rejects actions outside the START/SUBMIT vocabulary', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const approvedActivityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
        'JOB_APPROVED',
      );
      const startedActivityId = await createActivity(
        pool,
        organizationId,
        jobCardId,
        actorUserId,
      );

      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_APPROVED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, approvedActivityId, actorUserId],
      )).rejects.toMatchObject({ code: '23514' });

      // Legacy START evidence keeps working after the widened constraint.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED')`,
        [organizationId, jobCardId, startedActivityId, actorUserId],
      )).resolves.toBeDefined();
    });
  });

  it('055 persists comparison evidence with reference, distance, and outcome', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const startActivityId = await createActivity(pool, organizationId, jobCardId, actorUserId);
      const submitActivityId = await createActivity(
        pool, organizationId, jobCardId, actorUserId, 'JOB_SUBMITTED_FOR_APPROVAL',
      );
      const repository = new PostgresJobCardRepository(pool);

      await repository.executeTransaction(async (transaction) => {
        await transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId: startActivityId,
          actorUserId,
          action: 'JOB_STARTED',
          capture: {
            outcome: 'CAPTURED', latitude: 39.92077, longitude: 32.85411,
            accuracyMeters: 18, capturedAt: new Date('2026-07-21T11:15:00.000Z'),
            geocodingStatus: 'NOT_REQUESTED', geocodingProvider: null,
            neighborhood: null, district: null, city: null, approximateLabel: null,
          },
        });
        await transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId: submitActivityId,
          actorUserId,
          action: 'JOB_SUBMITTED_FOR_APPROVAL',
          capture: {
            outcome: 'CAPTURED', latitude: 40.99025, longitude: 29.02702,
            accuracyMeters: 22, capturedAt: new Date('2026-07-21T12:05:00.000Z'),
            geocodingStatus: 'NOT_REQUESTED', geocodingProvider: null,
            neighborhood: null, district: null, city: null, approximateLabel: null,
          },
          comparison: {
            referenceActivityId: startActivityId,
            distanceMeters: 349512.25,
            outcome: 'DIFFERENT',
          },
        });
      });

      const persisted = await pool.query<{
        referenceActivityId: string | null;
        distanceMeters: string | null;
        outcome: string | null;
      }>(
        `SELECT reference_activity_id AS "referenceActivityId",
                distance_meters::text AS "distanceMeters",
                comparison_outcome AS "outcome"
         FROM job_action_locations WHERE activity_id = $1`,
        [submitActivityId],
      );
      expect(persisted.rows[0]).toEqual({
        referenceActivityId: startActivityId,
        distanceMeters: '349512.250',
        outcome: 'DIFFERENT',
      });

      // The canonical START reference resolves through the repository port.
      await repository.executeTransaction(async (transaction) => {
        const reference = await transaction.findStartActionLocationForComparison(
          organizationId, jobCardId,
        );
        expect(reference).toMatchObject({
          activityId: startActivityId,
          latitude: 39.92077,
          longitude: 32.85411,
          accuracyMeters: 18,
        });
      });

      // Legacy rows without comparison stay valid beside classified rows.
      const legacy = await pool.query<{ outcome: string | null }>(
        `SELECT comparison_outcome AS "outcome" FROM job_action_locations
         WHERE activity_id = $1`,
        [startActivityId],
      );
      expect(legacy.rows[0]).toEqual({ outcome: null });
    });
  });

  it('055 rejects incoherent comparison evidence', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const activityId = await createActivity(
        pool, organizationId, jobCardId, actorUserId, 'JOB_SUBMITTED_FOR_APPROVAL',
      );
      const startActivityId = await createActivity(pool, organizationId, jobCardId, actorUserId);
      const base = [organizationId, jobCardId, activityId, actorUserId];

      // Outcome without a reference.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status, comparison_outcome)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'UNAVAILABLE',
                 'TIMEOUT', 'NOT_REQUESTED', 'UNRELIABLE')`,
        base,
      )).rejects.toMatchObject({ code: '23514' });

      // Comparison on a START row.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status,
            reference_activity_id, distance_meters, comparison_outcome)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'UNAVAILABLE', 'TIMEOUT',
                 'NOT_REQUESTED', $3, 10.5, 'MATCH')`,
        [organizationId, jobCardId, startActivityId, actorUserId],
      )).rejects.toMatchObject({ code: '23514' });

      // Negative distance.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status,
            reference_activity_id, distance_meters, comparison_outcome)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'UNAVAILABLE',
                 'TIMEOUT', 'NOT_REQUESTED', $3, -1, 'MATCH')`,
        base,
      )).rejects.toMatchObject({ code: '23514' });

      // Outside the outcome vocabulary.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, failure_reason, geocoding_status,
            reference_activity_id, distance_meters, comparison_outcome)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'UNAVAILABLE',
                 'TIMEOUT', 'NOT_REQUESTED', $3, 10.5, 'UNAVAILABLE')`,
        base,
      )).rejects.toMatchObject({ code: '23514' });

      // UNRELIABLE keeps its raw distance: coherent and accepted.
      await expect(pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status, reference_activity_id, distance_meters,
            comparison_outcome)
         VALUES ($1, $2, $3, $4, 'JOB_SUBMITTED_FOR_APPROVAL', 'CAPTURED',
                 39.92077, 32.85411, 250, NOW(), 'NOT_REQUESTED', $3, 12.75,
                 'UNRELIABLE')`,
        base,
      )).resolves.toBeDefined();
    });
  });

  it('055 resolves the earliest START and scopes the reference by org and job', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const otherJobId = await createStartedJob(pool, organizationId, actorUserId);
      const otherOrgId = await createOrganization(pool, 'Other org');
      const otherOrgUserId = await createUser(pool, otherOrgId);
      const otherOrgJobId = await createStartedJob(pool, otherOrgId, otherOrgUserId);
      const firstStartId = await createActivity(pool, organizationId, jobCardId, actorUserId);
      const repository = new PostgresJobCardRepository(pool);

      const insertStart = (jobId: string, activity: string, org = organizationId, actor = actorUserId) => pool.query(
        `INSERT INTO job_action_locations
           (organization_id, job_card_id, activity_id, actor_user_id, action,
            capture_outcome, latitude, longitude, accuracy_meters, captured_at,
            geocoding_status)
         VALUES ($1, $2, $3, $4, 'JOB_STARTED', 'CAPTURED',
                 39.9, 32.8, 18, NOW(), 'NOT_REQUESTED')`,
        [org, jobId, activity, actor],
      );
      await insertStart(jobCardId, firstStartId);
      const secondStartId = await createActivity(pool, organizationId, jobCardId, actorUserId);
      await insertStart(jobCardId, secondStartId);
      const otherActivityId = await createActivity(pool, organizationId, otherJobId, actorUserId);
      await insertStart(otherJobId, otherActivityId);
      const otherOrgActivityId = await createActivity(pool, otherOrgId, otherOrgJobId, otherOrgUserId);
      await insertStart(otherOrgJobId, otherOrgActivityId, otherOrgId, otherOrgUserId);

      await repository.executeTransaction(async (transaction) => {
        // Earliest START wins deterministically.
        const reference = await transaction.findStartActionLocationForComparison(
          organizationId, jobCardId,
        );
        expect(reference?.activityId).toBe(firstStartId);
        // Same org, other job resolves its own reference.
        const other = await transaction.findStartActionLocationForComparison(
          organizationId, otherJobId,
        );
        expect(other?.activityId).toBe(otherActivityId);
        // Cross-organization rows never leak across.
        const foreign = await transaction.findStartActionLocationForComparison(
          organizationId, otherOrgJobId,
        );
        expect(foreign).toBeNull();
      });
    });
  });

  it('054 allows one location per submit activity and rolls back together', async () => {
    await withMigratedDatabase(async (pool) => {
      const organizationId = await createOrganization(pool);
      const actorUserId = await createUser(pool, organizationId);
      const jobCardId = await createStartedJob(pool, organizationId, actorUserId);
      const repository = new PostgresJobCardRepository(pool);
      const clientActionId = randomUUID();

      await expect(repository.executeCriticalAction({
        organizationId,
        userId: actorUserId,
        clientActionId,
        operationKey: 'JOB_CARD_SUBMIT',
      }, async (transaction) => {
        const activity = await transaction.appendActivity({
          organizationId,
          jobCardId,
          actorId: actorUserId,
          event: 'JOB_SUBMITTED_FOR_APPROVAL',
          clientActionId,
        });
        const insert = () => transaction.appendJobActionLocation({
          organizationId,
          jobCardId,
          activityId: activity.id,
          actorUserId,
          action: 'JOB_SUBMITTED_FOR_APPROVAL',
          capture: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
        });
        await insert();
        await expect(insert()).rejects.toMatchObject({ code: '23505' });
        throw new Error('force submit location transaction rollback');
      })).rejects.toThrow('force submit location transaction rollback');

      const persisted = await pool.query<{
        activityCount: number;
        locationCount: number;
      }>(
        `SELECT
           (SELECT COUNT(*)::int FROM job_card_activity_logs
             WHERE organization_id = $1 AND job_card_id = $2
               AND client_action_id = $3) AS "activityCount",
           (SELECT COUNT(*)::int FROM job_action_locations
             WHERE organization_id = $1 AND job_card_id = $2) AS "locationCount"`,
        [organizationId, jobCardId, clientActionId],
      );
      expect(persisted.rows[0]).toEqual({ activityCount: 0, locationCount: 0 });
    });
  });
});
