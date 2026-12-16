import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { toErrorResponse } from '../src/errors/index.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

/**
 * ENG-2a PG09 — versioned meeting reader on PostgreSQL 17 with real migrations.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md
 * §3, §4.1, §4.1.1, §4.2, §4.3, §4.4. Fixtures are inserted as the schema owner
 * with direct SQL; 087 guard triggers accept the evidence graph built below.
 */

const url = process.env.TEST_DATABASE_URL;
const schema = `eng2a_reader_${randomUUID().replaceAll('-', '')}`;
const adminPool = url ? new Pool({ connectionString: url }) : null;
const pool = url
  ? new Pool({ connectionString: url, options: `-c search_path=${schema},public` })
  : null;

beforeAll(async () => {
  if (!pool || !adminPool) return;
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  await runMigrations({
    migrationsDirectory: fileURLToPath(new URL('../src/db/migrations', import.meta.url)),
    store: new PostgresMigrationStore(pool),
  });
}, 180_000);

afterAll(async () => {
  await pool?.end();
  if (adminPool) {
    await adminPool.query(`DROP SCHEMA ${schema} CASCADE`);
    await adminPool.end();
  }
});

const requestTime = new Date('2026-12-15T12:00:00.000Z');

const T = {
  accepted: '2026-12-01T08:30:00.000Z',
  started: '2026-12-01T09:00:00.000Z',
  meeting: '2026-12-01T09:15:00.000Z',
  declaration: '2026-12-01T09:20:00.000Z',
  submitted: '2026-12-01T10:00:00.000Z',
  resolved: '2026-12-01T11:00:00.000Z',
  submitted2: '2026-12-01T12:00:00.000Z',
  resolved2: '2026-12-01T13:00:00.000Z',
  submitted3: '2026-12-01T14:00:00.000Z',
  resolved3: '2026-12-01T15:00:00.000Z',
  submitted4: '2026-12-01T16:00:00.000Z',
  intentReserved: '2026-12-01T09:59:00.000Z',
  intentExpires: '2026-12-01T10:04:00.000Z',
  intentCompleted: '2026-12-01T10:00:05.000Z',
  receiptCompleted: '2026-12-01T10:00:06.000Z',
} as const;

type Row = Record<string, unknown>;

function buildInsert(columns: Row): string {
  const names = Object.keys(columns);
  return `(${names.join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`;
}

async function insertRow(
  executor: Pick<Pool, 'query'>, table: string, columns: Row,
): Promise<string> {
  const result = await executor.query<{ id: string }>(
    `INSERT INTO ${table} ${buildInsert(columns)} RETURNING id`, Object.values(columns),
  );
  return result.rows[0]!.id;
}

type Fixture = {
  label: string;
  org: string;
  manager: string;
  staff: string;
  otherStaff: string;
  admin: string;
  customer: string;
  contact: string;
  otherContact: string;
  otherOrg: string;
  otherManager: string;
  otherCustomer: string;
  otherOrgContact: string;
};

async function createFixture(label = 'ENG2A'): Promise<Fixture> {
  const org = (await pool!.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [`${label} Org`],
  )).rows[0]!.id;
  const user = async (organizationId: string, role: string) => (await pool!.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, $2, $3, 'synthetic', $4) RETURNING id`,
    [organizationId, `${label} ${role}`, `${randomUUID()}@eng2a.test`, role],
  )).rows[0]!.id;
  const manager = await user(org, 'MANAGER');
  const staff = await user(org, 'STAFF');
  const otherStaff = await user(org, 'STAFF');
  const admin = await user(org, 'ADMIN');
  const customer = (await pool!.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`,
    [org, `${label} Klinik`],
  )).rows[0]!.id;
  const contact = (await pool!.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name, title)
     VALUES ($1, $2, 'Dr. Deniz', 'Başhekim') RETURNING id`,
    [org, customer],
  )).rows[0]!.id;
  const otherContact = (await pool!.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name, title)
     VALUES ($1, $2, 'Sekreter Ece', NULL) RETURNING id`,
    [org, customer],
  )).rows[0]!.id;

  const otherOrg = (await pool!.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'UTC') RETURNING id`,
    [`${label} Other Org`],
  )).rows[0]!.id;
  const otherManager = await user(otherOrg, 'MANAGER');
  const otherCustomer = (await pool!.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`,
    [otherOrg, `${label} Other Klinik`],
  )).rows[0]!.id;
  const otherOrgContact = (await pool!.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name)
     VALUES ($1, $2, 'Diğer kurum kişisi') RETURNING id`,
    [otherOrg, otherCustomer],
  )).rows[0]!.id;

  return {
    label, org, manager, staff, otherStaff, admin, customer, contact, otherContact,
    otherOrg, otherManager, otherCustomer, otherOrgContact,
  };
}

async function createCard(fixture: Fixture, overrides: Row = {}): Promise<string> {
  const type = (overrides.type as string | undefined) ?? 'SALES_MEETING';
  const base: Row = {
    organization_id: fixture.org,
    type,
    status: 'IN_PROGRESS',
    title: `${fixture.label} görüşme`,
    assigned_to: fixture.staff,
    created_by: fixture.manager,
    customer_id: fixture.customer,
    contact_id: type === 'SALES_MEETING' ? fixture.contact : null,
    engagement_kind: type === 'SALES_MEETING' ? 'PRODUCT_DEMO' : null,
    accepted_at: T.accepted,
    accepted_by: fixture.staff,
    started_at: T.started,
  };
  return insertRow(pool!, 'job_cards', { ...base, ...overrides });
}

function waitingCard(fixture: Fixture): Row {
  return { status: 'WAITING_APPROVAL', staff_completed_at: T.submitted, staff_completed_by: fixture.staff };
}

async function createDetail(fixture: Fixture, cardId: string, overrides: Row = {}): Promise<void> {
  const columns: Row = { job_card_id: cardId, organization_id: fixture.org, ...overrides };
  await pool!.query(`INSERT INTO job_card_meeting_details ${buildInsert(columns)}`, Object.values(columns));
}

function typedDetailOverrides(fixture: Fixture, overrides: Row = {}): Row {
  return {
    detail_format: 1,
    meeting_at: T.meeting,
    outcome: 'POSITIVE',
    unsuccessful_reason_code: null,
    meeting_summary: 'Tipli görüşme özeti.',
    next_follow_up_at: null,
    met_contact_id: fixture.contact,
    occurrence: 'HELD',
    typed_outcome: 'INTERESTED',
    not_held_reason: null,
    other_explanation: null,
    follow_up_intent: 'NO_ADDITIONAL_FOLLOW_UP',
    requested_channel: null,
    end_request_reason: null,
    preferred_at: null,
    customer_confirmed_at: null,
    declaration_actor_id: fixture.staff,
    declaration_customer_id: fixture.customer,
    declaration_contact_id: fixture.contact,
    declaration_engagement_kind: 'PRODUCT_DEMO',
    declaration_at: T.declaration,
    ...overrides,
  };
}

async function createLegacyCard(fixture: Fixture, detailOverrides: Row = {}): Promise<string> {
  const cardId = await createCard(fixture);
  await createDetail(fixture, cardId, {
    meeting_at: T.meeting,
    outcome: 'POSITIVE',
    unsuccessful_reason_code: null,
    meeting_summary: 'Legacy görüşme özeti.',
    next_follow_up_at: null,
    met_contact_id: fixture.contact,
    ...detailOverrides,
  });
  return cardId;
}

async function createActivity(
  fixture: Fixture, cardId: string, eventType: string, overrides: Row = {},
): Promise<string> {
  return insertRow(pool!, 'job_card_activity_logs', {
    organization_id: fixture.org,
    job_card_id: cardId,
    actor_id: fixture.staff,
    event_type: eventType,
    created_at: T.meeting,
    ...overrides,
  });
}

async function createIntent(fixture: Fixture, cardId: string, overrides: Row = {}): Promise<string> {
  return insertRow(pool!, 'job_card_lifecycle_intents', {
    organization_id: fixture.org,
    job_card_id: cardId,
    user_id: fixture.staff,
    client_action_id: randomUUID(),
    operation_key: 'SUBMIT_FOR_APPROVAL',
    command: 'SUBMIT_FOR_APPROVAL',
    expected_version: 1,
    state: 'COMPLETED',
    reserved_at: T.intentReserved,
    expires_at: T.intentExpires,
    completed_at: T.intentCompleted,
    ...overrides,
  });
}

async function createReceipt(fixture: Fixture, overrides: Row = {}): Promise<string> {
  return insertRow(pool!, 'processed_actions', {
    organization_id: fixture.org,
    user_id: fixture.staff,
    client_action_id: randomUUID(),
    operation_key: 'SUBMIT_FOR_APPROVAL',
    status: 'completed',
    status_code: 200,
    response_body: '{"ok":true}',
    completed_at: T.receiptCompleted,
    ...overrides,
  });
}

type SubmissionRecord = {
  submissionId: string;
  submitActivityId: string;
  submitIntentId: string;
  submitReceiptId: string;
  previousVersion: number;
  submittedVersion: number;
  submittedAt: string;
};

async function createTypedSubmission(
  fixture: Fixture,
  cardId: string,
  options: {
    previousVersion?: number;
    submittedVersion?: number;
    submittedAt?: string;
    overrides?: Row;
    metadata?: unknown;
  } = {},
): Promise<SubmissionRecord> {
  const previousVersion = options.previousVersion ?? 1;
  const submittedVersion = options.submittedVersion ?? previousVersion + 1;
  const submittedAt = options.submittedAt ?? T.submitted;
  const submissionId = randomUUID();
  const metadata = options.metadata ?? {
    engHistory: {
      evidenceVersion: 1,
      kind: 'SUBMIT',
      submissionId,
      previousJobVersion: previousVersion,
      resultingJobVersion: submittedVersion,
      effectConfirmationUsed: false,
    },
  };
  const submitActivityId = await createActivity(fixture, cardId, 'JOB_SUBMITTED_FOR_APPROVAL', {
    created_at: submittedAt,
    metadata: JSON.stringify(metadata),
  });
  const submitIntentId = await createIntent(fixture, cardId, { expected_version: previousVersion });
  const submitReceiptId = await createReceipt(fixture);
  await insertRow(pool!, 'job_card_meeting_submissions', {
    id: submissionId,
    organization_id: fixture.org,
    job_card_id: cardId,
    submitted_by: fixture.staff,
    assigned_to_at_submit: fixture.staff,
    previous_version: previousVersion,
    submitted_version: submittedVersion,
    submitted_at: submittedAt,
    submit_actor_role: 'STAFF',
    submit_activity_id: submitActivityId,
    submit_intent_id: submitIntentId,
    submit_receipt_id: submitReceiptId,
    snapshot_version: 1,
    source: 'TYPED',
    validation_policy_version: 1,
    validation_branch: 'TYPED_HELD',
    customer_id: fixture.customer,
    engagement_kind: 'PRODUCT_DEMO',
    planned_contact_id: fixture.contact,
    meeting_at: T.meeting,
    meeting_summary: 'Tipli görüşme özeti.',
    met_contact_id: fixture.contact,
    met_contact_name: 'Dr. Deniz',
    met_contact_title: 'Başhekim',
    occurrence: 'HELD',
    typed_outcome: 'INTERESTED',
    follow_up_intent: 'NO_ADDITIONAL_FOLLOW_UP',
    declaration_actor_id: fixture.staff,
    declaration_customer_id: fixture.customer,
    declaration_contact_id: fixture.contact,
    declaration_engagement_kind: 'PRODUCT_DEMO',
    declaration_at: T.declaration,
    ...options.overrides,
  });
  return {
    submissionId, submitActivityId, submitIntentId, submitReceiptId,
    previousVersion, submittedVersion, submittedAt,
  };
}

type ResolutionKind = 'APPROVE' | 'REQUEST_REVISION' | 'WITHDRAW_FROM_APPROVAL' | 'CANCEL' | 'INVALIDATE';

const RESOLUTION_ACTIVITY: Record<ResolutionKind, string> = {
  APPROVE: 'JOB_APPROVED',
  REQUEST_REVISION: 'JOB_REVISION_REQUESTED',
  WITHDRAW_FROM_APPROVAL: 'JOB_APPROVAL_WITHDRAWN',
  CANCEL: 'JOB_CANCELLED',
  INVALIDATE: 'JOB_INVALIDATED',
};

const RESOLUTION_COMMAND: Record<Exclude<ResolutionKind, 'INVALIDATE'>, string> = {
  APPROVE: 'APPROVE',
  REQUEST_REVISION: 'REQUEST_REVISION',
  WITHDRAW_FROM_APPROVAL: 'WITHDRAW_FROM_APPROVAL',
  CANCEL: 'CANCEL',
};

async function createResolution(
  fixture: Fixture,
  cardId: string,
  submission: SubmissionRecord,
  options: {
    kind: ResolutionKind;
    resolvedAt?: string;
    previousVersion?: number;
    resolvedVersion?: number;
    overrides?: Row;
    evidenceResolutionKind?: string;
  },
): Promise<{ resolutionId: string; resolutionActivityId: string; resolutionIntentId: string | null; resolutionReceiptId: string }> {
  const kind = options.kind;
  const previousVersion = options.previousVersion ?? submission.submittedVersion;
  const resolvedVersion = options.resolvedVersion ?? previousVersion + 1;
  const resolvedAt = options.resolvedAt ?? T.resolved;
  const resolutionId = randomUUID();
  const resolverId = kind === 'INVALIDATE' ? fixture.admin : fixture.manager;
  const resolutionActivityId = await createActivity(fixture, cardId, RESOLUTION_ACTIVITY[kind], {
    actor_id: resolverId,
    created_at: resolvedAt,
    metadata: JSON.stringify({
      engHistory: {
        evidenceVersion: 1,
        kind: 'RESOLUTION',
        submissionId: submission.submissionId,
        resolutionId,
        resolutionKind: options.evidenceResolutionKind ?? kind,
        previousJobVersion: previousVersion,
        resultingJobVersion: resolvedVersion,
      },
    }),
  });
  let resolutionIntentId: string | null = null;
  if (kind !== 'INVALIDATE') {
    resolutionIntentId = await createIntent(fixture, cardId, {
      user_id: resolverId,
      operation_key: RESOLUTION_COMMAND[kind],
      command: RESOLUTION_COMMAND[kind],
      expected_version: previousVersion,
      completed_at: resolvedAt,
    });
  }
  const resolutionReceiptId = await createReceipt(fixture, {
    user_id: resolverId,
    operation_key: kind === 'INVALIDATE' ? 'JOB_INVALIDATE' : RESOLUTION_COMMAND[kind],
  });
  const columns: Row = {
    id: resolutionId,
    organization_id: fixture.org,
    job_card_id: cardId,
    submission_id: submission.submissionId,
    resolved_by: resolverId,
    resolution_version: 1,
    resolution_kind: kind,
    resolved_at: resolvedAt,
    resolver_role: kind === 'INVALIDATE' ? 'ADMIN' : 'MANAGER',
    previous_version: previousVersion,
    resolved_version: resolvedVersion,
    proposal_tip_activity_id: submission.submitActivityId,
    resolution_activity_id: resolutionActivityId,
    resolution_receipt_id: resolutionReceiptId,
    resolution_intent_id: resolutionIntentId,
  };
  if (kind === 'REQUEST_REVISION') columns.reason = 'Görüşme düzeltmesi gerekli.';
  if (kind === 'CANCEL') columns.reason = 'Görüşme iptal edildi.';
  if (kind === 'APPROVE') {
    columns.decision_kind = 'LEGACY_APPROVAL';
    columns.proposal_change_evidence = '[]';
    columns.proposal_preserved = false;
    columns.preapproval_operational_change = false;
    columns.manager_adjusted = false;
    columns.system_rescheduled = false;
  }
  if (kind === 'INVALIDATE') {
    columns.resolution_intent_id = null;
    columns.invalidation_reason_code = 'DUPLICATE';
  }
  await insertRow(pool!, 'job_card_meeting_submission_resolutions', {
    ...columns,
    ...options.overrides,
  });
  return { resolutionId, resolutionActivityId, resolutionIntentId, resolutionReceiptId };
}

async function historyFixture(label = 'HIST') {
  const fixture = await createFixture(label);
  const cardId = await createCard(fixture);
  await createDetail(fixture, cardId, typedDetailOverrides(fixture));
  const sub1 = await createTypedSubmission(fixture, cardId, {
    previousVersion: 1, submittedVersion: 2, submittedAt: T.submitted,
  });
  await createResolution(fixture, cardId, sub1, {
    kind: 'REQUEST_REVISION', resolvedAt: T.resolved,
    previousVersion: 2, resolvedVersion: 3,
  });
  const sub2 = await createTypedSubmission(fixture, cardId, {
    previousVersion: 3, submittedVersion: 4, submittedAt: T.submitted2,
  });
  await createResolution(fixture, cardId, sub2, {
    kind: 'REQUEST_REVISION', resolvedAt: T.resolved2,
    previousVersion: 4, resolvedVersion: 5,
  });
  const sub3 = await createTypedSubmission(fixture, cardId, {
    previousVersion: 5, submittedVersion: 6, submittedAt: T.submitted3,
  });
  return { fixture, cardId, submissions: [sub1, sub2, sub3] as const };
}

function makeService() {
  return new JobCardService(new PostgresJobCardRepository(pool!), () => requestTime);
}

function actors(fixture: Fixture) {
  const staff: JobCardActor = { id: fixture.staff, organizationId: fixture.org, role: 'STAFF' };
  const otherStaff: JobCardActor = { id: fixture.otherStaff, organizationId: fixture.org, role: 'STAFF' };
  const manager: JobCardActor = { id: fixture.manager, organizationId: fixture.org, role: 'MANAGER' };
  const admin: JobCardActor = { id: fixture.admin, organizationId: fixture.org, role: 'ADMIN' };
  const otherManager: JobCardActor = { id: fixture.otherManager, organizationId: fixture.otherOrg, role: 'MANAGER' };
  return { staff, otherStaff, manager, admin, otherManager };
}

const V2_KEYS = [
  'classification', 'contractVersion', 'declaration', 'detailFormat', 'effectConfirmation',
  'history', 'jobCardId', 'jobCardVersion', 'legacy',
];

describe.skipIf(!url)('ENG-2a meeting reader — PostgreSQL contract (PG09)', () => {
  it('V1 legacy card returns the exact pre-ENG-2 shape with and without the 056 flag and explicit version 1', async () => {
    const fixture = await createFixture('V1LEGACY');
    const { staff } = actors(fixture);
    const service = makeService();
    const cardId = await createLegacyCard(fixture);

    const legacy = await service.getMeetingDetails(staff, cardId);
    expect(legacy).toEqual({
      jobCardId: cardId,
      meetingAt: T.meeting,
      outcome: 'POSITIVE',
      unsuccessfulReason: null,
      meetingSummary: 'Legacy görüşme özeti.',
      nextFollowUpAt: null,
      jobCardVersion: 1,
    });
    expect(legacy).not.toHaveProperty('metContactId');
    expect(legacy).not.toHaveProperty('metContact');

    const optIn = await service.getMeetingDetails(staff, cardId, { includeMetContactCapability: true });
    expect(optIn).toEqual({
      jobCardId: cardId,
      meetingAt: T.meeting,
      outcome: 'POSITIVE',
      unsuccessfulReason: null,
      meetingSummary: 'Legacy görüşme özeti.',
      nextFollowUpAt: null,
      metContactId: fixture.contact,
      metContact: { id: fixture.contact, name: 'Dr. Deniz', title: 'Başhekim' },
      jobCardVersion: 1,
    });

    const explicitOne = await service.getMeetingDetails(staff, cardId, { meetingContractVersion: '1' });
    expect(explicitOne).toEqual(legacy);
    const explicitOneOptIn = await service.getMeetingDetails(staff, cardId, {
      meetingContractVersion: '1', includeMetContactCapability: true,
    });
    expect(explicitOneOptIn).toEqual(optIn);
  });

  it('V2 legacy card classifies NOT_ENTERED, LEGACY_HELD and UNKNOWN_LEGACY with NONE writer coverage', async () => {
    const fixture = await createFixture('V2LEGACY');
    const { staff } = actors(fixture);
    const service = makeService();

    const notEnteredCard = await createLegacyCard(fixture);
    const notEnteredV2 = await service.getMeetingDetails(staff, notEnteredCard, {
      meetingContractVersion: '2',
    });
    expect(Object.keys(notEnteredV2).sort()).toEqual(V2_KEYS);
    expect(notEnteredV2).toMatchObject({
      contractVersion: 2,
      jobCardId: notEnteredCard,
      jobCardVersion: 1,
      detailFormat: null,
      declaration: null,
      effectConfirmation: null,
      classification: 'NOT_ENTERED',
      history: { openSubmissionId: null, writerCoverage: 'NONE' },
      legacy: {
        meetingAt: T.meeting,
        outcome: 'POSITIVE',
        unsuccessfulReason: null,
        meetingSummary: 'Legacy görüşme özeti.',
        nextFollowUpAt: null,
        metContactId: fixture.contact,
        metContact: { id: fixture.contact, name: 'Dr. Deniz', title: 'Başhekim' },
      },
    });
    const notEnteredNoFlag = await service.getMeetingDetails(staff, notEnteredCard, {
      meetingContractVersion: '2', includeMetContactCapability: false,
    });
    expect(notEnteredNoFlag).toEqual(notEnteredV2);

    const heldAtBoundary = new Date(Date.parse(T.submitted) + 15 * 60_000).toISOString();
    const heldCard = await createLegacyCard(fixture, { meeting_at: heldAtBoundary });
    await createActivity(fixture, heldCard, 'JOB_SUBMITTED_FOR_APPROVAL', { created_at: T.submitted });
    await createActivity(fixture, heldCard, 'JOB_APPROVED', { created_at: T.resolved });
    const heldV2 = await service.getMeetingDetails(staff, heldCard, { meetingContractVersion: '2' });
    expect(heldV2).toMatchObject({
      contractVersion: 2,
      detailFormat: null,
      classification: 'LEGACY_HELD',
      declaration: null,
      effectConfirmation: null,
      history: { openSubmissionId: null, writerCoverage: 'NONE' },
      legacy: {
        meetingAt: heldAtBoundary,
        outcome: 'POSITIVE',
        metContactId: fixture.contact,
      },
    });

    const pendingCard = await createLegacyCard(fixture);
    await createActivity(fixture, pendingCard, 'JOB_SUBMITTED_FOR_APPROVAL', { created_at: T.submitted });
    const pendingV2 = await service.getMeetingDetails(staff, pendingCard, { meetingContractVersion: '2' });
    expect(pendingV2).toMatchObject({ classification: 'UNKNOWN_LEGACY' });

    const noTimeCard = await createLegacyCard(fixture, { meeting_at: null, outcome: 'POSITIVE' });
    await createActivity(fixture, noTimeCard, 'JOB_SUBMITTED_FOR_APPROVAL', { created_at: T.submitted });
    await createActivity(fixture, noTimeCard, 'JOB_APPROVED', { created_at: T.resolved });
    const noTimeV2 = await service.getMeetingDetails(staff, noTimeCard, { meetingContractVersion: '2' });
    expect(noTimeV2).toMatchObject({ classification: 'UNKNOWN_LEGACY' });

    const conflictCard = await createLegacyCard(fixture, {
      meeting_at: new Date(Date.parse(T.submitted) + 15 * 60_000 + 1).toISOString(),
    });
    await createActivity(fixture, conflictCard, 'JOB_SUBMITTED_FOR_APPROVAL', { created_at: T.submitted });
    await createActivity(fixture, conflictCard, 'JOB_APPROVED', { created_at: T.resolved });
    const conflictV2 = await service.getMeetingDetails(staff, conflictCard, { meetingContractVersion: '2' });
    expect(conflictV2).toMatchObject({ classification: 'UNKNOWN_LEGACY' });

    const history = await service.listMeetingSubmissions(staff, notEnteredCard, {});
    expect(history).toEqual({ items: [], nextBeforeVersion: null, writerCoverage: 'NONE' });
  });

  it('typed card: V1 lossless 200, V1 409 upgrade, V1 500 integrity, V2 200 with declaration', async () => {
    const fixture = await createFixture('TYPED');
    const { staff, otherStaff, otherManager, manager } = actors(fixture);
    const service = makeService();

    const losslessCard = await createCard(fixture);
    await createDetail(fixture, losslessCard, typedDetailOverrides(fixture, {
      confirmed_effect_version: 3,
      confirmed_effect_policy_version: 1,
      confirmed_effect_signature: 'a'.repeat(64),
    }));
    const lossless = await service.getMeetingDetails(staff, losslessCard);
    expect(lossless).toEqual({
      jobCardId: losslessCard,
      meetingAt: T.meeting,
      outcome: 'POSITIVE',
      unsuccessfulReason: null,
      meetingSummary: 'Tipli görüşme özeti.',
      nextFollowUpAt: null,
      jobCardVersion: 1,
    });
    const losslessOptIn = await service.getMeetingDetails(staff, losslessCard, {
      includeMetContactCapability: true,
    });
    expect(losslessOptIn).toEqual({
      ...lossless,
      metContactId: fixture.contact,
      metContact: { id: fixture.contact, name: 'Dr. Deniz', title: 'Başhekim' },
    });
    expect(await service.getMeetingDetails(staff, losslessCard, { meetingContractVersion: '1' }))
      .toEqual(lossless);

    const losslessV2 = await service.getMeetingDetails(staff, losslessCard, {
      meetingContractVersion: '2',
    });
    expect(Object.keys(losslessV2).sort()).toEqual(V2_KEYS);
    expect(losslessV2).toMatchObject({
      contractVersion: 2,
      jobCardId: losslessCard,
      jobCardVersion: 1,
      detailFormat: 1,
      classification: 'TYPED',
      effectConfirmation: { version: 3, policyVersion: 1, signature: 'a'.repeat(64) },
      history: { openSubmissionId: null, writerCoverage: 'NONE' },
      declaration: {
        occurrence: 'HELD',
        typedOutcome: 'INTERESTED',
        notHeldReason: null,
        otherExplanation: null,
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        requestedChannel: null,
        endRequestReason: null,
        preferredAt: null,
        customerConfirmedAt: null,
        declarationEngagementKind: 'PRODUCT_DEMO',
        declarationAt: T.declaration,
      },
      legacy: {
        meetingAt: T.meeting,
        outcome: 'POSITIVE',
        unsuccessfulReason: null,
        meetingSummary: 'Tipli görüşme özeti.',
        nextFollowUpAt: null,
        metContactId: fixture.contact,
        metContact: { id: fixture.contact, name: 'Dr. Deniz', title: 'Başhekim' },
      },
    });

    const upgradeCard = await createCard(fixture);
    await createDetail(fixture, upgradeCard, typedDetailOverrides(fixture, {
      follow_up_intent: 'REQUEST_FOLLOW_UP',
    }));
    await expect(service.getMeetingDetails(staff, upgradeCard)).rejects.toMatchObject({
      code: 'MEETING_CONTRACT_UPGRADE_REQUIRED', statusCode: 409,
    });
    await expect(service.getMeetingDetails(staff, upgradeCard, {
      meetingContractVersion: '1',
    })).rejects.toMatchObject({ code: 'MEETING_CONTRACT_UPGRADE_REQUIRED', statusCode: 409 });
    await expect(service.getMeetingDetails(otherStaff, upgradeCard)).rejects.toMatchObject({
      code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
    });
    await expect(service.getMeetingDetails(otherManager, upgradeCard)).rejects.toMatchObject({
      code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
    });
    const upgradeV2 = await service.getMeetingDetails(manager, upgradeCard, {
      meetingContractVersion: '2',
    });
    expect(upgradeV2).toMatchObject({
      contractVersion: 2,
      detailFormat: 1,
      classification: 'TYPED',
      declaration: { occurrence: 'HELD', typedOutcome: 'INTERESTED', followUpIntent: 'REQUEST_FOLLOW_UP' },
      history: { openSubmissionId: null, writerCoverage: 'NONE' },
    });

    const integrityCard = await createCard(fixture);
    await createDetail(fixture, integrityCard, typedDetailOverrides(fixture, {
      typed_outcome: 'DECISION_PENDING',
      outcome: 'NOT_INTERESTED',
      follow_up_intent: null,
    }));
    await expect(service.getMeetingDetails(staff, integrityCard)).rejects.toMatchObject({
      code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500,
    });
  });

  it('rejects unsupported meetingContractVersion with 400 only after existing access checks', async () => {
    const fixture = await createFixture('VERSION');
    const { staff, otherStaff, otherManager, manager } = actors(fixture);
    const service = makeService();
    const cardId = await createLegacyCard(fixture);

    for (const meetingContractVersion of ['3', 'abc']) {
      await expect(service.getMeetingDetails(staff, cardId, { meetingContractVersion }))
        .rejects.toMatchObject({ code: 'MEETING_CONTRACT_VERSION_UNSUPPORTED', statusCode: 400 });
      await expect(service.getMeetingDetails(manager, cardId, { meetingContractVersion }))
        .rejects.toMatchObject({ code: 'MEETING_CONTRACT_VERSION_UNSUPPORTED', statusCode: 400 });
      await expect(service.getMeetingDetails(otherStaff, cardId, { meetingContractVersion }))
        .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
      await expect(service.getMeetingDetails(otherManager, cardId, { meetingContractVersion }))
        .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    }
  });

  it('lists submissions descending with cursor pages and does not duplicate rows after a new submission', async () => {
    const { fixture, cardId, submissions } = await historyFixture('HISTORY');
    const { staff, manager } = actors(fixture);
    const service = makeService();
    const [sub1, sub2, sub3] = submissions;

    const all = await service.listMeetingSubmissions(manager, cardId, {});
    expect(all.writerCoverage).toBe('PARTIAL');
    expect(all.nextBeforeVersion).toBeNull();
    expect(all.items.map((item) => item.submittedVersion)).toEqual([6, 4, 2]);
    expect(all.items.map((item) => item.id)).toEqual([
      sub3.submissionId, sub2.submissionId, sub1.submissionId,
    ]);

    const page1 = await service.listMeetingSubmissions(staff, cardId, { limit: '2' });
    expect(page1.items.map((item) => item.submittedVersion)).toEqual([6, 4]);
    expect(page1.nextBeforeVersion).toBe(4);
    const page2 = await service.listMeetingSubmissions(staff, cardId, {
      limit: '2', beforeVersion: String(page1.nextBeforeVersion),
    });
    expect(page2.items.map((item) => item.submittedVersion)).toEqual([2]);
    expect(page2.nextBeforeVersion).toBeNull();

    const exact = await service.listMeetingSubmissions(staff, cardId, { limit: '3' });
    expect(exact.items.map((item) => item.submittedVersion)).toEqual([6, 4, 2]);
    expect(exact.nextBeforeVersion).toBeNull();
    const max = await service.listMeetingSubmissions(staff, cardId, { limit: '50' });
    expect(max.items).toHaveLength(3);
    const firstOnly = await service.listMeetingSubmissions(staff, cardId, { limit: '1' });
    expect(firstOnly.items.map((item) => item.submittedVersion)).toEqual([6]);
    expect(firstOnly.nextBeforeVersion).toBe(6);
    const aboveMax = await service.listMeetingSubmissions(staff, cardId, { beforeVersion: '10' });
    expect(aboveMax.items.map((item) => item.submittedVersion)).toEqual([6, 4, 2]);
    const belowMin = await service.listMeetingSubmissions(staff, cardId, { beforeVersion: '2' });
    expect(belowMin.items).toEqual([]);
    expect(belowMin.nextBeforeVersion).toBeNull();

    const freshPage1 = await service.listMeetingSubmissions(staff, cardId, { limit: '2' });
    expect(freshPage1.items.map((item) => item.submittedVersion)).toEqual([6, 4]);
    expect(freshPage1.nextBeforeVersion).toBe(4);
    await createResolution(fixture, cardId, sub3, {
      kind: 'REQUEST_REVISION', resolvedAt: T.resolved3,
      previousVersion: 6, resolvedVersion: 7,
    });
    await createTypedSubmission(fixture, cardId, {
      previousVersion: 7, submittedVersion: 8, submittedAt: T.submitted4,
    });
    const freshPage2 = await service.listMeetingSubmissions(staff, cardId, {
      limit: '2', beforeVersion: String(freshPage1.nextBeforeVersion),
    });
    expect(freshPage2.items.map((item) => item.submittedVersion)).toEqual([2]);
    expect(freshPage2.nextBeforeVersion).toBeNull();
  });

  it('rejects invalid list limit and beforeVersion with 400 VALIDATION_ERROR', async () => {
    const { fixture, cardId } = await historyFixture('PAGE');
    const { staff } = actors(fixture);
    const service = makeService();

    for (const limit of ['0', '51', 'x', '1.5', '-1']) {
      await expect(service.listMeetingSubmissions(staff, cardId, { limit }))
        .rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    }
    await expect(service.listMeetingSubmissions(staff, cardId, {
      limit: ['1', '2'] as unknown as string,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    for (const beforeVersion of ['0', '-1', 'x', '1.5']) {
      await expect(service.listMeetingSubmissions(staff, cardId, { beforeVersion }))
        .rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    }
    await expect(service.listMeetingSubmissions(staff, cardId, {
      beforeVersion: ['1', '2'] as unknown as string,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
  });

  it('applies current card, organization and meeting-result access to list and detail; reassignment revokes history', async () => {
    const { fixture, cardId, submissions } = await historyFixture('ACCESS');
    const { staff, otherStaff, manager, otherManager } = actors(fixture);
    const service = makeService();
    const sub1 = submissions[0];

    await expect(service.getMeetingDetails(staff, cardId)).resolves.toBeTruthy();
    await expect(service.listMeetingSubmissions(staff, cardId, {})).resolves.toBeTruthy();
    await expect(service.getMeetingSubmission(staff, cardId, sub1.submissionId)).resolves.toBeTruthy();
    await expect(service.listMeetingSubmissions(manager, cardId, {})).resolves.toBeTruthy();
    await expect(service.getMeetingSubmission(manager, cardId, sub1.submissionId)).resolves.toBeTruthy();

    for (const actor of [otherStaff]) {
      await expect(service.getMeetingDetails(actor, cardId)).rejects.toMatchObject({
        code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
      });
      await expect(service.listMeetingSubmissions(actor, cardId, {})).rejects.toMatchObject({
        code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
      });
      await expect(service.getMeetingSubmission(actor, cardId, sub1.submissionId)).rejects.toMatchObject({
        code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
      });
    }
    for (const action of [
      () => service.getMeetingDetails(otherManager, cardId),
      () => service.listMeetingSubmissions(otherManager, cardId, {}),
      () => service.getMeetingSubmission(otherManager, cardId, sub1.submissionId),
    ]) {
      await expect(action()).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    }

    const otherCard = await createCard(fixture);
    await createDetail(fixture, otherCard, typedDetailOverrides(fixture));
    const otherSubmission = await createTypedSubmission(fixture, otherCard, {
      previousVersion: 1, submittedVersion: 2, submittedAt: T.submitted,
    });
    await expect(service.getMeetingSubmission(manager, cardId, otherSubmission.submissionId))
      .rejects.toMatchObject({ code: 'MEETING_SUBMISSION_NOT_FOUND', statusCode: 404 });
    await expect(service.getMeetingSubmission(manager, cardId, randomUUID()))
      .rejects.toMatchObject({ code: 'MEETING_SUBMISSION_NOT_FOUND', statusCode: 404 });

    await pool!.query('UPDATE job_cards SET assigned_to = $2 WHERE id = $1', [cardId, fixture.otherStaff]);
    await expect(service.getMeetingDetails(staff, cardId)).rejects.toMatchObject({
      code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
    });
    await expect(service.listMeetingSubmissions(staff, cardId, {})).rejects.toMatchObject({
      code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
    });
    await expect(service.getMeetingSubmission(staff, cardId, sub1.submissionId)).rejects.toMatchObject({
      code: 'JOB_CARD_NOT_FOUND', statusCode: 404,
    });
    await expect(service.getMeetingDetails(otherStaff, cardId)).resolves.toBeTruthy();
    await expect(service.listMeetingSubmissions(otherStaff, cardId, {})).resolves.toBeTruthy();
    await expect(service.getMeetingSubmission(otherStaff, cardId, sub1.submissionId)).resolves.toBeTruthy();
    await expect(service.listMeetingSubmissions(manager, cardId, {})).resolves.toBeTruthy();
  });

  it('returns snapshot fields plus resolution A/B/C and omits sale fields without sale capability', async () => {
    const fixture = await createFixture('DETAIL');
    const { manager } = actors(fixture);
    const service = makeService();
    const cardId = await createCard(fixture);
    await createDetail(fixture, cardId, typedDetailOverrides(fixture));
    const childCard = await createCard(fixture, { type: 'GENERAL_TASK', title: 'Takip görevi' });
    const saleCard = await createCard(fixture, { type: 'GENERAL_TASK', title: 'Satış kartı' });
    const saleSubmitIntent = await createIntent(fixture, saleCard, {
      operation_key: 'SUBMIT_FOR_APPROVAL', command: 'SUBMIT_FOR_APPROVAL',
    });
    const submission = await createTypedSubmission(fixture, cardId, {
      previousVersion: 1,
      submittedVersion: 2,
      submittedAt: T.submitted,
      overrides: {
        a_proposed_at: T.declaration,
        a_proposed_type: 'GENERAL_TASK',
        a_proposed_assignee_id: fixture.staff,
        a_instructions: 'Takip görevi oluştur.',
        a_origin: 'SYSTEM',
        a_proposed_by: fixture.manager,
        sale_job_card_id: saleCard,
        sale_previous_version: 1,
        sale_submitted_version: 2,
        sale_submit_intent_id: saleSubmitIntent,
      },
    });
    const saleResolutionIntent = await createIntent(fixture, saleCard, {
      operation_key: 'APPROVE', command: 'APPROVE', expected_version: 1,
    });
    const resolution = await createResolution(fixture, cardId, submission, {
      kind: 'APPROVE',
      resolvedAt: T.resolved,
      previousVersion: 2,
      resolvedVersion: 3,
      overrides: {
        decision_kind: 'ROUTINE_CONTINUE',
        proposal_change_evidence: '[]',
        proposal_preserved: true,
        preapproval_operational_change: false,
        manager_adjusted: false,
        system_rescheduled: false,
        b_proposed_at: T.declaration,
        b_proposed_type: 'GENERAL_TASK',
        b_proposed_assignee_id: fixture.staff,
        b_instructions: 'Onaylanan takip görevi.',
        b_origin: 'SYSTEM',
        b_proposed_by: fixture.manager,
        c_scheduled_at: T.resolved,
        c_scheduled_ends_at: null,
        c_type: 'GENERAL_TASK',
        c_assignee_id: fixture.staff,
        c_instructions: 'Takip görevi',
        c_priority: 'normal',
        c_due_date: '2026-12-05',
        follow_up_job_card_id: childCard,
        sale_job_card_id: saleCard,
        sale_previous_version: 2,
        sale_resolved_version: 3,
        sale_resolution_intent_id: saleResolutionIntent,
      },
    });

    const detail = await service.getMeetingSubmission(manager, cardId, submission.submissionId);
    expect(detail).toMatchObject({
      id: submission.submissionId,
      jobCardId: cardId,
      previousVersion: 1,
      submittedVersion: 2,
      submittedAt: T.submitted,
      snapshotVersion: 1,
      source: 'TYPED',
      validationPolicyVersion: 1,
      validationBranch: 'TYPED_HELD',
      customerId: fixture.customer,
      engagementKind: 'PRODUCT_DEMO',
      plannedContactId: fixture.contact,
      meetingAt: T.meeting,
      meetingSummary: 'Tipli görüşme özeti.',
      metContactId: fixture.contact,
      metContactName: 'Dr. Deniz',
      metContactTitle: 'Başhekim',
      occurrence: 'HELD',
      typedOutcome: 'INTERESTED',
      followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
      declarationAt: T.declaration,
      aProposedAt: T.declaration,
      aProposedType: 'GENERAL_TASK',
      aProposedAssigneeId: fixture.staff,
      aInstructions: 'Takip görevi oluştur.',
      aOrigin: 'SYSTEM',
      aProposedBy: fixture.manager,
      resolution: {
        id: resolution.resolutionId,
        resolutionVersion: 1,
        resolutionKind: 'APPROVE',
        decisionKind: 'ROUTINE_CONTINUE',
        resolvedAt: T.resolved,
        resolverRole: 'MANAGER',
        previousVersion: 2,
        resolvedVersion: 3,
        proposalChangeEvidence: [],
        proposalPreserved: true,
        preapprovalOperationalChange: false,
        managerAdjusted: false,
        systemRescheduled: false,
        bProposedAt: T.declaration,
        bProposedType: 'GENERAL_TASK',
        bProposedAssigneeId: fixture.staff,
        bInstructions: 'Onaylanan takip görevi.',
        bOrigin: 'SYSTEM',
        bProposedBy: fixture.manager,
        cScheduledAt: T.resolved,
        cScheduledEndsAt: null,
        cType: 'GENERAL_TASK',
        cAssigneeId: fixture.staff,
        cInstructions: 'Takip görevi',
        cPriority: 'normal',
        cDueDate: '2026-12-05',
        followUpJobCardId: childCard,
      },
    });
    expect(detail).not.toHaveProperty('saleJobCardId');
    expect(detail).not.toHaveProperty('salePreviousVersion');
    expect(detail).not.toHaveProperty('saleSubmittedVersion');
    expect(detail).not.toHaveProperty('saleSubmitIntentId');
    expect(detail.resolution).not.toHaveProperty('saleJobCardId');
    expect(detail.resolution).not.toHaveProperty('salePreviousVersion');
    expect(detail.resolution).not.toHaveProperty('saleResolvedVersion');
    expect(detail.resolution).not.toHaveProperty('saleResolutionIntentId');
    expect(detail.resolution).not.toHaveProperty('saleDeliveryJobCardId');

    const history = await historyFixture('DETAILHIST');
    const historyActors = actors(history.fixture);
    const historyService = makeService();
    const openDetail = await historyService.getMeetingSubmission(
      historyActors.staff, history.cardId, history.submissions[2].submissionId,
    );
    expect(openDetail).toMatchObject({
      id: history.submissions[2].submissionId,
      submittedVersion: 6,
      resolution: null,
    });
    const revisedDetail = await historyService.getMeetingSubmission(
      historyActors.staff, history.cardId, history.submissions[0].submissionId,
    );
    expect(revisedDetail).toMatchObject({
      id: history.submissions[0].submissionId,
      submittedVersion: 2,
      resolution: {
        resolutionKind: 'REQUEST_REVISION',
        reason: 'Görüşme düzeltmesi gerekli.',
        resolutionVersion: 1,
      },
    });
  });

  it('returns 500 MEETING_HISTORY_INTEGRITY_VIOLATION for a snapshot whose activity engHistory is malformed', async () => {
    const fixture = await createFixture('INTEGRITY');
    const { manager } = actors(fixture);
    const service = makeService();
    const cardId = await createCard(fixture);
    await createDetail(fixture, cardId, typedDetailOverrides(fixture));
    const submission = await createTypedSubmission(fixture, cardId, {
      previousVersion: 1,
      submittedVersion: 2,
      submittedAt: T.submitted,
      metadata: { engHistory: { evidenceVersion: 2, kind: 'SUBMIT' } },
    });
    await expect(service.getMeetingSubmission(manager, cardId, submission.submissionId))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });
  });

  it('shows sale participant fields only to a sale-capable reader who can read the sale card', async () => {
    const fixture = await createFixture('SALEGATE');
    const { manager, staff } = actors(fixture);
    const service = makeService();
    const cardId = await createCard(fixture);
    await createDetail(fixture, cardId, typedDetailOverrides(fixture));
    const saleCard = await createCard(fixture, {
      type: 'GENERAL_TASK', title: 'Satış kartı', assigned_to: fixture.otherStaff,
    });
    const saleSubmitIntent = await createIntent(fixture, saleCard);
    const submission = await createTypedSubmission(fixture, cardId, {
      overrides: {
        sale_job_card_id: saleCard,
        sale_previous_version: 1,
        sale_submitted_version: 2,
        sale_submit_intent_id: saleSubmitIntent,
      },
    });

    const managerView = await service.getMeetingSubmission(manager, cardId, submission.submissionId, {
      includeSaleCapability: true,
    });
    expect(managerView).toMatchObject({
      saleJobCardId: saleCard, salePreviousVersion: 1, saleSubmittedVersion: 2,
    });
    expect(managerView).not.toHaveProperty('saleSubmitIntentId');

    const staffView = await service.getMeetingSubmission(staff, cardId, submission.submissionId, {
      includeSaleCapability: true,
    });
    expect(staffView).not.toHaveProperty('saleJobCardId');
  });

  it('rejects resolution evidence that does not match the physical resolution row', async () => {
    const fixture = await createFixture('RESMISMATCH');
    const { manager } = actors(fixture);
    const service = makeService();
    const cardId = await createCard(fixture);
    await createDetail(fixture, cardId, typedDetailOverrides(fixture));
    const submission = await createTypedSubmission(fixture, cardId);
    await createResolution(fixture, cardId, submission, {
      kind: 'REQUEST_REVISION', evidenceResolutionKind: 'WITHDRAW_FROM_APPROVAL',
    });
    await expect(service.getMeetingSubmission(manager, cardId, submission.submissionId))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });
    await expect(service.listMeetingSubmissions(manager, cardId, {}))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });
  });

  it('rejects a snapshot whose submit activity carries no history evidence', async () => {
    const fixture = await createFixture('NOMARKER');
    const { manager } = actors(fixture);
    const service = makeService();
    const cardId = await createCard(fixture);
    await createDetail(fixture, cardId, typedDetailOverrides(fixture));
    const submission = await createTypedSubmission(fixture, cardId, { metadata: { changedFields: [] } });
    await expect(service.getMeetingSubmission(manager, cardId, submission.submissionId))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });
  });

  it('fails V2 when a waiting card\'s marked current cycle is already closed, but not for an unmarked legacy cycle', async () => {
    const fixture = await createFixture('CYCLE');
    const { manager } = actors(fixture);
    const service = makeService();

    const openCard = await createCard(fixture, waitingCard(fixture));
    await createDetail(fixture, openCard, typedDetailOverrides(fixture));
    const open = await createTypedSubmission(fixture, openCard);
    await expect(service.getMeetingDetails(manager, openCard, { meetingContractVersion: '2' }))
      .resolves.toMatchObject({ history: { openSubmissionId: open.submissionId, writerCoverage: 'PARTIAL' } });

    const closedCard = await createCard(fixture, waitingCard(fixture));
    await createDetail(fixture, closedCard, typedDetailOverrides(fixture));
    const closed = await createTypedSubmission(fixture, closedCard);
    await createResolution(fixture, closedCard, closed, { kind: 'REQUEST_REVISION' });
    await expect(service.getMeetingDetails(manager, closedCard, { meetingContractVersion: '2' }))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });

    const legacyCard = await createCard(fixture, waitingCard(fixture));
    await createDetail(fixture, legacyCard, typedDetailOverrides(fixture));
    const earlier = await createTypedSubmission(fixture, legacyCard);
    await createResolution(fixture, legacyCard, earlier, { kind: 'REQUEST_REVISION' });
    await createActivity(fixture, legacyCard, 'JOB_SUBMITTED_FOR_APPROVAL', { created_at: T.submitted2 });
    await expect(service.getMeetingDetails(manager, legacyCard, { meetingContractVersion: '2' }))
      .resolves.toMatchObject({ history: { openSubmissionId: null, writerCoverage: 'PARTIAL' } });

    // Review P1-05: an unmarked latest submit that owns a resolved snapshot is not legacy.
    const unmarkedCard = await createCard(fixture, waitingCard(fixture));
    await createDetail(fixture, unmarkedCard, typedDetailOverrides(fixture));
    const unmarked = await createTypedSubmission(fixture, unmarkedCard, { metadata: { changedFields: [] } });
    await createResolution(fixture, unmarkedCard, unmarked, { kind: 'REQUEST_REVISION' });
    await expect(service.getMeetingDetails(manager, unmarkedCard, { meetingContractVersion: '2' }))
      .rejects.toMatchObject({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION', statusCode: 500 });
  });

  it('exposes the versioned details query and history routes with strict query validation', async () => {
    const { fixture, cardId, submissions } = await historyFixture('ROUTES');
    const { manager } = actors(fixture);
    const service = makeService();
    const app = Fastify({ logger: false });
    app.setErrorHandler((error, _request, reply) => {
      const response = toErrorResponse(error);
      reply.code(response.statusCode).send(response.body);
    });
    const authenticate = async (request: FastifyRequest, _reply: FastifyReply) => {
      request.currentUser = {
        ...manager, name: 'Manager', email: 'manager@eng2a.test', mustChangePassword: false,
      };
    };
    await app.register(jobCardRoutes, { prefix: '/api/job-cards', service: service as never, authenticate });
    try {
      const v2 = await app.inject({
        method: 'GET', url: `/api/job-cards/${cardId}/meeting-details?meetingContractVersion=2`,
      });
      expect(v2.statusCode).toBe(200);
      expect(v2.json()).toMatchObject({
        contractVersion: 2, detailFormat: 1, classification: 'TYPED',
        history: { openSubmissionId: submissions[2].submissionId, writerCoverage: 'PARTIAL' },
      });

      const unsupported = await app.inject({
        method: 'GET', url: `/api/job-cards/${cardId}/meeting-details?meetingContractVersion=3`,
      });
      expect(unsupported.statusCode).toBe(400);
      expect(unsupported.json()).toMatchObject({ code: 'MEETING_CONTRACT_VERSION_UNSUPPORTED' });

      const list = await app.inject({
        method: 'GET', url: `/api/job-cards/${cardId}/meeting-submissions`,
      });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject({ writerCoverage: 'PARTIAL', nextBeforeVersion: null });
      expect(list.json().items).toHaveLength(3);

      const paged = await app.inject({
        method: 'GET', url: `/api/job-cards/${cardId}/meeting-submissions?limit=2`,
      });
      expect(paged.statusCode).toBe(200);
      expect(paged.json().items).toHaveLength(2);
      expect(paged.json().nextBeforeVersion).toBe(4);

      for (const url of [
        `/api/job-cards/${cardId}/meeting-submissions?limit=0`,
        `/api/job-cards/${cardId}/meeting-submissions?limit=1&limit=2`,
        `/api/job-cards/${cardId}/meeting-submissions?unknown=1`,
        `/api/job-cards/${cardId}/meeting-submissions?beforeVersion=x`,
      ]) {
        const invalid = await app.inject({ method: 'GET', url });
        expect(invalid.statusCode, url).toBe(400);
        expect(invalid.json(), url).toMatchObject({ code: 'VALIDATION_ERROR' });
      }

      const detail = await app.inject({
        method: 'GET',
        url: `/api/job-cards/${cardId}/meeting-submissions/${submissions[2].submissionId}`,
      });
      expect(detail.statusCode).toBe(200);
      expect(detail.json()).toMatchObject({
        id: submissions[2].submissionId, submittedVersion: 6, resolution: null,
      });

      const missing = await app.inject({
        method: 'GET',
        url: `/api/job-cards/${cardId}/meeting-submissions/${randomUUID()}`,
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toMatchObject({ code: 'MEETING_SUBMISSION_NOT_FOUND' });
    } finally {
      await app.close();
    }
  });
});
