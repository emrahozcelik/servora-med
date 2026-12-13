import { pastMeetingAdmission } from '../../src/modules/job-cards/outcome-admission.js';
import { PostgresModuleStateReader } from '../../src/modules/installation-modules/state.js';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import Fastify from 'fastify';
import { Pool } from 'pg';

import { PostgresMigrationStore } from '../../src/db/index.js';
import { runMigrations } from '../../src/db/migrate-runner.js';
import { toErrorResponse } from '../../src/errors/index.js';
import {
  PostgresInterventionHistoryReader,
} from '../../src/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../../src/modules/job-cards/intervention-history.js';
import {
  PostgresInterventionOperationsReportReader,
} from '../../src/modules/job-cards/intervention-operations-report-repository.js';
import {
  InterventionOperationsReportService,
} from '../../src/modules/job-cards/intervention-operations-report.js';
import {
  PostgresOverdueBreachScannerRepository,
  createOverdueBreachScanner,
} from '../../src/modules/job-cards/overdue-breach-scanner.js';
import { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import type { ReverseGeocoder } from '../../src/modules/job-cards/reverse-geocoder.js';
import { jobCardRoutes } from '../../src/modules/job-cards/routes.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import type {
  JobAssignmentOfferState,
  JobCardActor,
  JobCardStatus,
  JobCardType,
  JobChangeRequestResolution,
} from '../../src/modules/job-cards/types.js';
import type { RealtimeEventPublisher } from '../../src/modules/realtime/event-bus.js';
import type { RealtimeEventRecord } from '../../src/modules/realtime/types.js';
import { MINUTE_MS, readDbBaseline } from './db-clock-baseline.js';

export const databaseUrl = process.env.TEST_DATABASE_URL;
export const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
export { MINUTE_MS, readDbBaseline };

export async function withPmSchema(prefix: string, run: (pool: Pool) => Promise<void>): Promise<void> {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `${prefix}_${randomUUID().replaceAll('-', '')}`.toLowerCase();
  let pool: Pool | null = null;
  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    await runMigrations({
      migrationsDirectory: MIGRATIONS_DIRECTORY,
      store: new PostgresMigrationStore(pool),
    });
    await run(pool);
  } finally {
    await pool?.end();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  }
}

export function buildPmService(
  pool: Pool,
  clock: { now: Date },
  options: {
    pastMeetingRecoveryEnabled?: boolean;
    runtimePm?: boolean;
    outcomeReviewEnabled?: boolean;
    assignmentWindowEnabled?: boolean;
    saleDeliveryAttemptsEnabled?: boolean;
    calendarEnabled?: boolean;
    reverseGeocoder?: ReverseGeocoder;
  } = {},
): { service: JobCardService; published: RealtimeEventRecord[] } {
  const published: RealtimeEventRecord[] = [];
  const publisher: RealtimeEventPublisher = { publish: (event) => published.push(event) };
  // Matches JobCardService constructor order.
  const args: unknown[] = [
    new PostgresJobCardRepository(pool),
    () => clock.now,
    publisher,
    options.reverseGeocoder
      ? { enabled: true, reverseGeocoder: options.reverseGeocoder }
      : { enabled: false },
    { enabled: false },
    { enabled: options.calendarEnabled ?? false, reminderLeadMinutes: 30 },
    {},
    { enabled: options.assignmentWindowEnabled ?? false },
    { enabled: options.saleDeliveryAttemptsEnabled ?? false },
    options.runtimePm
      ? pastMeetingAdmission(new PostgresModuleStateReader(pool), console)
      : async () => options.pastMeetingRecoveryEnabled ?? true,
    async () => options.outcomeReviewEnabled ?? false,
  ];
  const service = new (JobCardService as unknown as new (...params: unknown[]) => JobCardService)(...args);
  return { service, published };
}

export async function callJobRoute(
  actor: JobCardActor,
  request: { method: 'GET' | 'POST' | 'PATCH'; url: string; payload?: Record<string, unknown> },
  service: JobCardService,
  options: { pool?: Pool; clock?: { now: Date }; outcomes?: import('../../src/modules/job-cards/outcome-service.js').OutcomeService } = {},
) {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    return reply.code(response.statusCode).send(response.body);
  });
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service,
    outcomes: options.outcomes,
    authenticate: async (req) => {
      req.currentUser = {
        ...actor,
        name: `${actor.role} User`,
        email: `${actor.id}@pm-test.local`,
        mustChangePassword: false,
        isActive: true,
        version: 1,
      } as never;
    },
    interventionHistory: options.pool
      ? new InterventionHistoryService(
        new PostgresInterventionHistoryReader(options.pool),
        () => options.clock?.now ?? new Date(),
      )
      : undefined,
    interventionOperationsReport: options.pool
      ? new InterventionOperationsReportService(
        new PostgresInterventionOperationsReportReader(options.pool),
        () => options.clock?.now ?? new Date(),
      )
      : undefined,
  });
  try {
    return await app.inject(request);
  } finally {
    await app.close();
  }
}

export async function seedPmOrg(pool: Pool, name = 'PM Diş Kliniği Org', timezone = 'Europe/Istanbul') {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, $2) RETURNING id`,
    [name, timezone],
  )).rows[0]!.id;

  async function user(role: 'ADMIN' | 'MANAGER' | 'STAFF', label: string): Promise<JobCardActor> {
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'test-hash', $4, TRUE) RETURNING id`,
      [organizationId, label, `${randomUUID()}@test.local`, role],
    )).rows[0]!.id;
    return { id, organizationId, role };
  }

  const admin = await user('ADMIN', 'PM Admin');
  const manager = await user('MANAGER', 'PM Müdür');
  const staff = await user('STAFF', 'PM Saha Personeli');
  const otherStaff = await user('STAFF', 'PM Diğer Personel');

  await pool.query(
    `INSERT INTO staff_profiles (organization_id, user_id, manager_user_id, title)
     VALUES ($1, $2, $3, 'Saha Personeli'), ($1, $4, $3, 'Saha Personeli')`,
    [organizationId, staff.id, manager.id, otherStaff.id],
  );

  const customerId = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, 'Marmara Diş Kliniği', 'clinic', 'active') RETURNING id`,
    [organizationId],
  )).rows[0]!.id;

  const insertContact = async (contactName: string) => (await pool.query<{ id: string }>(
    `WITH contact AS (
       INSERT INTO contacts (organization_id, customer_id, name, title, phone)
       VALUES ($1, $2, $3, 'Dr.', '+902120000000') RETURNING id
     ), audit AS (
       INSERT INTO audit_events (organization_id,actor_user_id,subject_type,subject_id,event_type,new_value)
       SELECT $1,$4,'CONTACT',id,'CONTACT_CREATED',jsonb_build_object('customerId',$2::uuid) FROM contact
     )
     SELECT id FROM contact`,
    [organizationId, customerId, contactName, manager.id],
  )).rows[0]!.id;

  const plannedContactId = await insertContact('Planlanan Hekim');
  const metContactId = await insertContact('Görüşülen Hekim');

  const products: string[] = [];
  for (const [productName, sku] of [['İmplant Seti', 'PM-SKU-1'], ['Kompozit Kit', 'PM-SKU-2']] as const) {
    products.push((await pool.query<{ id: string }>(
      `INSERT INTO products (organization_id, name, sku, brand, model, unit)
       VALUES ($1, $2, $3, 'Marka', 'Model', 'adet') RETURNING id`,
      [organizationId, productName, sku],
    )).rows[0]!.id);
  }

  return {
    organizationId,
    admin,
    manager,
    staff,
    otherStaff,
    customerId,
    plannedContactId,
    metContactId,
    products,
  };
}

export async function seedVisitJob(
  pool: Pool,
  input: {
    organizationId: string;
    assignedTo: string;
    createdBy: string;
    customerId?: string | null;
    contactId?: string | null;
    type?: JobCardType;
    status?: JobCardStatus;
    scheduledAt?: Date | null;
    scheduledEndsAt?: Date | null;
    acceptedAt?: Date | null;
    startedAt?: Date | null;
    retrospectiveRecordedAt?: Date | null;
    revisionCreatedAt?: Date;
    revisionNo?: number;
  },
): Promise<{ id: string; version: number }> {
  const type = input.type ?? 'SALES_MEETING';
  const status = input.status ?? 'ACCEPTED';
  const engagementKind = type === 'SALES_MEETING' ? 'CUSTOMER_VISIT' : null;
  const accepted = status !== 'NEW';
  const acceptedAt = accepted ? (input.acceptedAt ?? new Date()) : null;
  const startedAt = input.startedAt ?? (
    ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'].includes(status)
    && !input.retrospectiveRecordedAt
      ? acceptedAt
      : null
  );
  const revisionCreatedAt = input.revisionCreatedAt ?? acceptedAt ?? new Date();

  const row = (await pool.query<{ id: string; version: number }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, contact_id,
        assigned_to, created_by, accepted_at, accepted_by,
        started_at, retrospective_recorded_at,
        scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1, $2, $3, 'PM Ziyaret Kartı', $4, $5,
             $6, $7, $8, $9,
             $10, $11,
             $12, $13, $14)
     RETURNING id, version`,
    [
      input.organizationId,
      type,
      status,
      input.customerId ?? null,
      input.contactId ?? null,
      input.assignedTo,
      input.createdBy,
      acceptedAt,
      accepted ? input.assignedTo : null,
      startedAt,
      input.retrospectiveRecordedAt ?? null,
      input.scheduledAt ?? null,
      input.scheduledEndsAt ?? null,
      engagementKind,
    ],
  )).rows[0]!;

  await pool.query(
    `INSERT INTO job_card_schedule_revisions
       (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
        organization_timezone, source, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, 'Europe/Istanbul', 'CREATE', $6, $7)`,
    [
      input.organizationId,
      row.id,
      input.revisionNo ?? 1,
      input.scheduledAt ?? null,
      input.scheduledEndsAt ?? null,
      input.createdBy,
      revisionCreatedAt,
    ],
  );
  await pool.query(
    `INSERT INTO job_card_assignment_history
       (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source, changed_at)
     VALUES ($1, $2, NULL, $3, $4, 'CREATE', $5)`,
    [input.organizationId, row.id, input.assignedTo, input.createdBy, revisionCreatedAt],
  );
  if (type === 'SALES_MEETING') {
    await pool.query(
      `INSERT INTO job_card_meeting_details (organization_id, job_card_id)
       VALUES ($1, $2)`,
      [input.organizationId, row.id],
    );
  }

  return { id: row.id, version: Number(row.version) };
}

export async function seedChangeRequest(
  pool: Pool,
  input: {
    organizationId: string;
    jobCardId: string;
    requestedBy: string;
    requestedAt: Date;
    jobStatusAtRequest?: JobCardStatus;
    state?: 'OPEN' | 'CLOSED';
    resolution?: JobChangeRequestResolution | 'MEETING_HELD' | null;
    resolvedBy?: string | null;
    resolvedAt?: Date | null;
    resolutionNote?: string | null;
    reportedMeetingAt?: Date | null;
  },
): Promise<string> {
  const state = input.state ?? 'OPEN';
  const resolution = state === 'CLOSED' ? (input.resolution ?? 'ACKNOWLEDGED_ONLY') : null;
  const resolvedAt = state === 'CLOSED' ? (input.resolvedAt ?? input.requestedAt) : null;
  const resolvedBy = state === 'CLOSED' ? (input.resolvedBy ?? null) : null;
  const resolutionNote = state === 'CLOSED'
    ? (input.resolutionNote ?? (resolution === 'REJECTED' || resolution === 'ACKNOWLEDGED_ONLY' ? 'Not.' : null))
    : null;
  const reportedMeetingAt = state === 'CLOSED' && resolution === 'MEETING_HELD'
    ? (input.reportedMeetingAt ?? resolvedAt)
    : null;

  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_change_requests
       (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
        reason_code, reason_text, client_action_id, state, resolution, resolved_by,
        resolved_at, resolution_note, reported_meeting_at)
     VALUES ($1, $2, $3, $4, $5, 'OTHER', 'Görüşme saha kaydı talebi.', $6,
             $7, $8, $9, $10, $11, $12)
     RETURNING id`,
    [
      input.organizationId,
      input.jobCardId,
      input.requestedBy,
      input.requestedAt,
      input.jobStatusAtRequest ?? 'ACCEPTED',
      randomUUID(),
      state,
      resolution,
      resolvedBy,
      resolvedAt,
      resolutionNote,
      reportedMeetingAt,
    ],
  )).rows[0]!.id;
}

export async function seedAssignmentOffer(
  pool: Pool,
  input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    openedBy: string;
    openedAt: Date;
    acceptanceDueAt: Date;
    state: JobAssignmentOfferState;
    closedAt?: Date | null;
    closedBy?: string | null;
  },
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
        opened_by, acceptance_due_at, state, closed_at, closed_by)
     VALUES ($1, $2, $3, $4, 'CREATE', $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      input.organizationId,
      input.jobCardId,
      input.assigneeUserId,
      input.openedAt,
      input.openedBy,
      input.acceptanceDueAt,
      input.state,
      input.state === 'OPEN' ? null : (input.closedAt ?? input.openedAt),
      input.state === 'OPEN' ? null : (input.closedBy ?? input.assigneeUserId),
    ],
  )).rows[0]!.id;
}

export function buildPmScanner(pool: Pool) {
  return createOverdueBreachScanner(
    new PostgresOverdueBreachScannerRepository(new PostgresJobCardRepository(pool)),
    { batchSize: 50 },
  );
}

export async function customerCallback(service: JobCardService, manager: JobCardActor, id: string) {
  const { review } = await service.fieldVerification(manager, id);
  if (!review?.contacts[0]) throw new Error('Expected a synthetic CRM contact for the verification fixture');
  return {
    method: 'CUSTOMER_CALLBACK' as const,
    ...(review.kind !== 'DELIVERY' ? {confirmedInPerson: true as const} : {}),
    contactId: review.contacts[0].id,
    verifiedAt: new Date().toISOString(),
    findings: 'Customer confirmed the people, work, and time listed in this test fixture.',
    proof: review.proof,
  };
}
