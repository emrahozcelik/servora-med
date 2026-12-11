import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { mapJobCardActivityToRealtime } from '../src/modules/realtime/event-mapper.js';
import {
  InMemoryRealtimeEventBus,
  type RealtimeEventPublisher,
} from '../src/modules/realtime/event-bus.js';
import { PostgresRealtimeEventRepository } from '../src/modules/realtime/repository.js';
import { RealtimeService } from '../src/modules/realtime/service.js';
import type {
  RealtimeEventEnvelope,
  RealtimeEventRecord,
  RealtimeViewer,
} from '../src/modules/realtime/types.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const MIGRATIONS = [
  '001_auth_foundation.sql', '002_delivery_tracer.sql', '003_people.sql',
  '004_crm_contacts.sql', '005_product_catalog.sql', '006_jobcard_workspace.sql',
  '007_sales_meeting.sql', '008_meeting_approval_withdrawal.sql',
  '009_job_acceptance_and_scheduling.sql', '010_entity_delete_audit.sql',
  '011_create_realtime_events.sql', '012_create_in_app_notifications.sql',
  '013_create_job_action_locations.sql', '014_create_web_push.sql',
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
  '043_job_card_schedule_and_assignment_history.sql',
  '044_job_card_accountability_facts.sql',
  '047_job_card_overdue_incidents.sql',
  '048_overdue_episode_activation_legacy_first.sql',
  '049_job_card_lifecycle_intents.sql',
  '050_overdue_incident_scanner_source.sql',
  '051_weekly_report_foundation.sql', '052_weekly_report_recurrence.sql',
  '053_overdue_submission_reminders.sql', '054_job_action_locations_submit_approval.sql',
  '055_job_submit_location_comparison.sql', '056_meeting_met_contact.sql', '057_sale_from_visit.sql', '058_sale_integer_quantity.sql', '059_crm_duplicate_read_indexes.sql', '060_crm_duplicate_review_decisions.sql', '061_weekly_report_removal.sql', '062_follow_up_cycle_end_reason.sql', '063_job_card_early_start_authorizations.sql', '064_job_card_change_requests.sql', '065_job_card_assignment_offers.sql', '066_overdue_correction_deadline_and_extension.sql', '071_sale_standalone_and_delivery_link.sql', '072_sale_submit_without_start.sql',
  '073_assignment_offer_time_proposal.sql', '076_assignment_offer_suggested_solution.sql', '077_change_request_acknowledged_only.sql', '078_sale_delivery_attempt_foundation.sql', '079_sale_delivery_attempts_writer.sql', '080_demo_data_retirement.sql', '081_user_avatars.sql', '082_past_meeting_recovery.sql',

] as const;

type Fixture = {
  pool: Pool;
  organizationId: string;
  managerUserId: string;
  adminUserId: string;
  inactiveManagerUserId: string;
  assignedStaffUserId: string;
  unrelatedStaffUserId: string;
  jobCardId: string;
  jobVersion: number;
};

async function withFixture(run: (fixture: Fixture) => Promise<void>) {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `realtime_jobcard_${randomUUID().replaceAll('-', '')}`;
  let pool: Pool | null = null;
  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    for (const migration of MIGRATIONS) {
      const path = fileURLToPath(
        new URL(`../src/db/migrations/${migration}`, import.meta.url),
      );
      await pool.query(await readFile(path, 'utf8'));
    }

    const organizationId = (await pool.query<{ id: string }>(
      `INSERT INTO organizations (name) VALUES ('Realtime jobcard') RETURNING id`,
    )).rows[0]!.id;
    const managerUserId = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role)
       VALUES ($1, 'Manager', $2, 'unused-test-hash', 'MANAGER') RETURNING id`,
      [organizationId, `${randomUUID()}@test.local`],
    )).rows[0]!.id;
    const adminUserId = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role)
       VALUES ($1, 'Admin', $2, 'unused-test-hash', 'ADMIN') RETURNING id`,
      [organizationId, `${randomUUID()}@test.local`],
    )).rows[0]!.id;
    const inactiveManagerUserId = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role, is_active)
       VALUES ($1, 'Inactive manager', $2, 'unused-test-hash', 'MANAGER', FALSE) RETURNING id`,
      [organizationId, `${randomUUID()}@test.local`],
    )).rows[0]!.id;
    const assignedStaffUserId = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role)
       VALUES ($1, 'Staff', $2, 'unused-test-hash', 'STAFF') RETURNING id`,
      [organizationId, `${randomUUID()}@test.local`],
    )).rows[0]!.id;
    const unrelatedStaffUserId = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role)
       VALUES ($1, 'Other staff', $2, 'unused-test-hash', 'STAFF') RETURNING id`,
      [organizationId, `${randomUUID()}@test.local`],
    )).rows[0]!.id;
    const job = (await pool.query<{ id: string; version: number }>(
      `INSERT INTO job_cards
         (organization_id, type, status, title, assigned_to, created_by,
          accepted_at, accepted_by)
       VALUES ($1, 'GENERAL_TASK', 'ACCEPTED', 'İş kaydı', $2, $2, NOW(), $2)
       RETURNING id, version`,
      [organizationId, assignedStaffUserId],
    )).rows[0]!;
    await pool.query(
      `INSERT INTO job_card_schedule_revisions
         (organization_id, job_card_id, revision_no, organization_timezone, source, created_by)
       VALUES ($1, $2, 1, 'Europe/Istanbul', 'CREATE', $3)`,
      [organizationId, job.id, assignedStaffUserId],
    );

    await run({
      pool,
      organizationId,
      managerUserId,
      adminUserId,
      inactiveManagerUserId,
      assignedStaffUserId,
      unrelatedStaffUserId,
      jobCardId: job.id,
      jobVersion: job.version,
    });
  } finally {
    if (pool) await pool.end();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  }
}

function capturingPublisher() {
  const published: RealtimeEventRecord[] = [];
  const publisher: RealtimeEventPublisher = {
    publish(event) {
      published.push(event);
    },
  };
  return { published, publisher };
}

function viewer(
  organizationId: string,
  userId: string,
  role: RealtimeViewer['role'],
): RealtimeViewer {
  return { organizationId, userId, role };
}

function jobCardActor(
  organizationId: string,
  id: string,
  role: JobCardActor['role'],
): JobCardActor {
  return { organizationId, id, role };
}

describe.skipIf(!databaseUrl)('Realtime JobCard integration (PostgreSQL)', () => {
  it('commits activity and realtime event together', async () => {
    await withFixture(async ({ pool, organizationId, assignedStaffUserId, jobCardId, jobVersion }) => {
      const { published, publisher } = capturingPublisher();
      const service = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-19T14:30:00.000Z'),
        publisher,
      );
      const actor: JobCardActor = { id: assignedStaffUserId, organizationId, role: 'STAFF' };

      await service.start(actor, jobCardId, {
        expectedVersion: jobVersion,
        clientActionId: randomUUID(),
      });

      const activity = await pool.query<{ id: string }>(
        `SELECT id FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_STARTED'`,
        [jobCardId],
      );
      expect(activity.rows).toHaveLength(1);

      const events = await pool.query<{
        id: string; event_type: string; source_activity_id: string; entity_id: string;
      }>(
        `SELECT id, event_type, source_activity_id, entity_id
           FROM realtime_events WHERE entity_id = $1`,
        [jobCardId],
      );
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]).toMatchObject({
        event_type: 'job.started',
        source_activity_id: activity.rows[0]!.id,
        entity_id: jobCardId,
      });

      expect(published).toHaveLength(1);
      expect(published[0]!.sourceActivityId).toBe(activity.rows[0]!.id);
      expect(published[0]!.id).toBe(BigInt(events.rows[0]!.id));
    });
  });

  it('rolls back both rows when event insertion fails', async () => {
    await withFixture(async ({ pool, organizationId, assignedStaffUserId, jobCardId, jobVersion }) => {
      const repository = new PostgresJobCardRepository(pool);
      const actor: JobCardActor = { id: assignedStaffUserId, organizationId, role: 'STAFF' };

      const attempt = repository.executeCriticalAction(
        {
          organizationId, userId: assignedStaffUserId,
          clientActionId: randomUUID(), operationKey: `JOB_START:${jobCardId}`,
        },
        async (tx) => {
          const job = await tx.getJobForUpdate(organizationId, jobCardId);
          const updated = await tx.transitionWithVersion({
            organizationId, jobCardId, expectedVersion: jobVersion,
            command: 'START', status: 'IN_PROGRESS',
            occurredAt: new Date('2026-07-19T14:30:00.000Z'), actorId: actor.id,
          });
          const activity = await tx.appendActivity({
            organizationId, jobCardId, actorId: actor.id, event: 'JOB_STARTED',
            clientActionId: 'rollback-action',
            oldValue: { status: job!.status, version: job!.version },
            newValue: { status: updated!.status, version: updated!.version },
          });
          const mapped = mapJobCardActivityToRealtime({
            activityId: activity.id, organizationId, jobCardId,
            actorUserId: actor.id, event: 'JOB_STARTED', occurredAt: activity.createdAt,
            beforeAssigneeId: null, afterAssigneeId: assignedStaffUserId,
          });
          const first = await tx.appendRealtimeEvent(mapped!);
          await tx.appendRealtimeEvent(mapped!);
          return { response: null, realtimeEvents: [first] };
        },
      );

      await expect(attempt).rejects.toMatchObject({ code: '23505' });

      const job = await pool.query<{ status: string; version: number }>(
        'SELECT status, version FROM job_cards WHERE id = $1',
        [jobCardId],
      );
      expect(job.rows[0]).toMatchObject({ status: 'ACCEPTED', version: jobVersion });

      const activityCount = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM job_card_activity_logs WHERE job_card_id = $1`,
        [jobCardId],
      );
      expect(activityCount.rows[0]!.count).toBe(0);

      const eventCount = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM realtime_events WHERE entity_id = $1`,
        [jobCardId],
      );
      expect(eventCount.rows[0]!.count).toBe(0);
    });
  });

  it('does not create a second event on idempotent replay', async () => {
    await withFixture(async ({ pool, organizationId, assignedStaffUserId, jobCardId, jobVersion }) => {
      const { published, publisher } = capturingPublisher();
      const service = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-19T14:30:00.000Z'),
        publisher,
      );
      const actor: JobCardActor = { id: assignedStaffUserId, organizationId, role: 'STAFF' };
      const clientActionId = randomUUID();

      const first = await service.start(actor, jobCardId, {
        expectedVersion: jobVersion, clientActionId,
      });
      const replay = await service.start(actor, jobCardId, {
        expectedVersion: jobVersion, clientActionId,
      });
      expect(replay).toEqual(first);

      const activityCount = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_STARTED'`,
        [jobCardId],
      );
      expect(activityCount.rows[0]!.count).toBe(1);

      const eventCount = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM realtime_events WHERE entity_id = $1`,
        [jobCardId],
      );
      expect(eventCount.rows[0]!.count).toBe(1);

      expect(published).toHaveLength(1);
    });
  });

  it('delivers submission to manager and assignee but not unrelated staff', async () => {
    await withFixture(async ({
      pool, organizationId, managerUserId, assignedStaffUserId,
      unrelatedStaffUserId, jobCardId, jobVersion,
    }) => {
      const bus = new InMemoryRealtimeEventBus();
      const jobCards = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-20T10:00:00.000Z'),
        bus,
      );
      const realtimeRepository = new PostgresRealtimeEventRepository(pool);
      const realtime = new RealtimeService(realtimeRepository, bus);
      const assignedStaff = viewer(organizationId, assignedStaffUserId, 'STAFF');
      const assignedStaffActor = jobCardActor(
        organizationId,
        assignedStaffUserId,
        'STAFF',
      );
      const manager = viewer(organizationId, managerUserId, 'MANAGER');
      const unrelatedStaff = viewer(organizationId, unrelatedStaffUserId, 'STAFF');

      await jobCards.start(assignedStaffActor, jobCardId, {
        expectedVersion: jobVersion,
        clientActionId: randomUUID(),
      });

      const managerEvents: RealtimeEventEnvelope[] = [];
      const assignedEvents: RealtimeEventEnvelope[] = [];
      const unrelatedEvents: RealtimeEventEnvelope[] = [];
      const managerSub = await realtime.open(
        manager,
        await realtimeRepository.visibleHighWater(manager),
        { send: async (event) => { managerEvents.push(event); } },
      );
      const assignedSub = await realtime.open(
        assignedStaff,
        await realtimeRepository.visibleHighWater(assignedStaff),
        { send: async (event) => { assignedEvents.push(event); } },
      );
      const unrelatedSub = await realtime.open(
        unrelatedStaff,
        await realtimeRepository.visibleHighWater(unrelatedStaff),
        { send: async (event) => { unrelatedEvents.push(event); } },
      );

      try {
        await jobCards.submitForApproval(assignedStaffActor, jobCardId, {
          expectedVersion: jobVersion + 1,
          clientActionId: randomUUID(),
          note: 'Teslim tamamlandı.',
        });
        await expect.poll(() => managerEvents, {
          interval: 5,
          timeout: 1_000,
        }).toContainEqual(expect.objectContaining({
          type: 'job.submitted_for_approval',
        }));
        await expect.poll(() => assignedEvents, {
          interval: 5,
          timeout: 1_000,
        }).toContainEqual(expect.objectContaining({
          type: 'job.submitted_for_approval',
        }));
        expect(unrelatedEvents).toEqual([]);
      } finally {
        managerSub.close();
        assignedSub.close();
        unrelatedSub.close();
      }
    });
  });

  it('projects approval submission notifications before publishing the realtime event', async () => {
    await withFixture(async ({
      pool, organizationId, managerUserId, adminUserId, inactiveManagerUserId,
      assignedStaffUserId, jobCardId, jobVersion,
    }) => {
      const { published, publisher } = capturingPublisher();
      const jobCards = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-20T10:00:00.000Z'),
        publisher,
      );
      const staff = jobCardActor(organizationId, assignedStaffUserId, 'STAFF');

      await jobCards.start(staff, jobCardId, {
        expectedVersion: jobVersion,
        clientActionId: randomUUID(),
      });
      const submitActionId = randomUUID();
      await jobCards.submitForApproval(staff, jobCardId, {
        expectedVersion: jobVersion + 1,
        clientActionId: submitActionId,
        note: 'Teslim tamamlandı.',
      });
      await jobCards.submitForApproval(staff, jobCardId, {
        expectedVersion: jobVersion + 1,
        clientActionId: submitActionId,
        note: 'Teslim tamamlandı.',
      });

      const notification = await pool.query<{
        recipient_user_id: string;
        kind: string;
        source_realtime_event_id: string;
      }>(
        `SELECT recipient_user_id, kind, source_realtime_event_id
           FROM in_app_notifications
          WHERE organization_id = $1`,
        [organizationId],
      );
      expect(notification.rows.map((row) => row.recipient_user_id).sort()).toEqual(
        [managerUserId, adminUserId].sort(),
      );
      expect(notification.rows).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'job.awaiting_approval' }),
      ]));
      expect(notification.rows.map((row) => row.recipient_user_id))
        .not.toContain(inactiveManagerUserId);

      const submittedEvent = published.find((event) => event.type === 'job.submitted_for_approval');
      expect(submittedEvent).toBeDefined();
      expect(published.filter((event) => event.type === 'job.submitted_for_approval')).toHaveLength(1);
      expect(submittedEvent!.resourceKeys).toContain('notifications');
      expect(notification.rows.every(
        (row) => row.source_realtime_event_id === submittedEvent!.id.toString(),
      )).toBe(true);
    });
  });

  it('rolls back the JobCard mutation, activity, and realtime event when notification append fails', async () => {
    await withFixture(async ({
      pool, organizationId, assignedStaffUserId, jobCardId, jobVersion,
    }) => {
      const { published, publisher } = capturingPublisher();
      const jobCards = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-20T10:00:00.000Z'),
        publisher,
      );
      const staff = jobCardActor(organizationId, assignedStaffUserId, 'STAFF');

      await jobCards.start(staff, jobCardId, {
        expectedVersion: jobVersion,
        clientActionId: randomUUID(),
      });
      await pool.query(
        `CREATE FUNCTION reject_notification_append() RETURNS trigger LANGUAGE plpgsql AS $$
           BEGIN
             RAISE EXCEPTION 'notification append failed';
           END;
         $$`,
      );
      await pool.query(
        `CREATE TRIGGER reject_notification_append
           BEFORE INSERT ON in_app_notifications
           FOR EACH ROW EXECUTE FUNCTION reject_notification_append()`,
      );

      await expect(jobCards.submitForApproval(staff, jobCardId, {
        expectedVersion: jobVersion + 1,
        clientActionId: randomUUID(),
        note: 'Teslim tamamlandı.',
      })).rejects.toThrow('notification append failed');

      const job = await pool.query<{ status: string; version: number }>(
        `SELECT status, version FROM job_cards WHERE id = $1`,
        [jobCardId],
      );
      expect(job.rows[0]).toMatchObject({ status: 'IN_PROGRESS', version: jobVersion + 1 });

      const activity = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
           FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_SUBMITTED_FOR_APPROVAL'`,
        [jobCardId],
      );
      const events = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
           FROM realtime_events
          WHERE entity_id = $1 AND event_type = 'job.submitted_for_approval'`,
        [jobCardId],
      );
      const notifications = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM in_app_notifications`,
      );
      expect(activity.rows[0]!.count).toBe(0);
      expect(events.rows[0]!.count).toBe(0);
      expect(notifications.rows[0]!.count).toBe(0);
      expect(published.filter((event) => event.type === 'job.submitted_for_approval')).toEqual([]);
    });
  });

  it('replays a missed visible event exactly once after its cursor', async () => {
    await withFixture(async ({
      pool, organizationId, managerUserId, assignedStaffUserId, jobCardId, jobVersion,
    }) => {
      const bus = new InMemoryRealtimeEventBus();
      const jobCards = new JobCardService(
        new PostgresJobCardRepository(pool),
        () => new Date('2026-07-20T10:00:00.000Z'),
        bus,
      );
      const realtimeRepository = new PostgresRealtimeEventRepository(pool);
      const realtime = new RealtimeService(realtimeRepository, bus);
      const assignedStaff = viewer(organizationId, assignedStaffUserId, 'STAFF');
      const assignedStaffActor = jobCardActor(
        organizationId,
        assignedStaffUserId,
        'STAFF',
      );
      const manager = viewer(organizationId, managerUserId, 'MANAGER');

      await jobCards.start(assignedStaffActor, jobCardId, {
        expectedVersion: jobVersion,
        clientActionId: randomUUID(),
      });
      const before = await realtimeRepository.visibleHighWater(manager);

      await jobCards.submitForApproval(assignedStaffActor, jobCardId, {
        expectedVersion: jobVersion + 1,
        clientActionId: randomUUID(),
        note: 'Teslim tamamlandı.',
      });

      const replayed: RealtimeEventEnvelope[] = [];
      const subscription = await realtime.open(manager, before, {
        send: async (event) => { replayed.push(event); },
      });
      try {
        expect(replayed.filter(
          (event) => event.type === 'job.submitted_for_approval',
        )).toHaveLength(1);
      } finally {
        subscription.close();
      }
    });
  });
});
