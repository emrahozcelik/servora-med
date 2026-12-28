import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import type { SafeUser } from '../src/modules/auth/types.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { PostgresReportsRepository } from '../src/modules/reports/repository.js';
import { PostgresReportReadSnapshot } from '../src/modules/reports/read-snapshot.js';
import { ReportsService } from '../src/modules/reports/service.js';
import type {
  ApprovalSummary,
  DeliveryPurposeItem,
} from '../src/modules/reports/types.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

const MIGRATIONS = [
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
  '042_unsuccessful_visit_reason.sql',
  '043_job_card_schedule_and_assignment_history.sql',

] as const;

type ReportFixture = {
  organizationOne: string;
  organizationTwo: string;
  admin: SafeUser;
  manager: SafeUser;
  activeStaff: SafeUser;
  inactiveStaff: SafeUser;
  otherOrganizationStaff: SafeUser;
  requestTime: Date;
  futureJobId: string;
  reassignedJobId: string;
  productId: string;
  expected: {
    activeAllTypes: number;
    purposeRows: DeliveryPurposeItem[];
    groupedRows: number;
  };
};

function bucketTotal(summary: ApprovalSummary) {
  return summary.under2Hours + summary.between2And8Hours
    + summary.between8And24Hours + summary.over24Hours;
}

function toSafeUser(row: {
  id: string;
  organization_id: string;
  name: string;
  email: string;
  role: SafeUser['role'];
  is_active: boolean;
  version: number;
}): SafeUser {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    email: row.email,
    role: row.role,
    mustChangePassword: false,
    isActive: row.is_active,
    version: row.version,
  };
}

async function applyCurrentMigrations(pool: Pool) {
  for (const migration of MIGRATIONS) {
    const path = fileURLToPath(
      new URL(`../src/db/migrations/${migration}`, import.meta.url),
    );
    await pool.query(await readFile(path, 'utf8'));
  }
  // This harness applies a historical migration subset and resolves later
  // tables through `public`. The shared job list projection reads the 082
  // column on job_cards itself, so add exactly that column here.
  await pool.query('ALTER TABLE job_cards ADD COLUMN retrospective_recorded_at TIMESTAMPTZ');
}

async function seedReportFixture(pool: Pool): Promise<ReportFixture> {
  const requestTime = new Date('2026-07-14T12:00:00.000Z');

  const organizationOne = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ('Berlin Clinic Group', 'Europe/Berlin')
     RETURNING id`,
  )).rows[0]!.id;
  const organizationTwo = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ('Tokyo Clinic Group', 'Asia/Tokyo')
     RETURNING id`,
  )).rows[0]!.id;

  async function insertUser(
    organizationId: string,
    name: string,
    role: SafeUser['role'],
    isActive = true,
    createdAt = '2024-01-01T00:00:00.000Z',
  ) {
    const row = (await pool.query<{
      id: string;
      organization_id: string;
      name: string;
      email: string;
      role: SafeUser['role'];
      is_active: boolean;
      version: number;
    }>(
      `INSERT INTO users (
         organization_id, name, email, password_hash, role, is_active, created_at
       ) VALUES ($1, $2, $3, 'unused-test-hash', $4, $5, $6)
       RETURNING id, organization_id, name, email, role, is_active, version`,
      [organizationId, name, `${randomUUID()}@test.local`, role, isActive, createdAt],
    )).rows[0]!;
    if (role === 'STAFF') {
      await pool.query(
        `INSERT INTO staff_profiles (organization_id, user_id, title)
         VALUES ($1, $2, 'Field Staff')`,
        [organizationId, row.id],
      );
    }
    return toSafeUser(row);
  }

  const admin = await insertUser(organizationOne, 'Admin User', 'ADMIN');
  const manager = await insertUser(organizationOne, 'Manager User', 'MANAGER');
  const activeStaff = await insertUser(organizationOne, 'Active Staff', 'STAFF');
  const inactiveStaff = await insertUser(
    organizationOne,
    'Inactive Staff',
    'STAFF',
    false,
  );
  const otherOrganizationStaff = await insertUser(
    organizationTwo,
    'Tokyo Staff',
    'STAFF',
    false,
  );

  const productId = (await pool.query<{ id: string }>(
    `INSERT INTO products (
       organization_id, sku, name, unit, is_active
     ) VALUES ($1, 'IMP-001', 'Implant Classic', 'adet', TRUE)
     RETURNING id`,
    [organizationOne],
  )).rows[0]!.id;
  const otherProductId = (await pool.query<{ id: string }>(
    `INSERT INTO products (
       organization_id, sku, name, unit, is_active
     ) VALUES ($1, 'TOK-001', 'Tokyo Product', 'adet', TRUE)
     RETURNING id`,
    [organizationTwo],
  )).rows[0]!.id;

  type JobInsert = {
    organizationId: string;
    type: 'PRODUCT_DELIVERY' | 'GENERAL_TASK';
    status: string;
    title: string;
    assignedTo: string;
    createdBy: string;
    plannedAt?: Date | null;
    scheduledAt?: Date | null;
    acceptedAt?: Date | null;
    acceptedBy?: string | null;
    startedAt?: Date | null;
    staffCompletedAt?: Date | null;
    staffCompletedBy?: string | null;
    managerApprovedAt?: Date | null;
    managerApprovedBy?: string | null;
    revisionRequestedAt?: Date | null;
    revisionRequestedBy?: string | null;
    revisionReason?: string | null;
    cancelledAt?: Date | null;
    cancelledBy?: string | null;
    cancelReason?: string | null;
    dueDate?: string | null;
  };

  async function insertJob(input: JobInsert) {
    return (await pool.query<{ id: string }>(
      `INSERT INTO job_cards (
         organization_id, type, status, title,
         assigned_to, created_by,
         planned_at, scheduled_at, accepted_at, accepted_by, started_at,
         staff_completed_at, staff_completed_by,
         manager_approved_at, manager_approved_by,
         revision_requested_at, revision_requested_by, revision_reason,
         cancelled_at, cancelled_by, cancel_reason,
         due_date
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6,
         $7, $8, $9, $10, $11,
         $12, $13,
         $14, $15,
         $16, $17, $18,
         $19, $20, $21,
         $22
       ) RETURNING id`,
      [
        input.organizationId,
        input.type,
        input.status,
        input.title,
        input.assignedTo,
        input.createdBy,
        input.plannedAt ?? null,
        input.scheduledAt ?? null,
        input.acceptedAt ?? null,
        input.acceptedBy ?? null,
        input.startedAt ?? null,
        input.staffCompletedAt ?? null,
        input.staffCompletedBy ?? null,
        input.managerApprovedAt ?? null,
        input.managerApprovedBy ?? null,
        input.revisionRequestedAt ?? null,
        input.revisionRequestedBy ?? null,
        input.revisionReason ?? null,
        input.cancelledAt ?? null,
        input.cancelledBy ?? null,
        input.cancelReason ?? null,
        input.dueDate ?? null,
      ],
    )).rows[0]!.id;
  }

  async function insertDelivery(input: {
    organizationId: string;
    jobCardId: string;
    productId: string;
    purpose: string;
    deliveredAt: Date | string;
    quantity: string;
    unit: string | null;
    productNameSnapshot: string;
    productSkuSnapshot?: string | null;
    productModelSnapshot?: string | null;
    sortOrder?: number;
  }) {
    await pool.query(
      `INSERT INTO job_card_delivery_items (
         organization_id, job_card_id, product_id, delivery_purpose,
         delivered_at, quantity, unit,
         product_name_snapshot, product_sku_snapshot, product_model_snapshot,
         sort_order
       ) VALUES (
         $1, $2, $3, $4,
         $5, $6::numeric, $7,
         $8, $9, $10,
         $11
       )`,
      [
        input.organizationId,
        input.jobCardId,
        input.productId,
        input.purpose,
        input.deliveredAt,
        input.quantity,
        input.unit,
        input.productNameSnapshot,
        input.productSkuSnapshot ?? null,
        input.productModelSnapshot ?? null,
        input.sortOrder ?? 0,
      ],
    );
  }

  // --- Active pipeline (all JobCard types count for dashboard/staff/approvals) ---
  await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'NEW',
    title: 'New delivery',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'ACCEPTED',
    title: 'Accepted visit',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    scheduledAt: new Date('2026-07-10T08:00:00.000Z'),
    acceptedAt: new Date('2026-07-10T07:00:00.000Z'),
    acceptedBy: activeStaff.id,
  });
  const unapprovedJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'IN_PROGRESS',
    title: 'Unapproved delivery in progress',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-12T08:00:00.000Z'),
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: unapprovedJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-07-12T09:00:00.000Z',
    quantity: '99.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
  });
  const revisionJobId = await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'REVISION_REQUESTED',
    title: 'Revision task',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-08T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-09T08:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    revisionRequestedAt: new Date('2026-07-09T10:00:00.000Z'),
    revisionRequestedBy: manager.id,
    revisionReason: 'Eksik not',
  });

  // --- Waiting approval ages relative to requestTime ---
  const waitingAges: Array<{ hours: number; type: 'PRODUCT_DELIVERY' | 'GENERAL_TASK'; title: string }> = [
    { hours: 1, type: 'PRODUCT_DELIVERY', title: 'Waiting under 2h' },
    { hours: 2, type: 'GENERAL_TASK', title: 'Waiting exact 2h' },
    { hours: 4, type: 'PRODUCT_DELIVERY', title: 'Waiting mid 2-8h' },
    { hours: 8, type: 'GENERAL_TASK', title: 'Waiting exact 8h' },
    { hours: 12, type: 'PRODUCT_DELIVERY', title: 'Waiting mid 8-24h' },
    { hours: 24, type: 'GENERAL_TASK', title: 'Waiting exact 24h' },
    { hours: 48, type: 'PRODUCT_DELIVERY', title: 'Waiting over 24h' },
  ];
  for (const age of waitingAges) {
    const staffCompletedAt = new Date(
      requestTime.getTime() - age.hours * 60 * 60 * 1000,
    );
    await insertJob({
      organizationId: organizationOne,
      type: age.type,
      status: 'WAITING_APPROVAL',
      title: age.title,
      assignedTo: activeStaff.id,
      createdBy: manager.id,
      startedAt: new Date(staffCompletedAt.getTime() - 60 * 60 * 1000),
      staffCompletedAt,
      staffCompletedBy: activeStaff.id,
    });
  }
  const futureJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'WAITING_APPROVAL',
    title: 'Future staff submission',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date(requestTime.getTime() - 30 * 60 * 1000),
    staffCompletedAt: new Date(requestTime.getTime() + 60 * 60 * 1000),
    staffCompletedBy: activeStaff.id,
  });

  // --- Canonical overdue fixtures (Berlin local date at requestTime is 2026-07-14) ---
  await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'IN_PROGRESS',
    title: 'Overdue despite future scheduled time',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-13T08:00:00.000Z'),
    scheduledAt: new Date('2026-07-15T08:00:00.000Z'),
    dueDate: '2026-07-13',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'IN_PROGRESS',
    title: 'Not overdue despite past scheduled time',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-13T08:00:00.000Z'),
    scheduledAt: new Date('2026-07-13T08:00:00.000Z'),
    dueDate: '2026-07-14',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'NEW',
    title: 'Due tomorrow',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    dueDate: '2026-07-15',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'NEW',
    title: 'No due date',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'WAITING_APPROVAL',
    title: 'Waiting approval overdue by due date',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date(requestTime.getTime() - 2 * 60 * 60 * 1000),
    staffCompletedAt: new Date(requestTime.getTime() - 60 * 60 * 1000),
    staffCompletedBy: activeStaff.id,
    dueDate: '2026-07-13',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'REVISION_REQUESTED',
    title: 'Revision overdue by due date',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-12T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-12T09:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    revisionRequestedAt: new Date('2026-07-12T10:00:00.000Z'),
    revisionRequestedBy: manager.id,
    revisionReason: 'Eksik teslimat notu',
    dueDate: '2026-07-13',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'COMPLETED',
    title: 'Completed overdue due date never counts',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-10T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-10T09:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    scheduledAt: new Date('2026-07-10T09:00:00.000Z'),
    managerApprovedAt: new Date('2026-07-10T12:00:00.000Z'),
    managerApprovedBy: manager.id,
    dueDate: '2026-07-13',
  });
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'CANCELLED',
    title: 'Cancelled overdue due date never counts',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    cancelledAt: new Date('2026-07-11T12:00:00.000Z'),
    cancelledBy: manager.id,
    cancelReason: 'Müşteri vazgeçti',
    dueDate: '2026-07-13',
  });

  // NEW + ACCEPTED + IN_PROGRESS + REVISION + 7 aged waiting + 1 future = 12 active
  // + 2 IN_PROGRESS + 2 NEW + 1 waiting + 1 revision overdue fixtures = 18 active
  const activeAllTypes = 18;
  // due_date < Berlin-local 2026-07-14 across five actionable statuses
  const overdueJobCards = 3;

  // --- Staff Performance date boundaries (Europe/Berlin) ---
  // 22:30Z is 00:30 on July 1 locally and must be included.
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'COMPLETED',
    title: 'Local July boundary completion',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-06-30T20:00:00.000Z'),
    staffCompletedAt: new Date('2026-06-30T21:30:00.000Z'),
    staffCompletedBy: activeStaff.id,
    scheduledAt: new Date('2026-06-30T22:00:00.000Z'),
    managerApprovedAt: new Date('2026-06-30T22:30:00.000Z'),
    managerApprovedBy: manager.id,
  });
  // 22:30Z is 00:30 on August 1 locally and must be excluded from July.
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'COMPLETED',
    title: 'Local August boundary completion',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-31T20:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-31T21:30:00.000Z'),
    staffCompletedBy: activeStaff.id,
    managerApprovedAt: new Date('2026-07-31T22:30:00.000Z'),
    managerApprovedBy: manager.id,
  });

  const revisionActivityIds: string[] = [];
  for (const createdAt of [
    '2026-07-09T10:00:00.000Z',
    '2026-07-11T10:00:00.000Z',
    '2026-06-30T20:00:00.000Z',
  ]) {
    revisionActivityIds.push((await pool.query<{ id: string }>(
      `INSERT INTO job_card_activity_logs (
         organization_id, job_card_id, actor_id, event_type, created_at
       ) VALUES ($1, $2, $3, 'JOB_REVISION_REQUESTED', $4)
       RETURNING id`,
      [organizationOne, revisionJobId, manager.id, createdAt],
    )).rows[0]!.id);
  }

  await pool.query(
    `INSERT INTO job_card_notes (
       organization_id, job_card_id, author_id, note, record_version, created_at
     ) VALUES ($1, $2, $3, 'Legacy human note', 0, '2026-07-02T10:00:00.000Z')`,
    [organizationOne, revisionJobId, activeStaff.id],
  );
  const generalActivityId = (await pool.query<{ id: string }>(
    `INSERT INTO job_card_activity_logs (
       organization_id, job_card_id, actor_id, event_type, created_at
     ) VALUES ($1, $2, $3, 'NOTE_ADDED', '2026-07-03T10:00:00.000Z')
     RETURNING id`,
    [organizationOne, revisionJobId, activeStaff.id],
  )).rows[0]!.id;
  await pool.query(
    `INSERT INTO job_card_notes (
       organization_id, job_card_id, author_id, note,
       author_name_snapshot, author_role_snapshot, workflow_stage,
       context, related_activity_id, record_version, created_at
     ) VALUES (
       $1, $2, $3, 'Human operational note',
       'Active Staff', 'STAFF', 'REVISION_REQUESTED',
       'GENERAL', $4, 1, '2026-07-03T10:00:00.000Z'
     )`,
    [organizationOne, revisionJobId, activeStaff.id, generalActivityId],
  );
  // Transition-generated note with a Staff author is deliberately excluded by context.
  await pool.query(
    `INSERT INTO job_card_notes (
       organization_id, job_card_id, author_id, note,
       author_name_snapshot, author_role_snapshot, workflow_stage,
       context, related_activity_id, record_version, created_at
     ) VALUES (
       $1, $2, $3, 'Transition note',
       'Active Staff', 'STAFF', 'REVISION_REQUESTED',
       'REQUEST_REVISION', $4, 1, '2026-07-09T10:00:00.000Z'
     )`,
    [organizationOne, revisionJobId, activeStaff.id, revisionActivityIds[0]],
  );
  await pool.query(
    `INSERT INTO job_card_notes (
       organization_id, job_card_id, author_id, note, record_version, created_at
     ) VALUES ($1, $2, $3, 'Outside range note', 0, '2026-06-30T20:00:00.000Z')`,
    [organizationOne, revisionJobId, activeStaff.id],
  );

  // --- DST transition deliveries (Europe/Berlin spring 2026) ---
  const dstJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'DST window deliveries',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-03-28T20:00:00.000Z'),
    staffCompletedAt: new Date('2026-03-29T23:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    managerApprovedAt: new Date('2026-03-30T08:00:00.000Z'),
    managerApprovedBy: manager.id,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: dstJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-03-28T23:30:00.000Z',
    quantity: '1.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
    sortOrder: 1,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: dstJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-03-29T21:30:00.000Z',
    quantity: '2.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
    sortOrder: 2,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: dstJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-03-29T22:30:00.000Z',
    quantity: '4.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
    sortOrder: 3,
  });

  // --- Reassigned completed job: attribution follows current assigned_to ---
  const reassignedJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'Reassigned completed delivery',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-04T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-05T08:00:00.000Z'),
    staffCompletedBy: inactiveStaff.id,
    scheduledAt: new Date('2026-07-05T07:00:00.000Z'),
    managerApprovedAt: new Date('2026-07-05T10:00:00.000Z'),
    managerApprovedBy: manager.id,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: reassignedJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-07-05T09:00:00.000Z',
    quantity: '3.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
  });
  await pool.query(
    `INSERT INTO job_card_activity_logs (
       organization_id, job_card_id, actor_id, event_type
     ) VALUES ($1, $2, $3, 'JOB_ASSIGNED')`,
    [organizationOne, reassignedJobId, manager.id],
  );

  // --- July completed deliveries: units null / kutu / Kutu ---
  const julyJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'July unit variety',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-09T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-10T08:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    managerApprovedAt: new Date('2026-07-10T12:00:00.000Z'),
    managerApprovedBy: manager.id,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: julyJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-07-10T09:00:00.000Z',
    quantity: '5.000',
    unit: 'Kutu',
    productNameSnapshot: 'Implant Classic',
    sortOrder: 1,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: julyJobId,
    productId,
    purpose: 'SAMPLE',
    deliveredAt: '2026-07-11T09:00:00.000Z',
    quantity: '1.500',
    unit: 'kutu',
    productNameSnapshot: 'Implant Classic',
    sortOrder: 2,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: julyJobId,
    productId,
    purpose: 'CONSIGNMENT',
    deliveredAt: '2026-07-12T09:00:00.000Z',
    quantity: '0.250',
    unit: null,
    productNameSnapshot: 'Implant Classic',
    sortOrder: 3,
  });

  // --- Historical product snapshots around rename + deactivation ---
  const renameJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'Snapshot rename delivery',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2026-07-06T08:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-07T08:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    managerApprovedAt: new Date('2026-07-07T12:00:00.000Z'),
    managerApprovedBy: manager.id,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: renameJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-07-06T10:00:00.000Z',
    quantity: '1.000',
    unit: 'adet',
    productNameSnapshot: 'Implant Classic',
    productSkuSnapshot: 'IMP-001',
    sortOrder: 1,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: renameJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2026-07-07T10:00:00.000Z',
    quantity: '2.000',
    unit: 'adet',
    productNameSnapshot: 'Implant Renamed',
    productSkuSnapshot: 'IMP-001',
    sortOrder: 2,
  });
  await pool.query(
    `UPDATE products
     SET name = 'Implant Renamed', is_active = FALSE, version = version + 1
     WHERE id = $1`,
    [productId],
  );

  // --- Leap-day delivery ---
  const leapJobId = await insertJob({
    organizationId: organizationOne,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'Leap day delivery',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    startedAt: new Date('2024-02-28T10:00:00.000Z'),
    staffCompletedAt: new Date('2024-02-29T12:00:00.000Z'),
    staffCompletedBy: activeStaff.id,
    managerApprovedAt: new Date('2024-02-29T15:00:00.000Z'),
    managerApprovedBy: manager.id,
  });
  await insertDelivery({
    organizationId: organizationOne,
    jobCardId: leapJobId,
    productId,
    purpose: 'SALE',
    deliveredAt: '2024-02-29T10:00:00.000Z',
    quantity: '1.000',
    unit: 'adet',
    productNameSnapshot: 'Implant Classic',
  });

  // --- Cancelled in period (counts cancelled_in_period, not delivery) ---
  await insertJob({
    organizationId: organizationOne,
    type: 'GENERAL_TASK',
    status: 'CANCELLED',
    title: 'Cancelled task',
    assignedTo: activeStaff.id,
    createdBy: manager.id,
    cancelledAt: new Date('2026-07-03T12:00:00.000Z'),
    cancelledBy: manager.id,
    cancelReason: 'Müşteri erteledi',
  });

  // --- Cross-organization noise ---
  const otherOrgJobId = await insertJob({
    organizationId: organizationTwo,
    type: 'PRODUCT_DELIVERY',
    status: 'COMPLETED',
    title: 'Tokyo completed delivery',
    assignedTo: otherOrganizationStaff.id,
    createdBy: otherOrganizationStaff.id,
    startedAt: new Date('2026-07-10T01:00:00.000Z'),
    staffCompletedAt: new Date('2026-07-10T02:00:00.000Z'),
    staffCompletedBy: otherOrganizationStaff.id,
    managerApprovedAt: new Date('2026-07-10T03:00:00.000Z'),
    managerApprovedBy: otherOrganizationStaff.id,
  });
  await insertDelivery({
    organizationId: organizationTwo,
    jobCardId: otherOrgJobId,
    productId: otherProductId,
    purpose: 'SALE',
    deliveredAt: '2026-07-10T01:30:00.000Z',
    quantity: '50.000',
    unit: 'Kutu',
    productNameSnapshot: 'Tokyo Product',
  });
  await insertJob({
    organizationId: organizationTwo,
    type: 'PRODUCT_DELIVERY',
    status: 'WAITING_APPROVAL',
    title: 'Tokyo waiting',
    assignedTo: otherOrganizationStaff.id,
    createdBy: otherOrganizationStaff.id,
    startedAt: new Date(requestTime.getTime() - 3 * 60 * 60 * 1000),
    staffCompletedAt: new Date(requestTime.getTime() - 2 * 60 * 60 * 1000),
    staffCompletedBy: otherOrganizationStaff.id,
  });

  // July staff purpose rows for activeStaff (default month at requestTime):
  // SALE Kutu 8.000 (5.000 flexible + the 3.000 reassigned delivery that now
  // belongs to the assignee at completion)
  // SALE adet 1.000 + 2.000 snapshots = 3.000
  // SAMPLE kutu 1.500
  // CONSIGNMENT null 0.250
  // Order: purpose SALE/SAMPLE/CONSIGNMENT..., unit COLLATE "C" (K before a)
  const purposeRows: DeliveryPurposeItem[] = [
    { purpose: 'SALE', unit: 'Kutu', quantity: '8.000' },
    { purpose: 'SALE', unit: 'adet', quantity: '3.000' },
    { purpose: 'SAMPLE', unit: 'kutu', quantity: '1.500' },
    { purpose: 'CONSIGNMENT', unit: null, quantity: '0.250' },
  ];

  // Wide-range day groups for approved org1 deliveries:
  // 2024-02-29 adet 1.000
  // 2026-03-29 Kutu 3.000 (1+2)
  // 2026-03-30 Kutu 4.000
  // 2026-07-05 Kutu 3.000
  // 2026-07-06 adet 1.000
  // 2026-07-07 adet 2.000
  // 2026-07-10 Kutu 5.000
  // 2026-07-11 kutu 1.500
  // 2026-07-12 null 0.250
  const groupedRows = 9;

  return {
    organizationOne,
    organizationTwo,
    admin,
    manager,
    activeStaff,
    inactiveStaff,
    otherOrganizationStaff,
    requestTime,
    futureJobId,
    reassignedJobId,
    productId,
    expected: {
      activeAllTypes,
      overdueJobCards,
      purposeRows,
      groupedRows,
    },
  };
}

async function exerciseEveryReportQuery(
  reports: PostgresReportsRepository,
  jobCards: PostgresJobCardRepository,
  fixture: ReportFixture,
) {
  const scope = {
    organizationId: fixture.organizationOne,
    requestedRange: null as { from: string; to: string } | null,
    requestTime: fixture.requestTime,
  };
  const wideRange = { from: '2024-01-01', to: '2026-12-31' };

  await reports.getMany({
    ...scope,
    staffUserIds: [fixture.activeStaff.id, fixture.inactiveStaff.id],
  });
  await reports.getDashboard(scope);
  await reports.getStaffDeliveriesByPurpose({
    ...scope,
    staffUserId: fixture.activeStaff.id,
  });
  for (const groupBy of ['day', 'purpose', 'product', 'staff'] as const) {
    await reports.getDeliveryReport({
      organizationId: fixture.organizationOne,
      requestedRange: wideRange,
      requestTime: fixture.requestTime,
      groupBy,
      staffUserId: null,
      limit: 50,
      offset: 0,
    });
  }
  await reports.getApprovalSummary({
    organizationId: fixture.organizationOne,
    requestTime: fixture.requestTime,
  });
  await jobCards.getApprovalItems({
    organizationId: fixture.organizationOne,
    requestTime: fixture.requestTime,
    limit: 50,
    offset: 0,
  });
}

async function verifyReports(pool: Pool, fixture: ReportFixture) {
  const reports = new PostgresReportsRepository(pool);
  const jobCards = new PostgresJobCardRepository(pool);
  const service = new ReportsService(
    reports,
    new PostgresReportReadSnapshot(pool, jobCards),
    () => fixture.requestTime,
  );

  const julyRange = { from: '2026-07-01', to: '2026-07-31' };
  const wideRange = { from: '2024-01-01', to: '2026-12-31' };

  const dashboard = await reports.getDashboard({
    organizationId: fixture.organizationOne,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
  });
  expect(dashboard.counters.activeJobCards).toBe(fixture.expected.activeAllTypes);
  expect(dashboard.range.timezone).toBe('Europe/Berlin');
  expect(dashboard.counters.waitingApproval).toBe(9);
  expect(dashboard.counters.revisionRequested).toBe(2);
  expect(dashboard.counters.cancelledInPeriod).toBe(2);
  // July completed approvals include the organization-local July 1 boundary.
  expect(dashboard.counters.completedInPeriod).toBe(5);
  // Canonical overdue: due_date < Berlin-local current date, scheduled_at ignored
  expect(dashboard.counters.overdueJobCards).toBe(fixture.expected.overdueJobCards);

  const baseListQuery = {
    q: null, status: 'active', type: null, assignedTo: null, customerId: null,
    priority: null, dueBefore: null, dueAfter: null,
  };
  // Overdue list total equals the dashboard overdue counter (org-wide, active status).
  const overdueList = await jobCards.listJobCards(
    { organizationId: fixture.organizationOne, assignedTo: null },
    { ...baseListQuery, overdue: true, limit: 100, offset: 0 },
    fixture.requestTime,
  );
  expect(overdueList.total).toBe(fixture.expected.overdueJobCards);
  const overdueTitles = overdueList.items.map((item) => item.title);
  expect(overdueTitles).not.toContain('Not overdue despite past scheduled time');
  expect(overdueTitles).not.toContain('Due tomorrow');
  expect(overdueTitles).not.toContain('No due date');
  expect(overdueTitles).not.toContain('Completed overdue due date never counts');
  expect(overdueTitles).not.toContain('Cancelled overdue due date never counts');
  // Staff scope preserves assignment: only the assigned staff's overdue jobs.
  const staffOverdueList = await jobCards.listJobCards(
    { organizationId: fixture.organizationOne, assignedTo: fixture.activeStaff.id },
    { ...baseListQuery, overdue: true, limit: 100, offset: 0 },
    fixture.requestTime,
  );
  expect(staffOverdueList.total).toBe(fixture.expected.overdueJobCards);
  const unrelatedStaffOverdueList = await jobCards.listJobCards(
    { organizationId: fixture.organizationOne, assignedTo: fixture.inactiveStaff.id },
    { ...baseListQuery, overdue: true, limit: 100, offset: 0 },
    fixture.requestTime,
  );
  expect(unrelatedStaffOverdueList.total).toBe(0);

  const staffReport = await service.getStaffReport(
    fixture.manager,
    fixture.activeStaff.id,
    { requestedRange: julyRange },
  );
  expect(staffReport.staff.userId).toBe(fixture.activeStaff.id);
  expect(staffReport.staff.isActive).toBe(true);
  expect(staffReport.deliveriesByPurpose).toEqual(fixture.expected.purposeRows);
  expect(staffReport.performance).toEqual({
    completedJobs: 5,
    completionDays: 4,
    jobsPerCompletionDay: 5 / 4,
    correctionRequestEvents: 2,
    authoredOperationalNotes: 2,
  });
  expect(staffReport.priorRange).toEqual({
    from: '2026-05-31', to: '2026-06-30', timezone: 'Europe/Berlin',
  });
  expect(staffReport.priorPerformance).toEqual({
    available: true,
    performance: {
      completedJobs: 0,
      completionDays: 0,
      jobsPerCompletionDay: 0,
      correctionRequestEvents: 1,
      authoredOperationalNotes: 1,
    },
  });
  expect(staffReport.staffExecution).toEqual({
    staffCompletedJobs: 5,
    staffCompletionDays: 4,
    jobsPerStaffCompletionDay: 5 / 4,
    missingStaffCompletionTimestamp: 0,
  });
  expect(staffReport.staffSubmissionAttribution).toEqual({
    recordedSubmissionCount: 15,
    recordedSubmissionDays: 7,
  });
  expect(staffReport.onTime).toEqual({
    eligibleScheduledCompletedJobs: 3,
    onTimeCompletedJobs: 2,
    lateCompletedJobs: 1,
    ineligibleOrNoDeadlineCompletedJobs: 2,
    onTimeRate: 2 / 3,
  });
  expect(staffReport.completionWorkTypes).toEqual([
    { type: 'PRODUCT_DELIVERY', count: 3 },
    { type: 'GENERAL_TASK', count: 2 },
    { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
  ]);
  expect(staffReport.completionWorkTypes.reduce((total, item) => total + item.count, 0))
    .toBe(staffReport.performance.completedJobs);
  expect(staffReport.completedTrend).toHaveLength(31);
  expect(staffReport.completedTrend.find(({ date }) => date === '2026-07-01')?.count)
    .toBe(1);
  expect(staffReport.completedTrend.find(({ date }) => date === '2026-07-05')?.count)
    .toBe(1);
  expect(staffReport.completedTrend.find(({ date }) => date === '2026-07-10')?.count)
    .toBe(2);
  // GENERAL_TASK revision + open pipeline contribute only to the current snapshot.
  expect(staffReport.currentWorkload).toEqual({
    openJobCards: 7,
    overdueJobCards: fixture.expected.overdueJobCards,
    waitingApproval: 9,
    revisionRequested: 2,
  });
  expect(staffReport.currentWorkloadByType).toEqual([
    { type: 'PRODUCT_DELIVERY', count: 9 },
    { type: 'GENERAL_TASK', count: 9 },
    { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
  ]);
  expect(staffReport.currentWorkloadByType.reduce((total, item) => total + item.count, 0))
    .toBe(staffReport.currentWorkload.openJobCards
      + staffReport.currentWorkload.waitingApproval
      + staffReport.currentWorkload.revisionRequested);

  const inactiveReport = await service.getStaffReport(
    fixture.manager,
    fixture.inactiveStaff.id,
    { requestedRange: julyRange },
  );
  expect(inactiveReport.staff.userId).toBe(fixture.inactiveStaff.id);
  expect(inactiveReport.staff.isActive).toBe(false);
  // Completed work follows the assignee at completion; only the recorded
  // submission still belongs to the former submitter.
  expect(inactiveReport.performance).toEqual({
    completedJobs: 0,
    completionDays: 0,
    jobsPerCompletionDay: 0,
    correctionRequestEvents: 0,
    authoredOperationalNotes: 0,
  });
  expect(inactiveReport.deliveriesByPurpose).toEqual([]);
  expect(inactiveReport.staffSubmissionAttribution).toEqual({
    recordedSubmissionCount: 1,
    recordedSubmissionDays: 1,
  });

  await expect(service.getStaffReport(
    fixture.manager,
    fixture.otherOrganizationStaff.id,
    { requestedRange: julyRange },
  )).rejects.toMatchObject({ code: 'STAFF_PROFILE_NOT_FOUND', statusCode: 404 });

  await expect(service.dashboard(fixture.activeStaff, {
    requestedRange: julyRange,
  })).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

  const ownReport = await service.getOwnStaffReport(fixture.activeStaff, {
    requestedRange: julyRange,
  });
  expect(ownReport.staff.userId).toBe(fixture.activeStaff.id);
  expect(ownReport.deliveriesByPurpose).toEqual(fixture.expected.purposeRows);

  const managerPerformance = await service.getStaffPerformance(fixture.manager, {
    requestedRange: julyRange,
  });
  expect(managerPerformance.range).toEqual({
    from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Berlin',
  });
  expect(managerPerformance.priorRange).toEqual({
    from: '2026-05-31', to: '2026-06-30', timezone: 'Europe/Berlin',
  });
  expect(managerPerformance.items).toHaveLength(2);
  expect(managerPerformance.items[0]).toEqual({
    staff: {
      userId: fixture.activeStaff.id,
      name: fixture.activeStaff.name,
      isActive: true,
    },
    performance: {
      completedJobs: 5,
      completionDays: 4,
      jobsPerCompletionDay: 5 / 4,
      correctionRequestEvents: 2,
      authoredOperationalNotes: 2,
    },
    priorPerformance: {
      available: true,
      performance: {
        completedJobs: 0,
        completionDays: 0,
        jobsPerCompletionDay: 0,
        correctionRequestEvents: 1,
        authoredOperationalNotes: 1,
      },
    },
    staffExecution: {
      staffCompletedJobs: 5,
      staffCompletionDays: 4,
      jobsPerStaffCompletionDay: 5 / 4,
      missingStaffCompletionTimestamp: 0,
    },
    staffSubmissionAttribution: {
      recordedSubmissionCount: 15,
      recordedSubmissionDays: 7,
    },
    onTime: {
      eligibleScheduledCompletedJobs: 3,
      onTimeCompletedJobs: 2,
      lateCompletedJobs: 1,
      ineligibleOrNoDeadlineCompletedJobs: 2,
      onTimeRate: 2 / 3,
    },
    completionWorkTypes: [
      { type: 'PRODUCT_DELIVERY', count: 3 },
      { type: 'GENERAL_TASK', count: 2 },
      { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
    ],
    currentWorkloadByType: [
      { type: 'PRODUCT_DELIVERY', count: 9 },
      { type: 'GENERAL_TASK', count: 9 },
      { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
    ],
    currentWorkload: {
      openJobCards: 7,
      overdueJobCards: fixture.expected.overdueJobCards,
      waitingApproval: 9,
      revisionRequested: 2,
    },
  });
  expect(managerPerformance.items[1]).toMatchObject({
    staff: {
      userId: fixture.inactiveStaff.id,
      name: fixture.inactiveStaff.name,
      isActive: false,
    },
    performance: {
      completedJobs: 0,
      completionDays: 0,
      jobsPerCompletionDay: 0,
      correctionRequestEvents: 0,
      authoredOperationalNotes: 0,
    },
    priorPerformance: {
      available: true,
      performance: {
        completedJobs: 0,
        completionDays: 0,
        jobsPerCompletionDay: 0,
        correctionRequestEvents: 0,
        authoredOperationalNotes: 0,
      },
    },
    staffExecution: {
      staffCompletedJobs: 0,
      staffCompletionDays: 0,
      jobsPerStaffCompletionDay: 0,
      missingStaffCompletionTimestamp: 0,
    },
    staffSubmissionAttribution: {
      recordedSubmissionCount: 1,
      recordedSubmissionDays: 1,
    },
    onTime: {
      eligibleScheduledCompletedJobs: 0,
      onTimeCompletedJobs: 0,
      lateCompletedJobs: 0,
      ineligibleOrNoDeadlineCompletedJobs: 0,
      onTimeRate: null,
    },
    completionWorkTypes: [
      { type: 'PRODUCT_DELIVERY', count: 0 },
      { type: 'GENERAL_TASK', count: 0 },
      { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
    ],
    currentWorkloadByType: [
      { type: 'PRODUCT_DELIVERY', count: 0 },
      { type: 'GENERAL_TASK', count: 0 },
      { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
    ],
    currentWorkload: {
      openJobCards: 0,
      overdueJobCards: 0,
      waitingApproval: 0,
      revisionRequested: 0,
    },
  });

  const adminPerformance = await service.getStaffPerformance(fixture.admin, {
    requestedRange: julyRange,
  });
  expect(adminPerformance.items.map(({ staff }) => staff.userId)).toEqual([
    fixture.activeStaff.id,
    fixture.inactiveStaff.id,
  ]);
  expect(adminPerformance.items[1]?.performance).toEqual({
    completedJobs: 0,
    completionDays: 0,
    jobsPerCompletionDay: 0,
    correctionRequestEvents: 0,
    authoredOperationalNotes: 0,
  });
  expect(JSON.stringify(adminPerformance)).not.toContain(fixture.otherOrganizationStaff.id);

  const leapPerformance = await service.getStaffPerformance(fixture.manager, {
    requestedRange: { from: '2024-02-29', to: '2024-02-29' },
  });
  expect(leapPerformance.items[0]?.performance.completedJobs).toBe(1);
  expect(leapPerformance.items[0]?.currentWorkload)
    .toEqual(managerPerformance.items[0]?.currentWorkload);
  expect(leapPerformance.items[0]?.currentWorkloadByType)
    .toEqual(managerPerformance.items[0]?.currentWorkloadByType);

  const deliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: wideRange,
    requestTime: fixture.requestTime,
    groupBy: 'day',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(deliveries.total).toBe(fixture.expected.groupedRows);
  expect(deliveries.items.every((item) => /^\d+\.\d{3}$/.test(item.quantity))).toBe(true);
  expect(deliveries.items.map((item) => 'date' in item ? item.date : null))
    .not.toContain('2026-03-28'); // UTC edge that is local March 29 only
  // Unapproved 99.000 and Tokyo 50.000 must never appear
  expect(JSON.stringify(deliveries)).not.toMatch(/99\.000|50\.000/);

  const purposeDeliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: wideRange,
    requestTime: fixture.requestTime,
    groupBy: 'purpose',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(purposeDeliveries.items.every((item) => /^\d+\.\d{3}$/.test(item.quantity)))
    .toBe(true);
  // GENERAL_TASK never contributes delivery quantities
  expect(purposeDeliveries.items.some((item) => item.quantity === '99.000')).toBe(false);

  const productDeliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
    groupBy: 'product',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  const snapshots = productDeliveries.items.map((item) => item.productNameSnapshot).sort();
  expect(snapshots).toEqual(
    expect.arrayContaining(['Implant Classic', 'Implant Renamed']),
  );
  expect(productDeliveries.items.every((item) => item.productId === fixture.productId))
    .toBe(true);

  const staffDeliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
    groupBy: 'staff',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(new Set(staffDeliveries.items.map((item) => item.staff.userId))).toEqual(new Set([
    fixture.activeStaff.id,
  ]));

  const reassignedStaffDeliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
    groupBy: 'staff',
    staffUserId: fixture.activeStaff.id,
    limit: 50,
    offset: 0,
  });
  const reassignedQty = reassignedStaffDeliveries.items
    .filter((item) => item.unit === 'Kutu')
    .map((item) => item.quantity);
  expect(reassignedQty).toEqual(['8.000']); // assignee-at-completion Kutu deliveries

  const approvals = await service.getApprovals(fixture.admin, {
    limit: 50,
    offset: 0,
  });
  expect(approvals.summary.pendingCount).toBe(approvals.total);
  expect(bucketTotal(approvals.summary)).toBe(approvals.total);
  expect(approvals.total).toBe(9);
  expect(approvals.summary).toMatchObject({
    under2Hours: 3, // 1h + future (clamped) + overdue waiting fixture
    between2And8Hours: 2, // exact 2h + 4h
    between8And24Hours: 2, // exact 8h + 12h
    over24Hours: 2, // exact 24h + 48h
  });
  expect(approvals.items.find((item) => item.id === fixture.futureJobId)?.waitingMinutes)
    .toBe(0);
  expect(approvals.items.map((item) => item.id))
    .not.toContain(fixture.reassignedJobId);
  // Queue mixes PRODUCT_DELIVERY and GENERAL_TASK
  expect(new Set(approvals.items.map((item) => item.type)).size).toBe(2);
  // Sorted oldest staff_completed_at first ⇒ waiting minutes non-increasing
  for (let index = 1; index < approvals.items.length; index += 1) {
    expect(approvals.items[index]!.waitingMinutes)
      .toBeLessThanOrEqual(approvals.items[index - 1]!.waitingMinutes);
  }

  const dstDayReport = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: { from: '2026-03-29', to: '2026-03-29' },
    requestTime: fixture.requestTime,
    groupBy: 'day',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(dstDayReport).toMatchObject({
    groupBy: 'day',
    range: { from: '2026-03-29', to: '2026-03-29', timezone: 'Europe/Berlin' },
    total: 1,
    items: [{ date: '2026-03-29', unit: 'Kutu', quantity: '3.000' }],
  });

  const leapDayReport = await reports.getDeliveryReport({
    organizationId: fixture.organizationOne,
    requestedRange: { from: '2024-02-29', to: '2024-02-29' },
    requestTime: fixture.requestTime,
    groupBy: 'day',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(leapDayReport.total).toBe(1);
  expect(leapDayReport.items).toEqual([
    { date: '2024-02-29', unit: 'adet', quantity: '1.000' },
  ]);

  // Tokyo organization isolation: Berlin-facing queries never see Tokyo rows
  const tokyoDashboard = await reports.getDashboard({
    organizationId: fixture.organizationTwo,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
  });
  expect(tokyoDashboard.range.timezone).toBe('Asia/Tokyo');
  expect(tokyoDashboard.counters.activeJobCards).toBe(1);
  expect(tokyoDashboard.counters.completedInPeriod).toBe(1);

  const tokyoDeliveries = await reports.getDeliveryReport({
    organizationId: fixture.organizationTwo,
    requestedRange: julyRange,
    requestTime: fixture.requestTime,
    groupBy: 'day',
    staffUserId: null,
    limit: 50,
    offset: 0,
  });
  expect(tokyoDeliveries.total).toBe(1);
  expect(tokyoDeliveries.items[0]).toMatchObject({ quantity: '50.000' });

  // Query-plan evidence from production SQL paths
  const calls: Array<{ text: string; values: readonly unknown[] }> = [];
  // Report reads run on one checked-out client inside a read-only transaction,
  // so the recorder also captures the transaction envelope; fan-out assertions
  // count data statements only.
  const dataStatementCount = () => calls
    .filter(({ text }) => !/^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(text)).length;
  const recordQuery = async (text: string, values: readonly unknown[] = []) => {
    calls.push({ text, values });
    return pool.query(text, [...values]);
  };
  const recordingClient = { query: recordQuery, release: () => {} };
  const recordingPool = {
    query: recordQuery,
    connect: async () => recordingClient,
  };
  const recordedReports = new PostgresReportsRepository(recordingPool as never);
  const recordedJobCards = new PostgresJobCardRepository(recordingPool as never);
  await exerciseEveryReportQuery(recordedReports, recordedJobCards, fixture);
  const recordedService = new ReportsService(
    recordedReports,
    new PostgresReportReadSnapshot(recordingPool as never, recordedJobCards),
    () => fixture.requestTime,
  );

  const emptyOrganizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ('Empty Staff Organization', 'Europe/Istanbul')
     RETURNING id`,
  )).rows[0]!.id;
  const emptyOrganizationManager = toSafeUser((await pool.query<{
    id: string;
    organization_id: string;
    name: string;
    email: string;
    role: SafeUser['role'];
    is_active: boolean;
    version: number;
  }>(
    `INSERT INTO users (
       organization_id, name, email, password_hash, role, is_active
     ) VALUES ($1, 'Empty Organization Manager', $2, 'test-hash', 'MANAGER', TRUE)
     RETURNING id, organization_id, name, email, role, is_active, version`,
    [emptyOrganizationId, `${randomUUID()}@test.local`],
  )).rows[0]!);
  const emptyPerformanceQueryStart = dataStatementCount();
  const emptyPerformance = await recordedService.getStaffPerformance(
    emptyOrganizationManager,
    { requestedRange: julyRange },
  );
  expect(emptyPerformance).toEqual({
    range: {
      from: '2026-07-01',
      to: '2026-07-31',
      timezone: 'Europe/Istanbul',
    },
    priorRange: {
      from: '2026-05-31',
      to: '2026-06-30',
      timezone: 'Europe/Istanbul',
    },
    items: [],
  });
  expect(dataStatementCount() - emptyPerformanceQueryStart).toBe(1);

  const staffPerformanceQueryStart = dataStatementCount();
  await recordedService.getStaffPerformance(fixture.manager, {
    requestedRange: julyRange,
  });
  expect(dataStatementCount() - staffPerformanceQueryStart).toBe(11);

  const selectCalls = calls.filter(({ text }) => /^\s*(WITH|SELECT)/i.test(text));
  expect(selectCalls.length).toBeGreaterThan(5);

  for (const call of selectCalls) {
    const explain = await pool.query(
      `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${call.text}`,
      [...call.values],
    );
    expect(explain.rows[0]?.['QUERY PLAN']).toBeDefined();
    if (process.env.REPORT_EXPLAIN === '1') {
      process.stdout.write(`${JSON.stringify(explain.rows[0]?.['QUERY PLAN'], null, 2)}\n`);
    }
  }
}

describe.skipIf(!databaseUrl)('Operational reports PostgreSQL contract', () => {
  it('derives trusted reports from the current schema', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `reports_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await applyCurrentMigrations(pool);
      const fixture = await seedReportFixture(pool);
      await verifyReports(pool, fixture);
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });

  it('pre-aggregates execution cohorts and attributes work to the assignee at completion in PostgreSQL', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `staff_execution_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await applyCurrentMigrations(pool);

      const organizationId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone)
         VALUES ('Staff Execution Contract', 'Europe/Istanbul')
         RETURNING id`,
      )).rows[0]!.id;

      async function insertUser(
        name: string,
        role: SafeUser['role'],
        isActive = true,
      ) {
        const user = toSafeUser((await pool!.query<{
          id: string;
          organization_id: string;
          name: string;
          email: string;
          role: SafeUser['role'];
          is_active: boolean;
          version: number;
        }>(
          `INSERT INTO users (
             organization_id, name, email, password_hash, role, is_active
           ) VALUES ($1, $2, $3, 'test-hash', $4, $5)
           RETURNING id, organization_id, name, email, role, is_active, version`,
          [organizationId, name, `${randomUUID()}@test.local`, role, isActive],
        )).rows[0]!);
        if (role === 'STAFF') {
          await pool!.query(
            `INSERT INTO staff_profiles (organization_id, user_id, title)
             VALUES ($1, $2, 'Field Staff')`,
            [organizationId, user.id],
          );
        }
        return user;
      }

      const manager = await insertUser('Execution Manager', 'MANAGER');
      const staffA = await insertUser('Staff A', 'STAFF');
      const staffB = await insertUser('Staff B', 'STAFF');
      const inactiveStaff = await insertUser('Inactive Staff', 'STAFF', false);

      // The current schema rejects COMPLETED rows without a Staff submission.
      // This isolated fixture temporarily models legacy rows that predate that
      // check so the SQL fan-out defense is exercised against the old shape.
      await pool.query('ALTER TABLE job_cards DROP CONSTRAINT job_cards_check1');

      async function insertCompletedJob(input: {
        title: string;
        assignedTo: string;
        staffCompletedAt?: string | null;
        staffCompletedBy?: string | null;
        managerApprovedAt: string;
      }) {
        return (await pool!.query<{ id: string }>(
          `INSERT INTO job_cards (
             organization_id, type, status, title,
             assigned_to, created_by,
             started_at,
             staff_completed_at, staff_completed_by,
             manager_approved_at, manager_approved_by
           ) VALUES (
             $1, 'GENERAL_TASK', 'COMPLETED', $2,
             $3, $4,
             $7,
             $5, $6,
             $8, $4
           ) RETURNING id`,
          [
            organizationId,
            input.title,
            input.assignedTo,
            manager.id,
            input.staffCompletedAt ?? null,
            input.staffCompletedBy ?? null,
            input.managerApprovedAt,
            input.managerApprovedAt,
          ],
        )).rows[0]!.id;
      }

      await insertCompletedJob({
        title: 'A execution one',
        assignedTo: staffA.id,
        staffCompletedAt: '2026-07-10T08:00:00.000Z',
        staffCompletedBy: staffA.id,
        managerApprovedAt: '2026-07-10T12:00:00.000Z',
      });
      await insertCompletedJob({
        title: 'A execution two',
        assignedTo: staffA.id,
        staffCompletedAt: '2026-07-11T08:00:00.000Z',
        staffCompletedBy: staffA.id,
        managerApprovedAt: '2026-07-11T12:00:00.000Z',
      });
      for (const [index, approvedAt] of [
        '2026-07-12T12:00:00.000Z',
        '2026-07-13T12:00:00.000Z',
        '2026-07-14T12:00:00.000Z',
      ].entries()) {
        await insertCompletedJob({
          title: `A approved without submission ${index + 1}`,
          assignedTo: staffA.id,
          managerApprovedAt: approvedAt,
        });
      }
      const reassignedJobId = await insertCompletedJob({
        title: 'A submission reassigned to B',
        assignedTo: staffA.id,
        staffCompletedAt: '2026-07-15T08:00:00.000Z',
        staffCompletedBy: staffA.id,
        managerApprovedAt: '2026-07-15T12:00:00.000Z',
      });
      await pool.query(
        `UPDATE job_cards
            SET assigned_to = $2,
                scheduled_at = $3
          WHERE id = $1 AND organization_id = $4`,
        [reassignedJobId, staffB.id, '2026-07-15T08:00:00.000Z', organizationId],
      );
      await insertCompletedJob({
        title: 'B own execution after reassignment',
        assignedTo: staffB.id,
        staffCompletedAt: '2026-07-16T08:00:00.000Z',
        staffCompletedBy: staffB.id,
        managerApprovedAt: '2026-07-16T12:00:00.000Z',
      });
      const correctionJobId = (await pool.query<{ id: string }>(
        `INSERT INTO job_cards (
           organization_id, type, status, title,
           assigned_to, created_by, started_at,
           staff_completed_at, staff_completed_by,
           revision_requested_at, revision_requested_by, revision_reason
         ) VALUES (
           $1, 'GENERAL_TASK', 'REVISION_REQUESTED', 'A correction after reassignment',
           $2, $3, $4, $5, $6, $7, $3, 'Correction required'
         ) RETURNING id`,
        [
          organizationId,
          staffB.id,
          manager.id,
          '2026-07-16T07:00:00.000Z',
          '2026-07-16T08:00:00.000Z',
          staffA.id,
          '2026-07-16T09:00:00.000Z',
        ],
      )).rows[0]!.id;
      await pool.query(
        `INSERT INTO job_card_activity_logs (
           organization_id, job_card_id, actor_id, event_type, created_at
         ) VALUES ($1, $2, $3, 'JOB_REVISION_REQUESTED', $4)`,
        [organizationId, correctionJobId, manager.id, '2026-07-16T09:00:00.000Z'],
      );
      await pool.query(
        `INSERT INTO job_card_notes (
           organization_id, job_card_id, author_id, note, record_version, created_at
         ) VALUES ($1, $2, $3, 'A authored note', 0, $4)`,
        [organizationId, correctionJobId, staffA.id, '2026-07-16T09:30:00.000Z'],
      );
      const invalidatedJobId = (await pool.query<{ id: string }>(
        `INSERT INTO job_cards (
           organization_id, type, status, title,
           assigned_to, created_by, started_at,
           staff_completed_at, staff_completed_by,
           manager_approved_at, manager_approved_by,
           invalidated_at, invalidated_by, invalidation_reason_code
         ) VALUES (
           $1, 'GENERAL_TASK', 'INVALIDATED', 'Invalidated historical row',
           $2, $3, $4, $5, $6, $7, $3, $8, $3, 'OTHER'
         ) RETURNING id`,
        [
          organizationId,
          staffB.id,
          manager.id,
          '2026-07-17T07:00:00.000Z',
          '2026-07-17T08:00:00.000Z',
          staffA.id,
          '2026-07-17T12:00:00.000Z',
          '2026-07-17T13:00:00.000Z',
        ],
      )).rows[0]!.id;
      await pool.query(
        `INSERT INTO job_card_activity_logs (
           organization_id, job_card_id, actor_id, event_type, created_at
         ) VALUES ($1, $2, $3, 'JOB_REVISION_REQUESTED', $4)`,
        [organizationId, invalidatedJobId, manager.id, '2026-07-17T09:00:00.000Z'],
      );
      await pool.query(
        `INSERT INTO job_card_notes (
           organization_id, job_card_id, author_id, note, record_version, created_at
         ) VALUES ($1, $2, $3, 'Invalidated note', 0, $4)`,
        [organizationId, invalidatedJobId, staffA.id, '2026-07-17T09:30:00.000Z'],
      );

      const reports = new PostgresReportsRepository(pool);
      const service = new ReportsService(
        reports,
        new PostgresReportReadSnapshot(pool, new PostgresJobCardRepository(pool)),
        () => new Date('2026-07-20T12:00:00.000Z'),
      );
      const performance = await service.getStaffPerformance(manager, {
        requestedRange: { from: '2026-07-01', to: '2026-07-31' },
      });
      expect(performance.items).toHaveLength(3);

      const staffAReport = performance.items.find(({ staff }) => staff.userId === staffA.id)!;
      expect(staffAReport.performance.completedJobs).toBe(5);
      expect(staffAReport.staffExecution).toEqual({
        staffCompletedJobs: 2,
        staffCompletionDays: 2,
        jobsPerStaffCompletionDay: 1,
        missingStaffCompletionTimestamp: 3,
      });
      expect(staffAReport.staffSubmissionAttribution).toEqual({
        recordedSubmissionCount: 4,
        recordedSubmissionDays: 4,
      });
      // The corrected job is assigned to Staff B, so the correction follows the
      // assignee; the note follows its author.
      expect(staffAReport.performance.correctionRequestEvents).toBe(0);
      expect(staffAReport.performance.authoredOperationalNotes).toBe(1);
      expect(staffAReport.onTime).toEqual({
        eligibleScheduledCompletedJobs: 0,
        onTimeCompletedJobs: 0,
        lateCompletedJobs: 0,
        ineligibleOrNoDeadlineCompletedJobs: 5,
        onTimeRate: null,
      });
      expect(staffAReport.completionWorkTypes).toEqual([
        { type: 'PRODUCT_DELIVERY', count: 0 },
        { type: 'GENERAL_TASK', count: 5 },
        { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
      ]);
      expect(staffAReport.currentWorkloadByType).toEqual([
        { type: 'PRODUCT_DELIVERY', count: 0 },
        { type: 'GENERAL_TASK', count: 0 },
        { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
      ]);

      const staffBReport = performance.items.find(({ staff }) => staff.userId === staffB.id)!;
      expect(staffBReport.performance.completedJobs).toBe(2);
      expect(staffBReport.performance.correctionRequestEvents).toBe(1);
      expect(staffBReport.performance.authoredOperationalNotes).toBe(0);
      expect(staffBReport.staffExecution).toEqual({
        staffCompletedJobs: 2,
        staffCompletionDays: 2,
        jobsPerStaffCompletionDay: 1,
        missingStaffCompletionTimestamp: 0,
      });
      expect(staffBReport.staffSubmissionAttribution).toEqual({
        recordedSubmissionCount: 1,
        recordedSubmissionDays: 1,
      });
      expect(staffBReport.onTime).toEqual({
        eligibleScheduledCompletedJobs: 1,
        onTimeCompletedJobs: 1,
        lateCompletedJobs: 0,
        ineligibleOrNoDeadlineCompletedJobs: 1,
        onTimeRate: 1,
      });
      expect(staffBReport.completionWorkTypes).toEqual([
        { type: 'PRODUCT_DELIVERY', count: 0 },
        { type: 'GENERAL_TASK', count: 2 },
        { type: 'SALES_MEETING', count: 0 },
        { type: 'SALE', count: 0 },
      ]);
      const inactiveReport = performance.items.find(
        ({ staff }) => staff.userId === inactiveStaff.id,
      );
      expect(inactiveReport?.staff.isActive).toBe(false);
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });

  it('applies the canonical overdue boundary in the organization-local date', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `overdue_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await applyCurrentMigrations(pool);

      const boundaryTime = new Date('2026-07-14T20:00:00.000Z');
      const berlinId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone)
         VALUES ('Berlin Boundary', 'Europe/Berlin') RETURNING id`,
      )).rows[0]!.id;
      const tokyoId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone)
         VALUES ('Tokyo Boundary', 'Asia/Tokyo') RETURNING id`,
      )).rows[0]!.id;
      const berlinUser = (await pool.query<{ id: string; organization_id: string; version: number }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Berlin Staff', $2, 'unused-test-hash', 'STAFF')
         RETURNING id, organization_id, version`,
        [berlinId, `${randomUUID()}@test.local`],
      )).rows[0]!;
      const tokyoUser = (await pool.query<{ id: string; organization_id: string; version: number }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Tokyo Staff', $2, 'unused-test-hash', 'STAFF')
         RETURNING id, organization_id, version`,
        [tokyoId, `${randomUUID()}@test.local`],
      )).rows[0]!;

      const insertJob = async (organizationId: string, assignedTo: string, dueDate: string) => {
        await pool.query(
          `INSERT INTO job_cards (
             organization_id, type, status, title, assigned_to, created_by, due_date
           ) VALUES ($1, 'GENERAL_TASK', 'NEW', 'Boundary job', $2, $2, $3::date)`,
          [organizationId, assignedTo, dueDate],
        );
      };
      // Due 2026-07-14: overdue in Tokyo (local date 07-15) but not in Berlin (local date 07-14).
      await insertJob(berlinId, berlinUser.id, '2026-07-14');
      await insertJob(tokyoId, tokyoUser.id, '2026-07-14');

      const reports = new PostgresReportsRepository(pool);
      const berlinDashboard = await reports.getDashboard({
        organizationId: berlinId,
        requestedRange: null,
        requestTime: boundaryTime,
      });
      const tokyoDashboard = await reports.getDashboard({
        organizationId: tokyoId,
        requestedRange: null,
        requestTime: boundaryTime,
      });
      expect(berlinDashboard.range.timezone).toBe('Europe/Berlin');
      expect(berlinDashboard.counters.overdueJobCards).toBe(0);
      expect(tokyoDashboard.range.timezone).toBe('Asia/Tokyo');
      expect(tokyoDashboard.counters.overdueJobCards).toBe(1);
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });

  it('keeps staff-execution and canonical approval timelines distinct across a cross-day approval', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `crossday_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await applyCurrentMigrations(pool);

      const organizationId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone)
         VALUES ('Cross-Day Approval', 'Europe/Berlin') RETURNING id`,
      )).rows[0]!.id;
      const manager = toSafeUser((await pool.query<{
        id: string; organization_id: string; name: string; email: string;
        role: SafeUser['role']; is_active: boolean; version: number;
      }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Cross-Day Manager', $2, 'unused-test-hash', 'MANAGER')
         RETURNING id, organization_id, name, email, role, is_active, version`,
        [organizationId, `${randomUUID()}@test.local`],
      )).rows[0]!);
      const staff = toSafeUser((await pool.query<{
        id: string; organization_id: string; name: string; email: string;
        role: SafeUser['role']; is_active: boolean; version: number;
      }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Cross-Day Staff', $2, 'unused-test-hash', 'STAFF')
         RETURNING id, organization_id, name, email, role, is_active, version`,
        [organizationId, `${randomUUID()}@test.local`],
      )).rows[0]!);
      await pool.query(
        `INSERT INTO staff_profiles (organization_id, user_id, title)
         VALUES ($1, $2, 'Field Staff')`,
        [organizationId, staff.id],
      );
      // Submitted on July 31 local, approved on August 1 local (Europe/Berlin, UTC+2).
      await pool.query(
        `INSERT INTO job_cards (
           organization_id, type, status, title, assigned_to, created_by,
           started_at,
           staff_completed_at, staff_completed_by,
           manager_approved_at, manager_approved_by
         ) VALUES (
           $1, 'GENERAL_TASK', 'COMPLETED', 'Cross-day delivery',
           $2, $3, '2026-07-31T19:00:00.000Z',
           '2026-07-31T20:00:00.000Z', $2,
           '2026-07-31T22:30:00.000Z', $3
         )`,
        [organizationId, staff.id, manager.id],
      );

      const reports = new PostgresReportsRepository(pool);
      const service = new ReportsService(
        reports,
        new PostgresReportReadSnapshot(pool, new PostgresJobCardRepository(pool)),
        () => new Date('2026-07-31T23:00:00.000Z'),
      );
      const julyRange = { from: '2026-07-01', to: '2026-07-31' };
      const augustRange = { from: '2026-08-01', to: '2026-08-31' };

      const julyReport = await service.getStaffReport(manager, staff.id, {
        requestedRange: julyRange,
      });
      // Submitted (staff_completed_at) July 31 => July staff-execution.
      expect(julyReport.staffExecution).toEqual({
        staffCompletedJobs: 1,
        staffCompletionDays: 1,
        jobsPerStaffCompletionDay: 1,
        missingStaffCompletionTimestamp: 0,
      });
      // Approved August 1 => not a canonical July completion.
      expect(julyReport.performance.completedJobs).toBe(0);

      const augustReport = await service.getStaffReport(manager, staff.id, {
        requestedRange: augustRange,
      });
      // Approved August 1 => canonical August completion.
      expect(augustReport.performance.completedJobs).toBe(1);
      // Executed July 31 => not an August staff-execution.
      expect(augustReport.staffExecution).toEqual({
        staffCompletedJobs: 0,
        staffCompletionDays: 0,
        jobsPerStaffCompletionDay: 0,
        missingStaffCompletionTimestamp: 0,
      });
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });

  it('uses the saved interval end as the deadline and excludes no-deadline work types', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `ontime_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await applyCurrentMigrations(pool);

      const organizationId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone)
         VALUES ('On-Time Deadline', 'Europe/Istanbul') RETURNING id`,
      )).rows[0]!.id;
      const manager = toSafeUser((await pool.query<{
        id: string; organization_id: string; name: string; email: string;
        role: SafeUser['role']; is_active: boolean; version: number;
      }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Deadline Manager', $2, 'unused-test-hash', 'MANAGER')
         RETURNING id, organization_id, name, email, role, is_active, version`,
        [organizationId, `${randomUUID()}@test.local`],
      )).rows[0]!);
      const staff = toSafeUser((await pool.query<{
        id: string; organization_id: string; name: string; email: string;
        role: SafeUser['role']; is_active: boolean; version: number;
      }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Deadline Staff', $2, 'unused-test-hash', 'STAFF')
         RETURNING id, organization_id, name, email, role, is_active, version`,
        [organizationId, `${randomUUID()}@test.local`],
      )).rows[0]!);
      await pool.query(
        `INSERT INTO staff_profiles (organization_id, user_id, title)
         VALUES ($1, $2, 'Field Staff')`,
        [organizationId, staff.id],
      );
      const insertJob = async (input: {
        title: string;
        type: string;
        scheduledAt: string | null;
        scheduledEndsAt: string | null;
        staffCompletedAt: string;
        managerApprovedAt: string;
      }) => {
        const engagementKind = input.type === 'SALES_MEETING' ? 'SALES_MEETING' : null;
        await pool.query(
          `INSERT INTO job_cards (
             organization_id, type, status, title, assigned_to, created_by,
             started_at,
             scheduled_at, scheduled_ends_at,
             staff_completed_at, staff_completed_by,
             manager_approved_at, manager_approved_by,
             engagement_kind
           ) VALUES ($1, $2, 'COMPLETED', $3, $4, $5,
             $8, $6, $7, $9, $4, $10, $5, $11)`,
          [
            organizationId, input.type, input.title, staff.id, manager.id,
            input.scheduledAt, input.scheduledEndsAt,
            new Date(new Date(input.staffCompletedAt).getTime() - 60 * 60 * 1000),
            input.staffCompletedAt, input.managerApprovedAt,
            engagementKind,
          ],
        );
      };
      // Interval: completed inside [start, end] => on-time, not late.
      await insertJob({
        title: 'Interval inside', type: 'PRODUCT_DELIVERY',
        scheduledAt: '2026-07-10T08:00:00.000Z',
        scheduledEndsAt: '2026-07-10T12:00:00.000Z',
        staffCompletedAt: '2026-07-10T10:00:00.000Z',
        managerApprovedAt: '2026-07-10T13:00:00.000Z',
      });
      // Exact interval end => on-time.
      await insertJob({
        title: 'Exact end', type: 'PRODUCT_DELIVERY',
        scheduledAt: '2026-07-11T08:00:00.000Z',
        scheduledEndsAt: '2026-07-11T12:00:00.000Z',
        staffCompletedAt: '2026-07-11T12:00:00.000Z',
        managerApprovedAt: '2026-07-11T13:00:00.000Z',
      });
      // After the accepted deadline => late.
      await insertJob({
        title: 'After end', type: 'PRODUCT_DELIVERY',
        scheduledAt: '2026-07-12T08:00:00.000Z',
        scheduledEndsAt: '2026-07-12T12:00:00.000Z',
        staffCompletedAt: '2026-07-12T13:00:00.000Z',
        managerApprovedAt: '2026-07-12T14:00:00.000Z',
      });
      // Point-scheduled GENERAL_TASK: deadline is the saved scheduled_at.
      await insertJob({
        title: 'Point task on time', type: 'GENERAL_TASK',
        scheduledAt: '2026-07-13T10:00:00.000Z',
        scheduledEndsAt: null,
        staffCompletedAt: '2026-07-13T10:00:00.000Z',
        managerApprovedAt: '2026-07-13T11:00:00.000Z',
      });
      // SALES_MEETING without a saved end: scheduled_at is a start, not a deadline.
      await insertJob({
        title: 'Meeting without end', type: 'SALES_MEETING',
        scheduledAt: '2026-07-14T10:00:00.000Z',
        scheduledEndsAt: null,
        staffCompletedAt: '2026-07-14T11:00:00.000Z',
        managerApprovedAt: '2026-07-14T12:00:00.000Z',
      });

      const reports = new PostgresReportsRepository(pool);
      const service = new ReportsService(
        reports,
        new PostgresReportReadSnapshot(pool, new PostgresJobCardRepository(pool)),
        () => new Date('2026-07-15T12:00:00.000Z'),
      );
      const report = await service.getStaffReport(manager, staff.id, {
        requestedRange: { from: '2026-07-01', to: '2026-07-31' },
      });

      expect(report.onTime).toEqual({
        eligibleScheduledCompletedJobs: 4,
        onTimeCompletedJobs: 3,
        lateCompletedJobs: 1,
        ineligibleOrNoDeadlineCompletedJobs: 1,
        onTimeRate: 3 / 4,
      });

      // Zero eligible denominator remains null.
      const emptyRange = { from: '2026-09-01', to: '2026-09-30' };
      const emptyReport = await service.getStaffReport(manager, staff.id, {
        requestedRange: emptyRange,
      });
      expect(emptyReport.onTime).toEqual({
        eligibleScheduledCompletedJobs: 0,
        onTimeCompletedJobs: 0,
        lateCompletedJobs: 0,
        ineligibleOrNoDeadlineCompletedJobs: 0,
        onTimeRate: null,
      });
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });
});
