import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';

/**
 * Faz 1.4 aggregate-only baseline SQL acceptance
 * (docs/operations/sql/faz-1-4-baseline-v1.sql).
 *
 * Contract under test:
 * - the script runs read-only on schema head 081 and emits exactly ONE result
 *   set: metric, granularity, bucket_start, d1, d2, d3, n;
 * - every metric produces the exact event count of a synthetic two-organization
 *   fixture, for 'total' and for Europe/Istanbul 'week'/'month' buckets;
 * - events immediately outside the Europe/Istanbul window on both sides are
 *   excluded (23:59 local the day before start, 00:00 local the day after end);
 * - the second organization contributes zero rows;
 * - the CSV carries no UUID and no free text from the fixture;
 * - a missing required variable fails the run instead of defaulting;
 * - the script text stays read-only and the run changes no row.
 *
 * The fixture is seeded through the real constraints of head 081, so the
 * counts cannot be satisfied by rows the schema would reject.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const psqlBin = process.env.PSQL_BIN ?? 'psql';
const scriptPath = fileURLToPath(
  new URL('../../docs/operations/sql/faz-1-4-baseline-v1.sql', import.meta.url),
);
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

/** Schema head the script was verified against. */
const VERIFIED_HEAD_NUMBER = 81;

/**
 * Europe/Istanbul is a permanent UTC+03:00 offset (no DST since 2016), so the
 * fixture instants below can carry an explicit +03 offset. If that were wrong,
 * the boundary assertions would fail instead of silently passing.
 */
const WINDOW_START_DATE = '2026-02-23';
const WINDOW_END_DATE = '2026-03-08';
/** 2026-02-23 .. 2026-03-08 spans two ISO weeks and two calendar months. */
const FIRST_WEEK = '2026-02-23';
const SECOND_WEEK = '2026-03-02';
const FIRST_MONTH = '2026-02-01';
const SECOND_MONTH = '2026-03-01';

/**
 * Distinctive free-text markers. None of them may survive into the CSV: the
 * script may only emit counts and enum codes.
 */
const FREE_TEXT_MARKERS = [
  'FIXTURE-TEXT-TITLE',
  'FIXTURE-TEXT-CLOSE',
  'FIXTURE-TEXT-REASON',
  'FIXTURE-TEXT-RESOLUTION',
  'FIXTURE-TEXT-CANCEL',
  'FIXTURE-TEXT-PROPOSAL',
  'FIXTURE-TEXT-FOLLOW-UP',
  'Fixture Klinik',
  'Fixture name',
  'baseline-fixture@example.invalid',
];

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const SNAPSHOT_TABLES = [
  'organizations',
  'users',
  'customers',
  'job_cards',
  'job_card_activity_logs',
  'job_card_assignment_offers',
  'job_card_change_requests',
  'in_app_notifications',
  'web_push_deliveries',
  'web_push_subscriptions',
  'sessions',
  'realtime_events',
] as const;

type Cell = string | null;

type BaselineRow = {
  metric: string;
  granularity: string;
  bucketStart: Cell;
  d1: Cell;
  d2: Cell;
  d3: Cell;
  n: number;
};

type DimRow = { metric: string; d1: Cell; d2: Cell; d3: Cell; n: number };

type BucketRow = { bucketStart: Cell; d1: Cell; d2: Cell; d3: Cell; n: number };

async function withSchema(run: (pool: Pool, schema: string) => Promise<void>): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `faz14_baseline_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool, schema);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

/**
 * Generic insert helper: each fixture row declares exactly the columns it
 * needs, so the fixture stays minimal and every value passes the real CHECKs.
 */
async function insertRow(
  pool: Pool,
  table: string,
  values: Record<string, string | number | boolean | null>,
): Promise<string> {
  const columns = Object.keys(values);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const result = await pool.query<{ id: string }>(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING id`,
    columns.map((column) => values[column]),
  );
  return result.rows[0]!.id;
}

async function tableFingerprints(pool: Pool): Promise<Record<string, string>> {
  const fingerprints: Record<string, string> = {};
  for (const table of SNAPSHOT_TABLES) {
    const result = await pool.query<{ fp: string }>(
      `SELECT COALESCE(md5(string_agg(t::text, E'\\n' ORDER BY t::text)), 'empty') AS fp FROM ${table} AS t`,
    );
    fingerprints[table] = result.rows[0]!.fp;
  }
  return fingerprints;
}

type PsqlRun = { code: number | null; stdout: string; stderr: string };

/**
 * Runs the baseline script through psql. The connection travels in the
 * environment (PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD), never as a URL in
 * argv, and PGOPTIONS pins the isolated schema.
 */
async function runBaselineScript(
  schema: string,
  variables: Record<string, string | undefined>,
): Promise<PsqlRun> {
  const connection = new URL(databaseUrl!);
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    PGHOST: connection.hostname,
    PGPORT: connection.port,
    PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
    PGUSER: decodeURIComponent(connection.username),
    PGPASSWORD: decodeURIComponent(connection.password),
    PGOPTIONS: `-c search_path=${schema},public`,
    PGCONNECT_TIMEOUT: '10',
    PGTZ: 'UTC',
  };
  const args = ['-X', '--csv', '-v', 'ON_ERROR_STOP=1'];
  for (const [name, value] of Object.entries(variables)) {
    if (value !== undefined) {
      args.push('-v', `${name}=${value}`);
    }
  }
  args.push('-f', scriptPath);

  const child = spawn(psqlBin, args, { env });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.on('data', (chunk: string) => {
    stderr += chunk;
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  return { code, stdout, stderr };
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (quoted) {
      if (character !== '"') {
        field += character;
      } else if (line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = false;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      fields.push(field);
      field = '';
    } else {
      field += character;
    }
  }
  fields.push(field);
  return fields;
}

function parseBaselineCsv(stdout: string): BaselineRow[] {
  const lines = stdout.split(/\r?\n/).filter((line) => line.length > 0);
  const header = lines.shift();
  if (!header) {
    throw new Error('baseline script produced no output');
  }
  const columns = parseCsvLine(header);
  const expected = ['metric', 'granularity', 'bucket_start', 'd1', 'd2', 'd3', 'n'];
  if (columns.join(',') !== expected.join(',')) {
    throw new Error(`unexpected baseline columns: ${columns.join(',')}`);
  }
  return lines.map((line) => {
    const values = parseCsvLine(line);
    if (values.length !== expected.length) {
      throw new Error(`unexpected baseline row: ${line}`);
    }
    return {
      metric: values[0]!,
      granularity: values[1]!,
      bucketStart: values[2] === '' ? null : values[2]!,
      d1: values[3] === '' ? null : values[3]!,
      d2: values[4] === '' ? null : values[4]!,
      d3: values[5] === '' ? null : values[5]!,
      n: Number(values[6]),
    };
  });
}

/** Order-insensitive comparison helper; the exact ORDER BY is asserted apart. */
function canonical<T extends Record<string, unknown>>(rows: readonly T[]): string[] {
  return rows.map((row) => JSON.stringify(row)).sort();
}

function toDimRows(rows: readonly BaselineRow[]): DimRow[] {
  return rows.map((row) => ({
    metric: row.metric,
    d1: row.d1,
    d2: row.d2,
    d3: row.d3,
    n: row.n,
  }));
}

function toBucketRows(rows: readonly BaselineRow[]): BucketRow[] {
  return rows.map((row) => ({
    bucketStart: row.bucketStart,
    d1: row.d1,
    d2: row.d2,
    d3: row.d3,
    n: row.n,
  }));
}

async function insertUser(
  pool: Pool,
  organizationId: string,
  role: 'ADMIN' | 'MANAGER' | 'STAFF',
  label: string,
): Promise<string> {
  return insertRow(pool, 'users', {
    organization_id: organizationId,
    name: `Fixture name ${label}`,
    email: `${randomUUID()}@baseline-fixture.example.invalid`,
    password_hash: 'test-hash',
    role,
  });
}

type OrganizationFixture = {
  organizationId: string;
  adminId: string;
  managerId: string;
  staffId: string;
  customerId: string;
};

async function insertOrganization(pool: Pool, name: string): Promise<OrganizationFixture> {
  const organizationId = await insertRow(pool, 'organizations', {
    name,
    timezone: 'Europe/Istanbul',
  });
  const adminId = await insertUser(pool, organizationId, 'ADMIN', 'Admin');
  const managerId = await insertUser(pool, organizationId, 'MANAGER', 'Manager');
  const staffId = await insertUser(pool, organizationId, 'STAFF', 'Staff');
  const customerId = await insertRow(pool, 'customers', {
    organization_id: organizationId,
    name: 'Fixture Klinik',
    customer_type: 'clinic',
    status: 'active',
  });
  return { organizationId, adminId, managerId, staffId, customerId };
}

/**
 * Visit JobCard baseline columns. SALES_MEETING requires a non-null
 * engagement_kind (015), GENERAL_TASK must leave it NULL.
 */
function jobCardColumns(
  fixture: OrganizationFixture,
  input: {
    createdAt: string;
    status?: string;
    type?: 'SALES_MEETING' | 'GENERAL_TASK' | 'SALE';
    engagementKind?: string | null;
    titleSuffix: string;
  },
): Record<string, string | null> {
  return {
    organization_id: fixture.organizationId,
    type: input.type ?? 'SALES_MEETING',
    engagement_kind:
      input.engagementKind === undefined
        ? (input.type ?? 'SALES_MEETING') === 'SALES_MEETING'
          ? 'CUSTOMER_VISIT'
          : null
        : input.engagementKind,
    status: input.status ?? 'NEW',
    title: `Fixture visit FIXTURE-TEXT-TITLE-${input.titleSuffix}`,
    customer_id: fixture.customerId,
    assigned_to: fixture.staffId,
    created_by: fixture.managerId,
    created_at: input.createdAt,
  };
}

async function insertActivity(
  pool: Pool,
  fixture: OrganizationFixture,
  jobCardId: string,
  eventType: string,
  createdAt: string,
  metadata?: Record<string, unknown>,
): Promise<string> {
  return insertRow(pool, 'job_card_activity_logs', {
    organization_id: fixture.organizationId,
    job_card_id: jobCardId,
    actor_id: fixture.managerId,
    event_type: eventType,
    created_at: createdAt,
    ...(metadata === undefined ? {} : { metadata: JSON.stringify(metadata) }),
  });
}

async function insertClosedOffer(
  pool: Pool,
  fixture: OrganizationFixture,
  input: {
    jobCardId: string;
    state: 'DECLINED' | 'RELEASED';
    openedAt: string;
    closedAt: string;
    closeReason: string;
    closeText: string;
    suggestedSolution: string | null;
    /**
     * JOB-012 requires a concrete alternative time for RESCHEDULE_SELF
     * (076 job_card_assignment_offers_reschedule_proposal_check), so every
     * RESCHEDULE_SELF answer below carries one.
     */
    proposedScheduledAt?: string | null;
  },
): Promise<string> {
  return insertRow(pool, 'job_card_assignment_offers', {
    organization_id: fixture.organizationId,
    job_card_id: input.jobCardId,
    assignee_user_id: fixture.staffId,
    opened_at: input.openedAt,
    opened_reason: 'CREATE',
    opened_by: fixture.managerId,
    acceptance_due_at: input.openedAt,
    state: input.state,
    closed_at: input.closedAt,
    closed_by: fixture.staffId,
    close_reason: input.closeReason,
    close_text: input.closeText,
    suggested_solution: input.suggestedSolution,
    proposed_scheduled_at: input.proposedScheduledAt ?? null,
  });
}

async function insertChangeRequest(
  pool: Pool,
  fixture: OrganizationFixture,
  input: {
    jobCardId: string;
    requestedAt: string;
    reasonCode: string;
    jobStatusAtRequest: string;
    resolvedAt: string | null;
    resolution: string | null;
    resolutionNote: string | null;
    reportedMeetingAt?: string | null;
  },
): Promise<string> {
  return insertRow(pool, 'job_card_change_requests', {
    organization_id: fixture.organizationId,
    job_card_id: input.jobCardId,
    requested_by: fixture.staffId,
    requested_at: input.requestedAt,
    job_status_at_request: input.jobStatusAtRequest,
    reason_code: input.reasonCode,
    reason_text: 'Fixture reason text FIXTURE-TEXT-REASON',
    client_action_id: randomUUID(),
    state: input.resolvedAt === null ? 'OPEN' : 'CLOSED',
    resolution: input.resolution,
    resolved_by: input.resolvedAt === null ? null : fixture.managerId,
    resolved_at: input.resolvedAt,
    resolution_note: input.resolutionNote,
    reported_meeting_at: input.reportedMeetingAt ?? null,
  });
}

async function insertNotification(
  pool: Pool,
  fixture: OrganizationFixture,
  input: {
    recipientUserId: string;
    kind: string;
    realtimeEventType: string;
    jobCardId: string;
    sourceActivityId: string;
    createdAt: string;
    readAt: string | null;
    dismissedAt: string | null;
  },
): Promise<string> {
  // realtime_events carries array columns with a non-empty audience CHECK, and
  // the notification's recipient is the natural audience. Inserted directly
  // because the generic helper only binds scalar values.
  const realtimeEvent = await pool.query<{ id: string }>(
    `INSERT INTO realtime_events (
       organization_id, source_activity_id, event_type, entity_type, entity_id,
       actor_user_id, audience_roles, audience_user_ids, resource_keys, created_at
     ) VALUES ($1, $2, $3, 'job-card', $4, $5,
               ARRAY[]::VARCHAR(20)[], ARRAY[$6]::UUID[], ARRAY['jobs']::TEXT[], $7)
     RETURNING id::text AS id`,
    [
      fixture.organizationId,
      input.sourceActivityId,
      input.realtimeEventType,
      input.jobCardId,
      fixture.managerId,
      input.recipientUserId,
      input.createdAt,
    ],
  );
  const realtimeEventId = realtimeEvent.rows[0]!.id;
  return insertRow(pool, 'in_app_notifications', {
    organization_id: fixture.organizationId,
    recipient_user_id: input.recipientUserId,
    source_realtime_event_id: realtimeEventId,
    kind: input.kind,
    entity_type: 'job-card',
    entity_id: input.jobCardId,
    created_at: input.createdAt,
    read_at: input.readAt,
    dismissed_at: input.dismissedAt,
  });
}

/**
 * Target organization. Every metric owns at least one in-window row, plus the
 * boundary rows listed in `boundary` so the window half-open semantics are
 * provable from both sides.
 */
async function insertTargetFixture(pool: Pool): Promise<{
  fixture: OrganizationFixture;
  notificationId: string;
}> {
  const fixture = await insertOrganization(pool, 'Faz 1.4 baseline target organization');
  const { organizationId, adminId, managerId, staffId } = fixture;

  // 1. Accepted, then released: M0 (JOB_ACCEPTED) + M2 (RELEASED offer).
  const acceptedReleasedJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-02-23 08:00:00+03', titleSuffix: '1' }),
  });
  // Offer-less acceptance (NO_OFFER).
  const acceptedActivityId = await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-02-24 10:00:00+03',
  );
  // Window start edge: exact start_date 00:00:00+03 (inclusive) with OFFER metadata.
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-02-23 00:00:00+03',
    { offerId: randomUUID() },
  );
  // 1st of a month 00:30+03 (previous month in UTC) with JOB-012 TIME_PROPOSAL metadata.
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-03-01 00:30:00+03',
    {
      via: 'TIME_PROPOSAL',
      offerId: randomUUID(),
      proposalOfferId: randomUUID(),
      proposerId: staffId,
    },
  );
  // Monday 00:30+03 (Sunday in UTC) with OFFER metadata.
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-03-02 00:30:00+03',
    { offerId: randomUUID() },
  );
  // Window end edge: end_date 23:59:59+03 (inclusive) with TIME_PROPOSAL metadata.
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-03-08 23:59:59+03',
    {
      via: 'TIME_PROPOSAL',
      offerId: randomUUID(),
      proposalOfferId: randomUUID(),
      proposerId: staffId,
    },
  );
  await insertClosedOffer(pool, fixture, {
    jobCardId: acceptedReleasedJobId,
    state: 'RELEASED',
    openedAt: '2026-02-23 09:00:00+03',
    closedAt: '2026-02-26 12:00:00+03',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Fixture release text FIXTURE-TEXT-CLOSE-RELEASE',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-02-27 09:00:00+03',
  });
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ASSIGNMENT_RELEASED',
    '2026-02-26 12:00:00+03',
  );
  // 00:00 local on the day after end_date is EXCLUSIVE: it must not be counted.
  await insertActivity(
    pool,
    fixture,
    acceptedReleasedJobId,
    'JOB_ACCEPTED',
    '2026-03-09 00:00:00+03',
  );

  // 2. Declined WITH a suggested solution (M1 + M1A).
  const declinedWithSolutionJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-02-23 08:10:00+03', titleSuffix: '2' }),
  });
  await insertClosedOffer(pool, fixture, {
    jobCardId: declinedWithSolutionJobId,
    state: 'DECLINED',
    openedAt: '2026-02-23 09:10:00+03',
    closedAt: '2026-02-25 09:00:00+03',
    closeReason: 'ON_LEAVE',
    closeText: 'Fixture declined text A FIXTURE-TEXT-CLOSE-DECLINE-A',
    suggestedSolution: 'REASSIGN',
  });
  await insertActivity(
    pool,
    fixture,
    declinedWithSolutionJobId,
    'JOB_ASSIGNMENT_DECLINED',
    '2026-02-25 09:00:00+03',
  );

  /*
   * 3. Declined WITHOUT a suggested solution, on an INVALIDATED job.
   * head 081 forbids a DECLINED offer without close_text (065/076 closure
   * CHECK), so "with/without close_text" is not representable; the optional
   * dimension of a declined answer is suggested_solution, which is exercised
   * here as absent ('NONE').
   */
  const invalidatedJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-02-23 08:20:00+03', titleSuffix: '3' }),
    status: 'INVALIDATED',
    invalidated_at: '2026-03-01 10:00:00+03',
    invalidated_by: adminId,
    invalidation_reason_code: 'OTHER',
  });
  await insertClosedOffer(pool, fixture, {
    jobCardId: invalidatedJobId,
    state: 'DECLINED',
    openedAt: '2026-02-23 09:20:00+03',
    closedAt: '2026-02-25 09:30:00+03',
    closeReason: 'OUT_OF_TOWN',
    closeText: 'Fixture declined text B FIXTURE-TEXT-CLOSE-DECLINE-B',
    suggestedSolution: null,
  });
  await insertActivity(
    pool,
    fixture,
    invalidatedJobId,
    'JOB_ASSIGNMENT_DECLINED',
    '2026-02-25 09:30:00+03',
  );
  await insertActivity(pool, fixture, invalidatedJobId, 'JOB_ACCEPTED', '2026-03-01 09:00:00+03');

  // 4. Change request still open in the window (M3 opened only).
  const openRequestJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-23 08:30:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '4',
    }),
  });
  await insertChangeRequest(pool, fixture, {
    jobCardId: openRequestJobId,
    requestedAt: '2026-02-24 08:00:00+03',
    reasonCode: 'CUSTOMER_POSTPONED',
    jobStatusAtRequest: 'NEW',
    resolvedAt: null,
    resolution: null,
    resolutionNote: null,
  });

  // 5. Change request resolved ACKNOWLEDGED_ONLY with a note (M3 resolved).
  const resolvedRequestJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-23 08:40:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '5',
    }),
  });
  await insertChangeRequest(pool, fixture, {
    jobCardId: resolvedRequestJobId,
    requestedAt: '2026-02-24 09:00:00+03',
    reasonCode: 'WRONG_PRODUCT',
    jobStatusAtRequest: 'NEW',
    resolvedAt: '2026-02-27 15:00:00+03',
    resolution: 'ACKNOWLEDGED_ONLY',
    resolutionNote: 'Fixture resolution note FIXTURE-TEXT-RESOLUTION',
  });

  // 6. Revision on a job that CURRENTLY carries a follow-up proposal.
  const proposalJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-03-02 09:00:00+03', titleSuffix: '6' }),
    follow_up_proposed_at: '2026-03-02 10:00:00+03',
    follow_up_proposed_type: 'SALES_MEETING',
    follow_up_proposed_assignee: staffId,
    follow_up_proposal_instructions: 'Fixture proposal instructions FIXTURE-TEXT-PROPOSAL',
    follow_up_proposal_origin: 'SYSTEM',
    follow_up_proposed_by: managerId,
  });
  const revisionWithProposalActivityId = await insertActivity(
    pool,
    fixture,
    proposalJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-02 11:00:00+03',
  );
  // Requested inside the window, resolved AFTER it: proves M3 resolved uses
  // resolved_at, not requested_at.
  await insertChangeRequest(pool, fixture, {
    jobCardId: proposalJobId,
    requestedAt: '2026-03-05 09:00:00+03',
    reasonCode: 'CUSTOMER_CHANGED_MIND',
    jobStatusAtRequest: 'NEW',
    resolvedAt: '2026-03-09 00:05:00+03',
    resolution: 'CORRECTED',
    resolutionNote: null,
  });

  // 7. Revision on a job WITHOUT a proposal (keeps the proxy metric honest).
  const revisionWithoutProposalJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-03-02 09:10:00+03', titleSuffix: '7' }),
  });
  await insertActivity(
    pool,
    fixture,
    revisionWithoutProposalJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-03 11:00:00+03',
  );

  // 8. Approval withdrawn (M4B), paired revision (visit + SALE both moved = 2
  // activity rows / 1 decision), visit-only pair (1 activity row / 1 decision),
  // and a non-pair SALE revision (1 activity row / 1 decision).
  const withdrawnJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-03 09:00:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '8',
    }),
  });
  await insertActivity(
    pool,
    fixture,
    withdrawnJobId,
    'JOB_APPROVAL_WITHDRAWN',
    '2026-03-04 09:00:00+03',
  );
  const saleJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-03 09:30:00+03',
      type: 'SALE',
      titleSuffix: '8S',
    }),
    sale_source_visit_id: proposalJobId,
  });
  await insertActivity(
    pool,
    fixture,
    proposalJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-03 12:00:00+03',
    { pair: true, linkedJobCardId: saleJobId },
  );
  await insertActivity(
    pool,
    fixture,
    saleJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-03 12:00:00+03',
    { pair: true, linkedJobCardId: proposalJobId },
  );
  // Pair where only the visit moved (no activity row written on saleJobId).
  await insertActivity(
    pool,
    fixture,
    revisionWithoutProposalJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-03 13:00:00+03',
    { pair: true, linkedJobCardId: saleJobId },
  );
  // Non-pair SALE revision: counts as a decision.
  await insertActivity(
    pool,
    fixture,
    saleJobId,
    'JOB_REVISION_REQUESTED',
    '2026-03-04 12:00:00+03',
  );

  // 9. Cancelled job (M4C and the C0 CANCELLED class).
  const cancelledJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-04 09:00:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '9',
    }),
    status: 'CANCELLED',
    cancelled_at: '2026-03-05 10:00:00+03',
    cancelled_by: managerId,
    cancel_reason: 'Fixture cancel reason FIXTURE-TEXT-CANCEL',
  });
  const cancelledActivityId = await insertActivity(
    pool,
    fixture,
    cancelledJobId,
    'JOB_CANCELLED',
    '2026-03-05 10:00:00+03',
  );

  // 10. Linked follow-up child (D2, non-replacement) + replacement follow-up visit (D2, replacement).
  await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-02 12:00:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: '10',
    }),
    source_job_card_id: acceptedReleasedJobId,
    follow_up_instructions: 'Fixture follow-up instructions FIXTURE-TEXT-FOLLOW-UP',
  });
  const replacementVisitJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-04 11:00:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: '10R',
    }),
    source_job_card_id: acceptedReleasedJobId,
    follow_up_instructions: 'Fixture replacement follow-up FIXTURE-TEXT-FOLLOW-UP',
  });
  await insertActivity(
    pool,
    fixture,
    replacementVisitJobId,
    'JOB_CREATED',
    '2026-03-04 11:00:00+03',
    { replacesJobCardId: cancelledJobId },
  );

  // 11. Recorded JOB-009 cycle end (D3), plus an INVALIDATED cancelled card with a cycle-end reason (M4C + D3).
  await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-26 09:00:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: '11',
    }),
    status: 'CANCELLED',
    cancelled_at: '2026-03-03 14:00:00+03',
    cancelled_by: managerId,
    cancel_reason: 'Fixture cycle cancel reason FIXTURE-TEXT-CANCEL-CYCLE',
    follow_up_cycle_end_reason: 'NOT_INTERESTED',
  });
  const invalidatedCycleEndJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-26 09:30:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: '11I',
    }),
    status: 'INVALIDATED',
    invalidated_at: '2026-03-04 10:00:00+03',
    invalidated_by: adminId,
    invalidation_reason_code: 'OTHER',
    cancelled_at: '2026-03-03 15:00:00+03',
    cancelled_by: managerId,
    cancel_reason: 'Fixture invalidated cycle cancel reason FIXTURE-TEXT-CANCEL-CYCLE',
    follow_up_cycle_end_reason: 'WORKS_WITH_COMPETITOR',
  });
  await insertActivity(
    pool,
    fixture,
    invalidatedCycleEndJobId,
    'JOB_CANCELLED',
    '2026-03-03 15:00:00+03',
  );

  // 12. Before-window boundary: 23:59 local the day before start_date.
  const beforeWindowJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-22 23:50:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '12',
    }),
  });
  await insertActivity(pool, fixture, beforeWindowJobId, 'JOB_ACCEPTED', '2026-02-22 23:59:00+03');
  await insertClosedOffer(pool, fixture, {
    jobCardId: beforeWindowJobId,
    state: 'DECLINED',
    openedAt: '2026-02-22 22:00:00+03',
    closedAt: '2026-02-22 23:59:30+03',
    closeReason: 'OTHER',
    closeText: 'Fixture boundary text FIXTURE-TEXT-CLOSE-BEFORE',
    suggestedSolution: 'MANAGEMENT_DECIDES',
  });
  await insertChangeRequest(pool, fixture, {
    jobCardId: beforeWindowJobId,
    requestedAt: '2026-02-22 23:58:00+03',
    reasonCode: 'OTHER',
    jobStatusAtRequest: 'NEW',
    resolvedAt: null,
    resolution: null,
    resolutionNote: null,
  });

  // 13. After-window job and offer: created and closed past end_date.
  const afterWindowJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-09 00:10:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: '13',
    }),
  });
  await insertClosedOffer(pool, fixture, {
    jobCardId: afterWindowJobId,
    state: 'RELEASED',
    openedAt: '2026-03-08 22:00:00+03',
    closedAt: '2026-03-09 00:15:00+03',
    closeReason: 'TOO_FAR',
    closeText: 'Fixture boundary text FIXTURE-TEXT-CLOSE-AFTER',
    suggestedSolution: 'REASSIGN',
  });

  // Notifications: one unread, one read, one read AND dismissed.
  const unreadNotificationId = await insertNotification(pool, fixture, {
    recipientUserId: managerId,
    kind: 'job.assigned',
    realtimeEventType: 'job.accepted',
    jobCardId: acceptedReleasedJobId,
    sourceActivityId: acceptedActivityId,
    createdAt: '2026-02-24 10:00:30+03',
    readAt: null,
    dismissedAt: null,
  });
  await insertNotification(pool, fixture, {
    recipientUserId: staffId,
    kind: 'job.revision_requested',
    realtimeEventType: 'job.revision_requested',
    jobCardId: proposalJobId,
    sourceActivityId: revisionWithProposalActivityId,
    createdAt: '2026-03-02 11:00:30+03',
    readAt: '2026-03-02 12:00:00+03',
    dismissedAt: null,
  });
  await insertNotification(pool, fixture, {
    recipientUserId: staffId,
    kind: 'job.cancelled',
    realtimeEventType: 'job.cancelled',
    jobCardId: cancelledJobId,
    sourceActivityId: cancelledActivityId,
    createdAt: '2026-03-05 10:00:30+03',
    readAt: '2026-03-05 11:00:00+03',
    dismissedAt: '2026-03-05 11:30:00+03',
  });

  // One delivered web push row (N2).
  const sessionId = await insertRow(pool, 'sessions', {
    user_id: staffId,
    token_hash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
    expires_at: '2027-02-01 00:00:00+03',
    created_at: '2026-02-01 00:00:00+03',
  });
  const subscriptionId = await insertRow(pool, 'web_push_subscriptions', {
    organization_id: organizationId,
    recipient_user_id: staffId,
    session_id: sessionId,
    endpoint: 'https://push.baseline-fixture.invalid/endpoint',
    endpoint_hash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
    p256dh: 'baseline-fixture-p256dh',
    auth: 'baseline-fixture-auth',
    vapid_public_key_fingerprint:
      randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
  });
  await insertRow(pool, 'web_push_deliveries', {
    organization_id: organizationId,
    notification_id: unreadNotificationId,
    subscription_id: subscriptionId,
    state: 'DELIVERED',
    delivered_at: '2026-02-24 10:01:00+03',
    created_at: '2026-02-24 10:00:40+03',
  });

  return { fixture, notificationId: unreadNotificationId };
}

/**
 * Second organization with one in-window row for every metric. If any subquery
 * lost its organization_id filter, the target totals below would change.
 */
async function insertOtherOrganizationFixture(pool: Pool): Promise<void> {
  const fixture = await insertOrganization(pool, 'Faz 1.4 baseline other organization');
  const { organizationId, managerId, staffId } = fixture;

  const jobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, { createdAt: '2026-02-24 09:00:00+03', titleSuffix: 'B1' }),
    follow_up_proposed_at: '2026-03-02 10:00:00+03',
    follow_up_proposed_type: 'SALES_MEETING',
    follow_up_proposed_assignee: staffId,
    follow_up_proposal_instructions: 'Fixture proposal instructions FIXTURE-TEXT-PROPOSAL',
    follow_up_proposal_origin: 'STAFF_ADJUSTED',
    follow_up_proposed_by: managerId,
  });
  const acceptedActivityId = await insertActivity(
    pool,
    fixture,
    jobId,
    'JOB_ACCEPTED',
    '2026-02-24 10:00:00+03',
  );
  await insertClosedOffer(pool, fixture, {
    jobCardId: jobId,
    state: 'DECLINED',
    openedAt: '2026-02-24 09:30:00+03',
    closedAt: '2026-02-25 09:00:00+03',
    closeReason: 'ON_LEAVE',
    closeText: 'Fixture declined text FIXTURE-TEXT-CLOSE-OTHER',
    suggestedSolution: 'REASSIGN',
  });
  await insertActivity(pool, fixture, jobId, 'JOB_ASSIGNMENT_DECLINED', '2026-02-25 09:00:00+03');
  await insertClosedOffer(pool, fixture, {
    jobCardId: jobId,
    state: 'RELEASED',
    openedAt: '2026-02-25 10:00:00+03',
    closedAt: '2026-02-26 09:00:00+03',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Fixture release text FIXTURE-TEXT-CLOSE-OTHER',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-02-27 09:00:00+03',
  });
  await insertActivity(pool, fixture, jobId, 'JOB_ASSIGNMENT_RELEASED', '2026-02-26 09:00:00+03');
  await insertActivity(pool, fixture, jobId, 'JOB_REVISION_REQUESTED', '2026-03-02 11:00:00+03');
  await insertActivity(pool, fixture, jobId, 'JOB_APPROVAL_WITHDRAWN', '2026-03-03 11:00:00+03');
  await insertChangeRequest(pool, fixture, {
    jobCardId: jobId,
    requestedAt: '2026-02-24 08:00:00+03',
    reasonCode: 'OTHER',
    jobStatusAtRequest: 'NEW',
    resolvedAt: null,
    resolution: null,
    resolutionNote: null,
  });

  const cancelledJobId = await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-01 09:00:00+03',
      type: 'GENERAL_TASK',
      titleSuffix: 'B2',
    }),
    status: 'CANCELLED',
    cancelled_at: '2026-03-02 09:00:00+03',
    cancelled_by: managerId,
    cancel_reason: 'Fixture cancel reason FIXTURE-TEXT-CANCEL-OTHER',
  });
  await insertActivity(pool, fixture, cancelledJobId, 'JOB_CANCELLED', '2026-03-02 09:00:00+03');
  await insertChangeRequest(pool, fixture, {
    jobCardId: cancelledJobId,
    requestedAt: '2026-02-25 09:00:00+03',
    reasonCode: 'CUSTOMER_POSTPONED',
    jobStatusAtRequest: 'NEW',
    resolvedAt: '2026-02-28 09:00:00+03',
    resolution: 'ACKNOWLEDGED_ONLY',
    resolutionNote: 'Fixture resolution note FIXTURE-TEXT-RESOLUTION-OTHER',
  });

  await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-03-02 12:00:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: 'B3',
    }),
    source_job_card_id: jobId,
    follow_up_instructions: 'Fixture follow-up instructions FIXTURE-TEXT-FOLLOW-UP-OTHER',
  });

  await insertRow(pool, 'job_cards', {
    ...jobCardColumns(fixture, {
      createdAt: '2026-02-26 09:00:00+03',
      engagementKind: 'FOLLOW_UP',
      titleSuffix: 'B4',
    }),
    status: 'CANCELLED',
    cancelled_at: '2026-03-03 14:00:00+03',
    cancelled_by: managerId,
    cancel_reason: 'Fixture cycle cancel reason FIXTURE-TEXT-CANCEL-CYCLE-OTHER',
    follow_up_cycle_end_reason: 'OTHER',
  });

  const otherNotificationId = await insertNotification(pool, fixture, {
    recipientUserId: managerId,
    kind: 'job.assigned',
    realtimeEventType: 'job.accepted',
    jobCardId: jobId,
    sourceActivityId: acceptedActivityId,
    createdAt: '2026-03-02 10:00:30+03',
    readAt: null,
    dismissedAt: null,
  });
  const sessionId = await insertRow(pool, 'sessions', {
    user_id: staffId,
    token_hash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
    expires_at: '2027-02-01 00:00:00+03',
    created_at: '2026-02-01 00:00:00+03',
  });
  const subscriptionId = await insertRow(pool, 'web_push_subscriptions', {
    organization_id: organizationId,
    recipient_user_id: staffId,
    session_id: sessionId,
    endpoint: 'https://push.baseline-fixture.invalid/other-endpoint',
    endpoint_hash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
    p256dh: 'baseline-fixture-p256dh',
    auth: 'baseline-fixture-auth',
    vapid_public_key_fingerprint:
      randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '').slice(0, 32),
  });
  await insertRow(pool, 'web_push_deliveries', {
    organization_id: organizationId,
    notification_id: otherNotificationId,
    subscription_id: subscriptionId,
    state: 'PENDING',
    created_at: '2026-03-02 10:00:40+03',
  });
}

/** Documented emission order; every metric must appear exactly once here. */
const EXPECTED_METRIC_ORDER = [
  'M0_assignment_accepted_events',
  'M1_assignment_declined',
  'M1_assignment_declined_close_text_present',
  'M2_assignment_released',
  'M1A_activity_declined',
  'M2A_activity_released',
  'M3_change_requests_opened',
  'M3_change_requests_resolved',
  'M4_revision_requested_activity_rows',
  'M4_revision_decisions',
  'M4B_approval_withdrawn_activity_rows',
  'M4B_approval_withdrawal_decisions',
  'M4C_job_cancelled',
  'PROXY_revision_on_job_with_current_proposal',
  'D1_jobs_with_current_proposal',
  'D2_follow_up_jobs_opened',
  'D3_job009_cycle_end_decisions',
  'N1_in_app_notifications',
  'N2_web_push_deliveries',
  'C0_jobs_created',
  'Q_pair_sale_rows_without_visit_row',
];

/** Exact expected 'total' rows for the target organization. */
const EXPECTED_TOTALS: DimRow[] = [
  { metric: 'M0_assignment_accepted_events', d1: 'false', d2: 'NO_OFFER', d3: null, n: 1 },
  { metric: 'M0_assignment_accepted_events', d1: 'false', d2: 'OFFER', d3: null, n: 2 },
  { metric: 'M0_assignment_accepted_events', d1: 'false', d2: 'TIME_PROPOSAL', d3: null, n: 2 },
  { metric: 'M0_assignment_accepted_events', d1: 'true', d2: 'NO_OFFER', d3: null, n: 1 },
  {
    metric: 'M1_assignment_declined',
    d1: 'ON_LEAVE',
    d2: 'REASSIGN',
    d3: 'false',
    n: 1,
  },
  {
    metric: 'M1_assignment_declined',
    d1: 'OUT_OF_TOWN',
    d2: 'NOT_RECORDED',
    d3: 'true',
    n: 1,
  },
  {
    metric: 'M1_assignment_declined_close_text_present',
    d1: 'true',
    d2: null,
    d3: null,
    n: 2,
  },
  {
    metric: 'M2_assignment_released',
    d1: 'SCHEDULE_CONFLICT',
    d2: 'RESCHEDULE_SELF',
    d3: 'false',
    n: 1,
  },
  { metric: 'M1A_activity_declined', d1: 'false', d2: null, d3: null, n: 1 },
  { metric: 'M1A_activity_declined', d1: 'true', d2: null, d3: null, n: 1 },
  { metric: 'M2A_activity_released', d1: 'false', d2: null, d3: null, n: 1 },
  {
    metric: 'M3_change_requests_opened',
    d1: 'CUSTOMER_CHANGED_MIND',
    d2: 'NEW',
    d3: 'false',
    n: 1,
  },
  {
    metric: 'M3_change_requests_opened',
    d1: 'CUSTOMER_POSTPONED',
    d2: 'NEW',
    d3: 'false',
    n: 1,
  },
  {
    metric: 'M3_change_requests_opened',
    d1: 'WRONG_PRODUCT',
    d2: 'NEW',
    d3: 'false',
    n: 1,
  },
  {
    metric: 'M3_change_requests_resolved',
    d1: 'ACKNOWLEDGED_ONLY',
    d2: 'true',
    d3: 'false',
    n: 1,
  },
  {
    metric: 'M4_revision_requested_activity_rows',
    d1: 'false',
    d2: 'false',
    d3: 'SALE',
    n: 1,
  },
  {
    metric: 'M4_revision_requested_activity_rows',
    d1: 'false',
    d2: 'false',
    d3: 'SALES_MEETING',
    n: 2,
  },
  {
    metric: 'M4_revision_requested_activity_rows',
    d1: 'false',
    d2: 'true',
    d3: 'SALE',
    n: 1,
  },
  {
    metric: 'M4_revision_requested_activity_rows',
    d1: 'false',
    d2: 'true',
    d3: 'SALES_MEETING',
    n: 2,
  },
  { metric: 'M4_revision_decisions', d1: 'false', d2: 'false', d3: null, n: 3 },
  { metric: 'M4_revision_decisions', d1: 'false', d2: 'true', d3: null, n: 2 },
  {
    metric: 'M4B_approval_withdrawn_activity_rows',
    d1: 'false',
    d2: 'false',
    d3: 'GENERAL_TASK',
    n: 1,
  },
  { metric: 'M4B_approval_withdrawal_decisions', d1: 'false', d2: 'false', d3: null, n: 1 },
  { metric: 'M4C_job_cancelled', d1: 'GENERAL_TASK', d2: 'false', d3: null, n: 1 },
  { metric: 'M4C_job_cancelled', d1: 'SALES_MEETING', d2: 'true', d3: null, n: 1 },
  {
    metric: 'PROXY_revision_on_job_with_current_proposal',
    d1: 'false',
    d2: 'false',
    d3: null,
    n: 1,
  },
  {
    metric: 'PROXY_revision_on_job_with_current_proposal',
    d1: 'false',
    d2: 'true',
    d3: null,
    n: 1,
  },
  {
    metric: 'D1_jobs_with_current_proposal',
    d1: 'SALES_MEETING',
    d2: 'SYSTEM',
    d3: 'false',
    n: 1,
  },
  { metric: 'D2_follow_up_jobs_opened', d1: 'SALES_MEETING', d2: 'false', d3: 'false', n: 1 },
  { metric: 'D2_follow_up_jobs_opened', d1: 'SALES_MEETING', d2: 'false', d3: 'true', n: 1 },
  {
    metric: 'D3_job009_cycle_end_decisions',
    d1: 'NOT_INTERESTED',
    d2: 'false',
    d3: null,
    n: 1,
  },
  {
    metric: 'D3_job009_cycle_end_decisions',
    d1: 'WORKS_WITH_COMPETITOR',
    d2: 'true',
    d3: null,
    n: 1,
  },
  { metric: 'N1_in_app_notifications', d1: 'job.assigned', d2: 'unread', d3: null, n: 1 },
  { metric: 'N1_in_app_notifications', d1: 'job.cancelled', d2: 'dismissed', d3: null, n: 1 },
  {
    metric: 'N1_in_app_notifications',
    d1: 'job.revision_requested',
    d2: 'read',
    d3: null,
    n: 1,
  },
  { metric: 'N2_web_push_deliveries', d1: 'DELIVERED', d2: null, d3: null, n: 1 },
  { metric: 'C0_jobs_created', d1: 'GENERAL_TASK', d2: 'CANCELLED', d3: null, n: 1 },
  { metric: 'C0_jobs_created', d1: 'GENERAL_TASK', d2: 'OTHER', d3: null, n: 3 },
  { metric: 'C0_jobs_created', d1: 'SALE', d2: 'OTHER', d3: null, n: 1 },
  { metric: 'C0_jobs_created', d1: 'SALES_MEETING', d2: 'CANCELLED', d3: null, n: 1 },
  { metric: 'C0_jobs_created', d1: 'SALES_MEETING', d2: 'INVALIDATED', d3: null, n: 2 },
  { metric: 'C0_jobs_created', d1: 'SALES_MEETING', d2: 'OTHER', d3: null, n: 6 },
  { metric: 'Q_pair_sale_rows_without_visit_row', d1: null, d2: null, d3: null, n: 0 },
];

describe.skipIf(!databaseUrl)('Faz 1.4 aggregate-only baseline SQL', () => {
  it('emits exact counts on a two-organization fixture and changes no row', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.head).not.toBeNull();
    expect(catalog.head!.number).toBeGreaterThanOrEqual(VERIFIED_HEAD_NUMBER);
    expect(catalog.entries.some((entry) => entry.number === VERIFIED_HEAD_NUMBER)).toBe(true);

    await withSchema(async (pool, schema) => {
      await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      });

      const { fixture } = await insertTargetFixture(pool);
      await insertOtherOrganizationFixture(pool);

      const before = await tableFingerprints(pool);
      expect(before.job_cards).not.toBe('empty');
      expect(before.in_app_notifications).not.toBe('empty');
      expect(before.web_push_deliveries).not.toBe('empty');

      const run = await runBaselineScript(schema, {
        org_id: fixture.organizationId,
        start_date: WINDOW_START_DATE,
        end_date: WINDOW_END_DATE,
      });
      expect(run.stderr).toBe('');
      expect(run.code).toBe(0);

      // Optional operator evidence: an explicit path receives this run's exact
      // aggregate. Nothing is written when the variable is unset, and the path
      // is expected to live outside the repository.
      const csvOut = process.env.FAZ14_BASELINE_CSV_OUT;
      if (csvOut) {
        await writeFile(csvOut, run.stdout, 'utf8');
      }

      const rows = parseBaselineCsv(run.stdout);
      expect(rows.length).toBeGreaterThan(0);

      // Exactly one result set: the CSV is the aggregate header plus data rows,
      // with no command tag (BEGIN/SET/ROLLBACK) and no second header.
      const stdoutLines = run.stdout.split('\n').filter((line) => line.length > 0);
      expect(stdoutLines[0]).toBe('metric,granularity,bucket_start,d1,d2,d3,n');
      expect(stdoutLines.filter((line) => line === 'metric,granularity,bucket_start,d1,d2,d3,n'))
        .toHaveLength(1);
      expect(run.stdout).not.toMatch(/^(BEGIN|SET|ROLLBACK)$/m);

      // --- A. one row per (metric, granularity, bucket, dims); totals first ---
      const totals = rows.filter((row) => row.granularity === 'total');
      const weeks = rows.filter((row) => row.granularity === 'week');
      const months = rows.filter((row) => row.granularity === 'month');
      expect(totals.length).toBe(EXPECTED_TOTALS.length);
      expect(weeks.length).toBeGreaterThan(0);
      expect(months.length).toBeGreaterThan(0);
      for (const row of totals) {
        expect(row.bucketStart).toBeNull();
      }
      for (const row of [...weeks, ...months]) {
        expect(row.bucketStart).not.toBeNull();
      }

      // --- B. exact 'total' rows for every metric ---
      expect(canonical(toDimRows(totals))).toEqual(canonical(EXPECTED_TOTALS));

      // --- C. deterministic, documented metric order ---
      expect([...new Set(totals.map((row) => row.metric))]).toEqual(EXPECTED_METRIC_ORDER);
      expect(totals.map((row) => row.metric)).toEqual(
        EXPECTED_METRIC_ORDER.flatMap((metric) =>
          totals.filter((row) => row.metric === metric).map(() => metric),
        ),
      );
      // ORDER BY is metric_rank, then granularity, then bucket, so buckets are
      // non-decreasing within each (metric, granularity) group — not globally.
      for (const bucketRows of [weeks, months]) {
        for (const metric of EXPECTED_METRIC_ORDER) {
          const starts = bucketRows
            .filter((row) => row.metric === metric)
            .map((row) => row.bucketStart!);
          expect(starts, metric).toEqual([...starts].sort());
        }
      }

      // --- D. Europe/Istanbul week and month buckets (tested under PGTZ=UTC) ---
      expect(
        canonical(
          toBucketRows(weeks.filter((row) => row.metric === 'M0_assignment_accepted_events')),
        ),
      ).toEqual(
        canonical([
          { bucketStart: FIRST_WEEK, d1: 'false', d2: 'NO_OFFER', d3: null, n: 1 },
          { bucketStart: FIRST_WEEK, d1: 'false', d2: 'OFFER', d3: null, n: 1 },
          { bucketStart: FIRST_WEEK, d1: 'false', d2: 'TIME_PROPOSAL', d3: null, n: 1 },
          { bucketStart: FIRST_WEEK, d1: 'true', d2: 'NO_OFFER', d3: null, n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'OFFER', d3: null, n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'TIME_PROPOSAL', d3: null, n: 1 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(months.filter((row) => row.metric === 'M0_assignment_accepted_events')),
        ),
      ).toEqual(
        canonical([
          { bucketStart: FIRST_MONTH, d1: 'false', d2: 'NO_OFFER', d3: null, n: 1 },
          { bucketStart: FIRST_MONTH, d1: 'false', d2: 'OFFER', d3: null, n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'OFFER', d3: null, n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'TIME_PROPOSAL', d3: null, n: 2 },
          { bucketStart: SECOND_MONTH, d1: 'true', d2: 'NO_OFFER', d3: null, n: 1 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(weeks.filter((row) => row.metric === 'M1_assignment_declined')),
        ),
      ).toEqual(
        canonical([
          { bucketStart: FIRST_WEEK, d1: 'ON_LEAVE', d2: 'REASSIGN', d3: 'false', n: 1 },
          { bucketStart: FIRST_WEEK, d1: 'OUT_OF_TOWN', d2: 'NOT_RECORDED', d3: 'true', n: 1 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(
            weeks.filter((row) => row.metric === 'M4_revision_requested_activity_rows'),
          ),
        ),
      ).toEqual(
        canonical([
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'false', d3: 'SALE', n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'false', d3: 'SALES_MEETING', n: 2 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'true', d3: 'SALE', n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'true', d3: 'SALES_MEETING', n: 2 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(
            months.filter((row) => row.metric === 'M4_revision_requested_activity_rows'),
          ),
        ),
      ).toEqual(
        canonical([
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'false', d3: 'SALE', n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'false', d3: 'SALES_MEETING', n: 2 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'true', d3: 'SALE', n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'true', d3: 'SALES_MEETING', n: 2 },
        ]),
      );
      expect(
        canonical(toBucketRows(weeks.filter((row) => row.metric === 'M4_revision_decisions'))),
      ).toEqual(
        canonical([
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'false', d3: null, n: 3 },
          { bucketStart: SECOND_WEEK, d1: 'false', d2: 'true', d3: null, n: 2 },
        ]),
      );
      expect(
        canonical(toBucketRows(months.filter((row) => row.metric === 'M4_revision_decisions'))),
      ).toEqual(
        canonical([
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'false', d3: null, n: 3 },
          { bucketStart: SECOND_MONTH, d1: 'false', d2: 'true', d3: null, n: 2 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(weeks.filter((row) => row.metric === 'C0_jobs_created')),
        ),
      ).toEqual(
        canonical([
          { bucketStart: FIRST_WEEK, d1: 'GENERAL_TASK', d2: 'OTHER', d3: null, n: 2 },
          { bucketStart: FIRST_WEEK, d1: 'SALES_MEETING', d2: 'CANCELLED', d3: null, n: 1 },
          { bucketStart: FIRST_WEEK, d1: 'SALES_MEETING', d2: 'INVALIDATED', d3: null, n: 2 },
          { bucketStart: FIRST_WEEK, d1: 'SALES_MEETING', d2: 'OTHER', d3: null, n: 2 },
          { bucketStart: SECOND_WEEK, d1: 'GENERAL_TASK', d2: 'CANCELLED', d3: null, n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'GENERAL_TASK', d2: 'OTHER', d3: null, n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'SALE', d2: 'OTHER', d3: null, n: 1 },
          { bucketStart: SECOND_WEEK, d1: 'SALES_MEETING', d2: 'OTHER', d3: null, n: 4 },
        ]),
      );
      expect(
        canonical(
          toBucketRows(months.filter((row) => row.metric === 'C0_jobs_created')),
        ),
      ).toEqual(
        canonical([
          { bucketStart: FIRST_MONTH, d1: 'GENERAL_TASK', d2: 'OTHER', d3: null, n: 2 },
          { bucketStart: FIRST_MONTH, d1: 'SALES_MEETING', d2: 'CANCELLED', d3: null, n: 1 },
          { bucketStart: FIRST_MONTH, d1: 'SALES_MEETING', d2: 'INVALIDATED', d3: null, n: 2 },
          { bucketStart: FIRST_MONTH, d1: 'SALES_MEETING', d2: 'OTHER', d3: null, n: 2 },
          { bucketStart: SECOND_MONTH, d1: 'GENERAL_TASK', d2: 'CANCELLED', d3: null, n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'GENERAL_TASK', d2: 'OTHER', d3: null, n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'SALE', d2: 'OTHER', d3: null, n: 1 },
          { bucketStart: SECOND_MONTH, d1: 'SALES_MEETING', d2: 'OTHER', d3: null, n: 4 },
        ]),
      );

      // --- E. every bucketed row is accounted for by the matching total ---
      const sumByMetric = (list: readonly BaselineRow[]): Map<string, number> => {
        const sums = new Map<string, number>();
        for (const row of list) {
          sums.set(row.metric, (sums.get(row.metric) ?? 0) + row.n);
        }
        return sums;
      };
      const totalByMetric = sumByMetric(totals);
      expect(totalByMetric.size).toBe(EXPECTED_METRIC_ORDER.length);
      const nonZeroTotalByMetric = new Map(
        [...totalByMetric.entries()].filter(([, value]) => value > 0),
      );
      expect(sumByMetric(weeks)).toEqual(nonZeroTotalByMetric);
      expect(sumByMetric(months)).toEqual(nonZeroTotalByMetric);

      // --- F. output privacy: counts and enum codes only ---
      expect(run.stdout).not.toMatch(UUID_PATTERN);
      for (const marker of FREE_TEXT_MARKERS) {
        expect(run.stdout, marker).not.toContain(marker);
      }

      // --- G. the read-only run left every row content identical ---
      expect(await tableFingerprints(pool)).toEqual(before);
    });
  });

  it('reports Q_pair_sale_rows_without_visit_row = 1 when a SALE pair row lacks a matching visit row', async () => {
    await withSchema(async (pool, schema) => {
      await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      });
      const fixture = await insertOrganization(pool, 'Faz 1.4 orphan pair sale test organization');
      const visitId = await insertRow(pool, 'job_cards', {
        ...jobCardColumns(fixture, { createdAt: '2026-03-01 09:00:00+03', titleSuffix: 'Q1' }),
      });
      const saleId = await insertRow(pool, 'job_cards', {
        ...jobCardColumns(fixture, {
          createdAt: '2026-03-01 09:10:00+03',
          type: 'SALE',
          titleSuffix: 'Q2',
        }),
        sale_source_visit_id: visitId,
      });
      await insertActivity(
        pool,
        fixture,
        saleId,
        'JOB_REVISION_REQUESTED',
        '2026-03-02 10:00:00+03',
        { pair: true, linkedJobCardId: visitId },
      );

      const run = await runBaselineScript(schema, {
        org_id: fixture.organizationId,
        start_date: WINDOW_START_DATE,
        end_date: WINDOW_END_DATE,
      });
      expect(run.stderr).toBe('');
      expect(run.code).toBe(0);

      const rows = parseBaselineCsv(run.stdout);
      const qTotals = rows.filter(
        (row) => row.metric === 'Q_pair_sale_rows_without_visit_row' && row.granularity === 'total',
      );
      expect(toDimRows(qTotals)).toEqual([
        {
          metric: 'Q_pair_sale_rows_without_visit_row',
          d1: 'JOB_REVISION_REQUESTED',
          d2: null,
          d3: null,
          n: 1,
        },
      ]);
    });
  });

  it('emits n=0 total rows for every metric on an empty window and no zero week/month rows', async () => {
    await withSchema(async (pool, schema) => {
      await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      });
      const fixture = await insertOrganization(pool, 'Faz 1.4 empty window organization');

      const run = await runBaselineScript(schema, {
        org_id: fixture.organizationId,
        start_date: '2026-01-05',
        end_date: '2026-01-11',
      });
      expect(run.stderr).toBe('');
      expect(run.code).toBe(0);

      const rows = parseBaselineCsv(run.stdout);
      const totals = rows.filter((row) => row.granularity === 'total');
      const weeks = rows.filter((row) => row.granularity === 'week');
      const months = rows.filter((row) => row.granularity === 'month');

      expect(totals.map((row) => row.metric)).toEqual(EXPECTED_METRIC_ORDER);
      for (const row of totals) {
        expect(row.bucketStart).toBeNull();
        expect(row.d1).toBeNull();
        expect(row.d2).toBeNull();
        expect(row.d3).toBeNull();
        expect(row.n).toBe(0);
      }
      expect(weeks).toEqual([]);
      expect(months).toEqual([]);
    });
  });

  it('counts a change request closed as MEETING_HELD under resolution MEETING_HELD in M3_change_requests_resolved', async () => {
    await withSchema(async (pool, schema) => {
      await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      });
      const fixture = await insertOrganization(pool, 'Faz 1.4 MEETING_HELD baseline organization');
      const jobId = await insertRow(pool, 'job_cards', {
        ...jobCardColumns(fixture, {
          createdAt: '2026-02-23 09:00:00+03',
          type: 'SALES_MEETING',
          status: 'ACCEPTED',
          titleSuffix: 'MH1',
        }),
        accepted_at: '2026-02-23 09:30:00+03',
        accepted_by: fixture.staffId,
      });
      await insertChangeRequest(pool, fixture, {
        jobCardId: jobId,
        requestedAt: '2026-02-24 10:00:00+03',
        reasonCode: 'CUSTOMER_POSTPONED',
        jobStatusAtRequest: 'ACCEPTED',
        resolvedAt: '2026-02-27 15:00:00+03',
        resolution: 'MEETING_HELD',
        resolutionNote: null,
        reportedMeetingAt: '2026-02-27 14:30:00+03',
      });

      const run = await runBaselineScript(schema, {
        org_id: fixture.organizationId,
        start_date: WINDOW_START_DATE,
        end_date: WINDOW_END_DATE,
      });
      expect(run.stderr).toBe('');
      expect(run.code).toBe(0);

      const rows = parseBaselineCsv(run.stdout);
      const m3ResolvedTotals = rows.filter(
        (row) => row.metric === 'M3_change_requests_resolved' && row.granularity === 'total',
      );
      expect(toDimRows(m3ResolvedTotals)).toEqual([
        {
          metric: 'M3_change_requests_resolved',
          d1: 'MEETING_HELD',
          d2: 'false',
          d3: 'false',
          n: 1,
        },
      ]);
      const m3ResolvedWeeks = rows.filter(
        (row) => row.metric === 'M3_change_requests_resolved' && row.granularity === 'week',
      );
      expect(toBucketRows(m3ResolvedWeeks)).toEqual([
        {
          bucketStart: FIRST_WEEK,
          d1: 'MEETING_HELD',
          d2: 'false',
          d3: 'false',
          n: 1,
        },
      ]);
    });
  });

  it('fails with empty stdout on missing variables and invalid inputs', async () => {
    await withSchema(async (pool, schema) => {
      await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      });
      const fixture = await insertOrganization(pool, 'Faz 1.4 guard test organization');
      const istanbulToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Istanbul',
      }).format(new Date());

      const cases: Array<{
        label: string;
        vars: Record<string, string | undefined>;
        expectedError: string;
      }> = [
        {
          label: 'missing org_id',
          vars: { start_date: WINDOW_START_DATE, end_date: WINDOW_END_DATE },
          expectedError: 'FAZ14_BASELINE_MISSING_VARIABLE',
        },
        {
          label: 'missing start_date',
          vars: { org_id: fixture.organizationId, end_date: WINDOW_END_DATE },
          expectedError: 'FAZ14_BASELINE_MISSING_VARIABLE',
        },
        {
          label: 'missing end_date',
          vars: { org_id: fixture.organizationId, start_date: WINDOW_START_DATE },
          expectedError: 'FAZ14_BASELINE_MISSING_VARIABLE',
        },
        {
          label: 'malformed uuid',
          vars: { org_id: 'not-a-uuid', start_date: WINDOW_START_DATE, end_date: WINDOW_END_DATE },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
        {
          label: 'epoch start_date',
          vars: { org_id: fixture.organizationId, start_date: 'epoch', end_date: WINDOW_END_DATE },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
        {
          label: 'infinity end_date',
          vars: { org_id: fixture.organizationId, start_date: WINDOW_START_DATE, end_date: 'infinity' },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
        {
          label: 'start_date > end_date',
          vars: {
            org_id: fixture.organizationId,
            start_date: WINDOW_END_DATE,
            end_date: WINDOW_START_DATE,
          },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
        {
          label: 'end_date not before today (Istanbul)',
          vars: {
            org_id: fixture.organizationId,
            start_date: WINDOW_START_DATE,
            end_date: istanbulToday,
          },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
        {
          label: 'unknown org',
          vars: {
            org_id: randomUUID(),
            start_date: WINDOW_START_DATE,
            end_date: WINDOW_END_DATE,
          },
          expectedError: 'FAZ14_BASELINE_INVALID_INPUT',
        },
      ];

      for (const testCase of cases) {
        const run = await runBaselineScript(schema, testCase.vars);
        expect(run.code, testCase.label).not.toBe(0);
        expect(run.stderr, testCase.label).toContain(testCase.expectedError);
        expect(run.stdout, testCase.label).toBe('');
      }
    });
  });
});

describe('Faz 1.4 baseline SQL static safety', () => {
  it('is a read-only script with no DML, DDL, or file/shell escape', async () => {
    const script = await readFile(scriptPath, 'utf8');
    expect(script).toContain('READ ONLY');
    expect(script).toContain('ROLLBACK;');
    expect(script).toContain('statement_timeout');
    expect(script).toContain('lock_timeout');
    expect(script).toContain("AT TIME ZONE 'Europe/Istanbul'");

    // Strip line comments, then prove no data-changing statement or psql file/shell escape is present.
    const statements = script
      .split(/\r?\n/)
      .map((line) => line.replace(/--.*$/, ''))
      .join('\n');
    expect(statements).not.toMatch(/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|GRANT|COPY)\b/i);
    expect(statements).not.toMatch(/\bCOMMIT\b/i);
    expect(statements).not.toMatch(/\\copy\b/i);
    expect(statements).not.toMatch(/\\o\b/);
    expect(statements).not.toMatch(/\\w\b/);
    expect(statements).not.toMatch(/\\g\s+\S/);
    expect(statements).not.toMatch(/\\!/);

    // Every database-accessing validation must execute inside the protected transaction.
    const beginIdx = statements.indexOf('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;');
    const gsetIdx = statements.indexOf('\\gset');
    const doIdx = statements.indexOf('DO $$');
    const orgIdx = statements.indexOf('FROM organizations');
    expect(beginIdx).toBeGreaterThanOrEqual(0);
    expect(gsetIdx).toBeGreaterThan(beginIdx);
    expect(doIdx).toBeGreaterThan(beginIdx);
    expect(orgIdx).toBeGreaterThan(beginIdx);
  });
});
