#!/usr/bin/env node

/**
 * DEMO-RETIRE slice B operational rehearsal (evidence run, not a test).
 *
 * Purpose: rehearse the real deployment path of migration
 * 080_demo_data_retirement on the loopback PostgreSQL 17 server from
 * server/.env TEST_DATABASE_URL, using only databases this run creates:
 *
 *   A: real migrations 001-079 + realistic BUSINESS graph (pg_dump source)
 *   B: pg_restore of A, then the real dist/db/migrate.js applies 080
 *   C: pg_restore of B, must equal B after 080
 *   D: pg_restore of A + one DEMO user/dataset, 080 must abort and change nothing
 *
 * The real operational invariant reader ops/scripts/migration-state.mjs is
 * invoked exactly like deploy-production-host.sh does: the release directory
 * as argv[2], DATABASE_URL in the process environment, NODE_ENV=production.
 *
 * No source, migration, test or ops file is modified. Every step records its
 * commands, child exit codes and a redacted output summary into
 * results.json (no passwords, no absolute home paths).
 *
 * Usage (from the repo root, after `cd server && npm run build`):
 *   node docs/evidence/demo-retire-b/operations/rehearsal.mjs
 */

import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../../../..');
const RESULTS_PATH = path.join(HERE, 'results.json');
const SERVER_DIST = path.join(REPO_ROOT, 'server', 'dist');
const MIGRATIONS_SOURCE = path.join(REPO_ROOT, 'server', 'src', 'db', 'migrations');
const MIGRATION_STATE = path.join(REPO_ROOT, 'ops', 'scripts', 'migration-state.mjs');

const DB_PREFIX = 'servora_med_test_demoretire_rh_';
const DB_NAMES = Object.freeze({
  a: `${DB_PREFIX}a`,
  b: `${DB_PREFIX}b`,
  c: `${DB_PREFIX}c`,
  d: `${DB_PREFIX}d`,
});
const MARKER_PREFIX = 'servora-med rh rehearsal ';
const RUN_ID = process.env.RH_RUN_ID ?? new Date().toISOString();
const MIGRATION_079 = '079_sale_delivery_attempts_writer';
const MIGRATION_080 = '080_demo_data_retirement';
const INVARIANT_KEYS = Object.freeze([
  'organizations', 'admins', 'staff', 'customers', 'products', 'jobs', 'demo_data',
]);

const requireFromServer = createRequire(path.join(REPO_ROOT, 'server', 'package.json'));
const { Pool } = requireFromServer('pg');

const logLines = [];
function log(line = '') {
  logLines.push(line);
  console.log(line);
}

// ---------------------------------------------------------------------------
// Redaction: results.json must never carry a password or an absolute home path.
// ---------------------------------------------------------------------------

let redactions = [];
function registerRedaction(value, replacement) {
  if (typeof value === 'string' && value.length > 0) {
    redactions.push({ value, replacement });
  }
}
function redact(input) {
  let text = typeof input === 'string' ? input : String(input ?? '');
  for (const { value, replacement } of redactions) {
    text = text.split(value).join(replacement);
  }
  return text;
}

// ---------------------------------------------------------------------------
// Process helpers
// ---------------------------------------------------------------------------

function run(file, args, options = {}) {
  const result = spawnSync(file, args, {
    cwd: options.cwd ?? REPO_ROOT,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: 'utf8',
    timeout: options.timeout ?? 300_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) {
    throw new Error(`${file} failed to start: ${result.error.message}`);
  }
  return {
    status: result.status,
    signal: result.signal ?? null,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function summaryOf(result, limit = 1500) {
  const combined = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n');
  if (combined.length <= limit) return combined;
  return `${combined.slice(0, limit)}\n... [${combined.length - limit} chars omitted]`;
}

function commandRecord(command, result, limit) {
  return {
    command,
    exitCode: result.status,
    signal: result.signal,
    outputSummary: redact(summaryOf(result, limit)),
  };
}

// ---------------------------------------------------------------------------
// Connection configuration
// ---------------------------------------------------------------------------

function parseEnvFile(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

async function loadDatabaseUrl() {
  const fromEnv = process.env.TEST_DATABASE_URL?.trim();
  if (fromEnv) return { url: fromEnv, source: 'process.env.TEST_DATABASE_URL' };
  const envPath = path.join(REPO_ROOT, 'server', '.env');
  const parsed = parseEnvFile(await readFile(envPath, 'utf8'));
  const fromFile = parsed.TEST_DATABASE_URL?.trim();
  if (!fromFile) throw new Error('TEST_DATABASE_URL missing from server/.env');
  return { url: fromFile, source: 'server/.env TEST_DATABASE_URL' };
}

const { url: databaseUrl, source: databaseUrlSource } = await loadDatabaseUrl();
const baseUrl = new URL(databaseUrl);
if (!/^postgres(ql)?:$/.test(baseUrl.protocol)) {
  throw new Error('TEST_DATABASE_URL must be a postgresql:// URL');
}
if (!['127.0.0.1', 'localhost'].includes(baseUrl.hostname)) {
  throw new Error('rehearsal refuses a non-loopback database host');
}
if (!baseUrl.password) {
  throw new Error('TEST_DATABASE_URL must carry a password');
}
const PG_HOST = baseUrl.hostname;
const PG_PORT = baseUrl.port || '5432';
const PG_USER = decodeURIComponent(baseUrl.username);
const PG_PASSWORD = decodeURIComponent(baseUrl.password);

registerRedaction(baseUrl.password, '<redacted>');
registerRedaction(PG_PASSWORD, '<redacted>');
registerRedaction(REPO_ROOT, '<repo>');
registerRedaction(homedir(), '<home>');

function databaseUrlFor(name) {
  const url = new URL(baseUrl.toString());
  url.pathname = `/${name}`;
  return url.toString();
}

function pgEnv(databaseName) {
  return {
    PGHOST: PG_HOST,
    PGPORT: PG_PORT,
    PGUSER: PG_USER,
    PGPASSWORD: PG_PASSWORD,
    ...(databaseName ? { PGDATABASE: databaseName } : {}),
    PGCONNECT_TIMEOUT: '10',
  };
}

function redactedUrlFor(name) {
  return `postgresql://${PG_USER}:<redacted>@${PG_HOST}:${PG_PORT}/${name}`;
}

async function withPool(databaseName, fn) {
  const pool = new Pool({
    connectionString: databaseUrlFor(databaseName),
    max: 2,
    connectionTimeoutMillis: 10_000,
    application_name: 'demo-retire-rh-assert',
  });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

// ---------------------------------------------------------------------------
// Step recorder
// ---------------------------------------------------------------------------

const steps = [];

function makeContext() {
  const checks = [];
  const commands = [];
  return {
    checks,
    commands,
    expect(name, condition, detail) {
      const entry = { name, ok: Boolean(condition), detail: redact(String(detail ?? '')) };
      checks.push(entry);
      if (!condition) {
        const error = new Error(`${name}: ${detail ?? ''}`);
        error.isCheckFailure = true;
        throw error;
      }
    },
    record(command, result, limit) {
      const entry = commandRecord(command, result, limit);
      commands.push(entry);
      return result;
    },
  };
}

async function step(id, title, fn) {
  const ctx = makeContext();
  const startedAt = Date.now();
  log(`\n=== ${id} ${title}`);
  try {
    const summary = await fn(ctx);
    steps.push({
      id,
      title,
      status: 'PASS',
      durationMs: Date.now() - startedAt,
      checks: ctx.checks,
      commands: ctx.commands,
      summary: redact(summary ?? ''),
    });
    log(`PASS ${id}`);
    return summary;
  } catch (error) {
    steps.push({
      id,
      title,
      status: 'FAIL',
      durationMs: Date.now() - startedAt,
      checks: ctx.checks,
      commands: ctx.commands,
      error: redact(error instanceof Error ? error.message : String(error)),
    });
    log(`FAIL ${id}: ${redact(error instanceof Error ? error.message : String(error))}`);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------

const createdDatabases = [];

async function adminQuery(admin, sql, params) {
  return admin.query(sql, params);
}

async function createDatabase(admin, name, ctx) {
  const existing = await adminQuery(admin, 'SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (existing.rowCount !== 0) {
    throw new Error(`refusing to create ${name}: it already exists`);
  }
  const result = run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-c', `CREATE DATABASE "${name}"`], {
    env: pgEnv('postgres'),
  });
  ctx.record(`psql -c 'CREATE DATABASE "${name}"' [PGDATABASE=postgres]`, result);
  if (result.status !== 0) throw new Error(`CREATE DATABASE ${name} failed`);
  createdDatabases.push(name);
  const comment = `${MARKER_PREFIX}${RUN_ID}`.replaceAll("'", "''");
  await adminQuery(admin, `COMMENT ON DATABASE "${name}" IS '${comment}'`);
}

async function dropDatabase(admin, name, ctx) {
  const result = run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-c', `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`], {
    env: pgEnv('postgres'),
  });
  ctx.record(`psql -c 'DROP DATABASE IF EXISTS "${name}" WITH (FORCE)' [PGDATABASE=postgres]`, result);
  if (result.status !== 0) throw new Error(`DROP DATABASE ${name} failed`);
  const index = createdDatabases.indexOf(name);
  if (index >= 0) createdDatabases.splice(index, 1);
}

async function existingDatabases(admin, names) {
  const result = await adminQuery(
    admin,
    `SELECT datname, shobj_description(oid, 'pg_database') AS comment
       FROM pg_database WHERE datname = ANY($1::text[]) ORDER BY datname`,
    [names],
  );
  return result.rows;
}

async function headOf(pool) {
  const result = await pool.query(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
  );
  return result.rows[0]?.version ?? null;
}

async function appliedCount(pool) {
  return (await pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n;
}

async function demoColumns(pool) {
  const result = await pool.query(
    `SELECT table_name || '.' || column_name AS column
       FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name IN ('data_class', 'demo_dataset_id')
      ORDER BY 1`,
  );
  return result.rows.map((row) => row.column);
}

async function demoTables(pool) {
  const result = await pool.query(
    `SELECT c.relname AS table_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relname IN ('demo_datasets', 'demo_dataset_purge_operations')
      ORDER BY 1`,
  );
  return result.rows.map((row) => row.table_name);
}

async function publicTables(pool) {
  const result = await pool.query(
    `SELECT c.relname AS table_name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY 1`,
  );
  return result.rows.map((row) => row.table_name);
}

async function primaryKeyColumns(pool, table) {
  const result = await pool.query(
    `SELECT a.attname AS column_name
       FROM pg_index i
       CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      WHERE i.indrelid = $1::regclass
        AND i.indisprimary
      ORDER BY k.ord`,
    [`public.${table}`],
  );
  return result.rows.map((row) => row.column_name);
}

/**
 * Per-table primary-key sets. Tables without a primary key fall back to a
 * content digest so B/C equality is still checked (and the gap is reported).
 */
async function keySets(pool) {
  const sets = {};
  for (const table of await publicTables(pool)) {
    const columns = await primaryKeyColumns(pool, table);
    if (columns.length === 0) {
      const digest = await pool.query(
        `SELECT count(*)::int AS n,
                coalesce(md5(string_agg(t::text, E'\\n' ORDER BY t::text)), '') AS hash
           FROM "${table}" t`,
      );
      sets[table] = { mode: 'content', ...digest.rows[0] };
      continue;
    }
    const keyExpression = columns.length === 1
      ? `t."${columns[0]}"::text`
      : `jsonb_build_array(${columns.map((column) => `t."${column}"`).join(', ')})::text`;
    const result = await pool.query(`SELECT ${keyExpression} AS key FROM "${table}" t ORDER BY 1`);
    sets[table] = { mode: 'primary_key', columns, keys: result.rows.map((row) => row.key) };
  }
  return sets;
}

async function rowCounts(pool) {
  const counts = {};
  for (const table of await publicTables(pool)) {
    counts[table] = (await pool.query(`SELECT count(*)::int AS n FROM "${table}"`)).rows[0].n;
  }
  return counts;
}

function parseStateOutput(stdout) {
  const state = {};
  for (const line of stdout.split(/\r?\n/)) {
    const separator = line.indexOf('=');
    if (separator > 0) {
      state[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  return state;
}

function invariantOf(state) {
  return Object.fromEntries(INVARIANT_KEYS.map((key) => [key, state[key]]));
}

function stateCommandRecord(ctx, databaseName, result) {
  // Keep every key=value line except the two long version catalogs; the
  // invariant keys, heads and statuses are what the reviewer must see.
  const filtered = result.stdout
    .split(/\r?\n/)
    .filter((line) => !/^(catalog_versions|applied_versions)=/.test(line))
    .join('\n');
  return ctx.record(
    `NODE_ENV=production DATABASE_URL=${redactedUrlFor(databaseName)} node ops/scripts/migration-state.mjs <repo>`,
    { ...result, stdout: filtered },
    8000,
  );
}

async function readMigrationState(ctx, databaseName) {
  const result = run(process.execPath, [MIGRATION_STATE, REPO_ROOT], {
    env: { NODE_ENV: 'production', DATABASE_URL: databaseUrlFor(databaseName) },
  });
  stateCommandRecord(ctx, databaseName, result);
  if (result.status !== 0) {
    throw new Error(`migration-state.mjs failed for ${databaseName}`);
  }
  return parseStateOutput(result.stdout);
}

function dumpPathFor(workDir, name) {
  return path.join(workDir, `${name}.dump`);
}

async function dumpDatabase(ctx, workDir, databaseName) {
  const target = dumpPathFor(workDir, databaseName);
  const result = run(
    'pg_dump',
    ['-Fc', '--no-owner', '--no-acl', '-f', target],
    { env: pgEnv(databaseName) },
  );
  ctx.record(
    `pg_dump -Fc --no-owner --no-acl -f <tmp>/${databaseName}.dump [PGDATABASE=${databaseName}]`,
    result,
  );
  if (result.status !== 0) throw new Error(`pg_dump failed for ${databaseName}`);
  return target;
}

async function restoreDatabase(ctx, dumpPath, databaseName) {
  const result = run(
    'pg_restore',
    ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl', '-d', databaseName, dumpPath],
    { env: pgEnv(null) },
  );
  ctx.record(
    `pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d ${databaseName} <tmp>/${path.basename(dumpPath)}`,
    result,
  );
  if (result.status !== 0) throw new Error(`pg_restore failed for ${databaseName}`);
}

// ---------------------------------------------------------------------------
// Business fixture (same shapes as the 080 acceptance test, real FKs/CHECKs)
// ---------------------------------------------------------------------------

async function seedBusinessGraph(pool) {
  const organizationId = (await pool.query(
    `INSERT INTO organizations (name, timezone)
     VALUES ('Rehearsal Klinik Grubu', 'Europe/Istanbul') RETURNING id`,
  )).rows[0].id;

  const insertUser = async (role, name) => (await pool.query(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, $2, $3, 'rh-test-hash', $4) RETURNING id`,
    [organizationId, name, `rh-${role.toLowerCase()}@rehearsal.test`, role],
  )).rows[0].id;

  const adminId = await insertUser('ADMIN', 'Rehearsal Admin');
  const managerId = await insertUser('MANAGER', 'Rehearsal Manager');
  const staffId = await insertUser('STAFF', 'Rehearsal Staff');

  await pool.query(
    `INSERT INTO staff_profiles (organization_id, user_id, manager_user_id, title)
     VALUES ($1, $2, $3, 'Bölge satış temsilcisi')`,
    [organizationId, staffId, managerId],
  );

  const customerId = (await pool.query(
    `INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id)
     VALUES ($1, 'Rehearsal Dental Klinik', 'clinic', 'active', $2) RETURNING id`,
    [organizationId, staffId],
  )).rows[0].id;

  const contactId = (await pool.query(
    `INSERT INTO contacts (organization_id, customer_id, name, title, is_primary)
     VALUES ($1, $2, 'Dr. Rehearsal', 'Klinik sahibi', TRUE) RETURNING id`,
    [organizationId, customerId],
  )).rows[0].id;

  const productId = (await pool.query(
    `INSERT INTO products (organization_id, name, sku, brand, unit)
     VALUES ($1, 'Rehearsal Implant', $2, 'Rehearsal', 'adet') RETURNING id`,
    [organizationId, `RH-${Date.now()}`],
  )).rows[0].id;

  const visitJobId = (await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, contact_id,
        engagement_kind, scheduled_at, scheduled_ends_at, assigned_to, created_by)
     VALUES ($1, 'SALES_MEETING', 'NEW', 'Rehearsal klinik ziyareti', $2, $3,
             'CUSTOMER_VISIT', NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day 1 hour',
             $4, $5)
     RETURNING id`,
    [organizationId, customerId, contactId, staffId, managerId],
  )).rows[0].id;

  const saleJobId = (await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, sale_source_visit_id,
        assigned_to, created_by)
     VALUES ($1, 'SALE', 'NEW', 'Rehearsal satış', $2, $3, $4, $5) RETURNING id`,
    [organizationId, customerId, visitJobId, staffId, managerId],
  )).rows[0].id;

  const cancelledDeliveryJobId = (await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, delivery_source_sale_id,
        assigned_to, created_by, cancelled_at, cancelled_by, cancel_reason)
     VALUES ($1, 'PRODUCT_DELIVERY', 'CANCELLED', 'Rehearsal teslimat denemesi 1', $2, $3,
             $4, $5, NOW(), $5, 'İkinci deneme ile değiştirildi') RETURNING id`,
    [organizationId, customerId, saleJobId, staffId, managerId],
  )).rows[0].id;

  const deliveryJobId = (await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, delivery_source_sale_id,
        delivery_predecessor_id, assigned_to, created_by)
     VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Rehearsal teslimat denemesi 2', $2, $3, $4, $5, $6)
     RETURNING id`,
    [organizationId, customerId, saleJobId, cancelledDeliveryJobId, staffId, managerId],
  )).rows[0].id;

  const followUpJobId = (await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, contact_id, engagement_kind,
        source_job_card_id, follow_up_instructions, assigned_to, created_by)
     VALUES ($1, 'SALES_MEETING', 'NEW', 'Rehearsal takip ziyareti', $2, $3, 'FOLLOW_UP',
             $4, 'Implant uyumundan sonra ara', $5, $6) RETURNING id`,
    [organizationId, customerId, contactId, visitJobId, staffId, managerId],
  )).rows[0].id;

  const conversationId = (await pool.query(
    `INSERT INTO conversations (organization_id, direct_key, context_type, job_id)
     VALUES ($1, $2, 'JOB', $3) RETURNING id`,
    [organizationId, `rh-${Date.now()}`, deliveryJobId],
  )).rows[0].id;

  const messageId = (await pool.query(
    `INSERT INTO messages (conversation_id, organization_id, sender_user_id, client_action_id, body)
     VALUES ($1, $2, $3, $4, 'Teslimat salı günü teyit edildi') RETURNING id`,
    [conversationId, organizationId, staffId, `rh-msg-${Date.now()}`],
  )).rows[0].id;

  for (const userId of [staffId, managerId]) {
    await pool.query(
      `INSERT INTO conversation_participants
         (conversation_id, user_id, organization_id, last_read_message_id)
       VALUES ($1, $2, $3, $4)`,
      [conversationId, userId, organizationId, messageId],
    );
  }

  await pool.query(
    `INSERT INTO conversation_user_states (organization_id, conversation_id, user_id)
     VALUES ($1, $2, $3)`,
    [organizationId, conversationId, staffId],
  );

  const calendarEventId = (await pool.query(
    `INSERT INTO calendar_events
       (organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
        created_by, updated_by)
     VALUES ($1, $2, 'Rehearsal ziyaret hatırlatması', NOW() + INTERVAL '1 day',
             NOW() + INTERVAL '1 day 1 hour', 'Europe/Istanbul', $3, $3) RETURNING id`,
    [organizationId, staffId, managerId],
  )).rows[0].id;

  await pool.query(
    `INSERT INTO calendar_reminders
       (organization_id, calendar_event_id, recipient_user_id, remind_at, dedupe_key,
        next_attempt_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', $4, NOW() + INTERVAL '1 day')`,
    [organizationId, calendarEventId, staffId, `rh-reminder-${Date.now()}`],
  );

  const visitActivityId = (await pool.query(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type, new_value, client_action_id)
     VALUES ($1, $2, $3, 'JOB_CREATED', '{"status":"NEW"}'::jsonb, $4) RETURNING id`,
    [organizationId, visitJobId, staffId, `rh-act-${Date.now()}`],
  )).rows[0].id;

  const followUpActivityId = (await pool.query(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type, new_value, client_action_id)
     VALUES ($1, $2, $3, 'JOB_CREATED', '{"status":"NEW"}'::jsonb, $4) RETURNING id`,
    [organizationId, followUpJobId, managerId, `rh-act-${Date.now()}-2`],
  )).rows[0].id;

  await pool.query(
    `INSERT INTO job_card_notes
       (organization_id, job_card_id, author_id, note, record_version,
        author_name_snapshot, author_role_snapshot, workflow_stage, context, related_activity_id)
     VALUES ($1, $2, $3, 'Ziyaret notu: uyum planlandı', 1,
             'Rehearsal Manager', 'MANAGER', 'NEW', 'GENERAL', $4)`,
    [organizationId, visitJobId, managerId, visitActivityId],
  );

  await pool.query(
    `INSERT INTO job_card_meeting_details
       (job_card_id, organization_id, meeting_at, outcome, meeting_summary, met_contact_id)
     VALUES ($1, $2, NOW() - INTERVAL '1 hour', 'POSITIVE',
             'Klinik takip ziyaretini kabul etti', $3)`,
    [visitJobId, organizationId, contactId],
  );

  await pool.query(
    `INSERT INTO job_card_delivery_items
       (organization_id, job_card_id, product_id, delivery_purpose, delivered_at, quantity,
        unit, product_name_snapshot, product_sku_snapshot, sort_order)
     VALUES ($1, $2, $3, 'SALE', NOW(), 2, 'adet', 'Rehearsal Implant', 'RH-001', 0)`,
    [organizationId, deliveryJobId, productId],
  );

  await pool.query(
    `INSERT INTO job_card_assignment_history
       (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source,
        changed_at, activity_id)
     VALUES ($1, $2, NULL, $3, $4, 'FOLLOW_UP_CREATE', NOW(), $5)`,
    [organizationId, followUpJobId, staffId, managerId, followUpActivityId],
  );

  // Historical audit vocabulary that 080 must keep: DEMO_DATASET_* event types
  // survive even after the demo schema is retired.
  const datasetSnapshotId = randomUUID();
  for (const [eventType, payload] of [
    ['DEMO_DATASET_CREATED', { datasetId: datasetSnapshotId, datasetKey: 'legacy-pilot' }],
    ['DEMO_DATASET_PURGED', { datasetId: datasetSnapshotId, affectedCounts: { users: 1 } }],
  ]) {
    await pool.query(
      `INSERT INTO audit_events
         (organization_id, actor_user_id, subject_type, subject_id, event_type, new_value)
       VALUES ($1, $2, 'DEMO_DATASET', $3, $4, $5::jsonb)`,
      [organizationId, adminId, datasetSnapshotId, eventType, JSON.stringify(payload)],
    );
  }

  await pool.query(
    `INSERT INTO audit_events
       (organization_id, actor_user_id, actor_user_id_snapshot, subject_type, subject_id,
        event_type, new_value)
     VALUES ($1, NULL, $2, 'USER', $3, 'USER_DELETED', '{"reason":"offboarded"}'::jsonb)`,
    [organizationId, randomUUID(), randomUUID()],
  );

  return {
    organizationId,
    adminId,
    managerId,
    staffId,
    customerId,
    contactId,
    productId,
    visitJobId,
    saleJobId,
    deliveryJobId,
    followUpJobId,
    conversationId,
    calendarEventId,
  };
}

// ---------------------------------------------------------------------------
// Main rehearsal
// ---------------------------------------------------------------------------

let adminPool = null;
let workDir = null;
let migrationTempDir = null;
let exitCode = 0;
let failure = null;
const environment = {};

async function runRehearsal() {
  await step('00_preflight', 'Tool versions, repository state, server/.env URL', async (ctx) => {
    const psql = run('psql', ['--version']);
    ctx.record('psql --version', psql);
    const pgDump = run('pg_dump', ['--version']);
    ctx.record('pg_dump --version', pgDump);
    const pgRestore = run('pg_restore', ['--version']);
    ctx.record('pg_restore --version', pgRestore);
    const commit = run('git', ['rev-parse', 'HEAD']);
    ctx.record('git rev-parse HEAD', commit);
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    ctx.record('git rev-parse --abbrev-ref HEAD', branch);

    ctx.expect('node runtime is >= 22', Number(process.versions.node.split('.')[0]) >= 22, process.version);
    ctx.expect('psql 17 client', /17\./.test(psql.stdout), psql.stdout.trim());
    ctx.expect('pg_dump 17 client', /17\./.test(pgDump.stdout), pgDump.stdout.trim());
    ctx.expect('pg_restore 17 client', /17\./.test(pgRestore.stdout), pgRestore.stdout.trim());
    ctx.expect('TEST_DATABASE_URL came from server/.env or the environment', databaseUrlSource.length > 0, databaseUrlSource);

    environment.node = process.version;
    environment.psql = psql.stdout.trim();
    environment.pgDump = pgDump.stdout.trim();
    environment.pgRestore = pgRestore.stdout.trim();
    environment.gitCommit = commit.stdout.trim();
    environment.gitBranch = branch.stdout.trim();
    environment.databaseUrlSource = databaseUrlSource;
    environment.pgHost = PG_HOST;
    environment.pgPort = PG_PORT;
    return `${process.version}; ${psql.stdout.trim()}`;
  });

  adminPool = new Pool({
    connectionString: databaseUrlFor('postgres'),
    max: 2,
    connectionTimeoutMillis: 10_000,
    application_name: 'demo-retire-rh-admin',
  });

  const serverVersion = (await adminPool.query('SHOW server_version')).rows[0].server_version;
  environment.pgServerVersion = serverVersion;
  log(`PostgreSQL server ${serverVersion} on ${PG_HOST}:${PG_PORT}`);

  await step('01_cleanup_stale', 'Drop only marker-owned leftovers of an interrupted run', async (ctx) => {
    const names = Object.values(DB_NAMES);
    const leftovers = await existingDatabases(adminPool, names);
    ctx.record(
      `SELECT datname, shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = ANY('{${names.join(',')}}')`,
      {
        status: 0,
        signal: null,
        stdout: leftovers.length === 0
          ? '0 rows'
          : leftovers.map((row) => `${row.datname} comment=${row.comment ?? 'NULL'}`).join('\n'),
        stderr: '',
      },
    );
    for (const row of leftovers) {
      const marker = typeof row.comment === 'string' ? row.comment : '';
      ctx.expect(
        `leftover ${row.datname} carries this rehearsal marker`,
        marker.startsWith(MARKER_PREFIX),
        marker || 'no database comment',
      );
      await dropDatabase(adminPool, row.datname, ctx);
    }
    ctx.expect('no rehearsal database pre-exists without our marker', true, `${leftovers.length} marker-owned leftovers removed`);
    return leftovers.length === 0 ? 'clean start' : `${leftovers.length} stale rehearsal database(s) dropped`;
  });

  workDir = await mkdtemp(path.join(tmpdir(), 'demo-retire-rh-'));
  registerRedaction(workDir, '<tmp>');

  await step('02_create_a', 'Create database A', async (ctx) => {
    await createDatabase(adminPool, DB_NAMES.a, ctx);
    ctx.expect('A exists', true, DB_NAMES.a);
    return DB_NAMES.a;
  });

  await step('03_migrate_a_to_079', 'Apply real migrations 001-079 with the built runner', async (ctx) => {
    migrationTempDir = await mkdtemp(path.join(tmpdir(), 'demo-retire-rh-migrations-'));
    registerRedaction(migrationTempDir, '<tmp>/migrations');
    const filenames = (await readdir(MIGRATIONS_SOURCE))
      .filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= 79)
      .sort();
    for (const filename of filenames) {
      await copyFile(path.join(MIGRATIONS_SOURCE, filename), path.join(migrationTempDir, filename));
    }
    ctx.expect('copied migration catalog is 001-079', filenames.length === 79, `${filenames.length} files`);
    ctx.expect('last copied migration is 079', filenames.at(-1)?.startsWith('079_') === true, filenames.at(-1));

    const { PostgresMigrationStore } = await import(
      pathToFileURL(path.join(SERVER_DIST, 'db', 'index.js')).href
    );
    const { runMigrations } = await import(
      pathToFileURL(path.join(SERVER_DIST, 'db', 'migrate-runner.js')).href
    );
    const pool = new Pool({
      connectionString: databaseUrlFor(DB_NAMES.a),
      // withMigrationLock holds one client for the advisory lock while
      // applyMigration checks out its own client; one slot would deadlock.
      max: 4,
      connectionTimeoutMillis: 10_000,
      application_name: 'demo-retire-rh-migrate-079',
    });
    try {
      const result = await runMigrations({
        migrationsDirectory: migrationTempDir,
        store: new PostgresMigrationStore(pool),
        logger: { info() {}, error() {} },
      });
      ctx.record(
        `node -e "runMigrations({migrationsDirectory:'<tmp>/migrations', store:new PostgresMigrationStore(pool)})" [A]`,
        { status: 0, signal: null, stdout: `applied=${result.appliedVersions.length}`, stderr: '' },
      );
      ctx.expect('79 migrations applied', result.appliedVersions.length === 79, `${result.appliedVersions.length}`);
      ctx.expect('last applied is 079', result.appliedVersions.at(-1) === MIGRATION_079, result.appliedVersions.at(-1));
      ctx.expect('head is 079', (await headOf(pool)) === MIGRATION_079, await headOf(pool));
      ctx.expect('schema_migrations has 79 rows', (await appliedCount(pool)) === 79, await appliedCount(pool));
    } finally {
      await pool.end();
    }
    return '001-079 applied through server/dist/db/migrate-runner.js API';
  });

  let seededGraph = null;
  await step('04_seed_business_graph', 'Seed a realistic BUSINESS graph into A (no DEMO rows)', async (ctx) => {
    seededGraph = await withPool(DB_NAMES.a, seedBusinessGraph);
    await withPool(DB_NAMES.a, async (pool) => {
      const counts = (await pool.query(
        `SELECT
           (SELECT count(*)::int FROM organizations) AS organizations,
           (SELECT count(*)::int FROM users) AS users,
           (SELECT count(*)::int FROM staff_profiles) AS staff,
           (SELECT count(*)::int FROM customers) AS customers,
           (SELECT count(*)::int FROM contacts) AS contacts,
           (SELECT count(*)::int FROM products) AS products,
           (SELECT count(*)::int FROM job_cards) AS job_cards,
           (SELECT count(*)::int FROM conversations) AS conversations,
           (SELECT count(*)::int FROM messages) AS messages,
           (SELECT count(*)::int FROM calendar_events) AS calendar_events,
           (SELECT count(*)::int FROM audit_events) AS audit_events`,
      )).rows[0];
      for (const [key, value] of Object.entries(counts)) {
        ctx.expect(`${key} seeded`, value > 0, `${value}`);
      }
      ctx.expect('5 job cards (visit, sale, 2 deliveries, follow-up)', counts.job_cards === 5, `${counts.job_cards}`);
      const auditTypes = (await pool.query(
        `SELECT event_type FROM audit_events WHERE subject_type = 'DEMO_DATASET' ORDER BY event_type`,
      )).rows.map((row) => row.event_type);
      ctx.expect(
        'historical DEMO_DATASET_* audit rows exist',
        auditTypes.join(',') === 'DEMO_DATASET_CREATED,DEMO_DATASET_PURGED',
        auditTypes.join(','),
      );
      const demoRoots = (await pool.query(
        `SELECT
           (SELECT count(*)::int FROM users WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
         + (SELECT count(*)::int FROM customers WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
         + (SELECT count(*)::int FROM products WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
         + (SELECT count(*)::int FROM job_cards WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
         + (SELECT count(*)::int FROM conversations WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL)
         + (SELECT count(*)::int FROM calendar_events WHERE data_class <> 'BUSINESS' OR demo_dataset_id IS NOT NULL) AS n`,
      )).rows[0].n;
      ctx.expect('zero DEMO-classified roots in A', demoRoots === 0, `${demoRoots}`);
      ctx.record(
        'node -e "seedBusinessGraph(A)" [in-process SQL through pg]',
        { status: 0, signal: null, stdout: JSON.stringify(counts), stderr: '' },
      );
      return counts;
    });
    return 'business graph seeded (1 org, 3 users, 1 staff profile, 1 customer, 1 contact, 1 product, 5 job cards, 1 conversation, 1 message, 1 calendar event, audit history)';
  });

  let stateA = null;
  await step('05_migration_state_a_079', 'Run the real ops/scripts/migration-state.mjs against A', async (ctx) => {
    stateA = await readMigrationState(ctx, DB_NAMES.a);
    ctx.expect('catalog head is 080', stateA.catalog_head === MIGRATION_080, stateA.catalog_head);
    ctx.expect('catalog count is 80', stateA.catalog_count === '80', stateA.catalog_count);
    ctx.expect('applied head is 079', stateA.applied_head === MIGRATION_079, stateA.applied_head);
    ctx.expect('applied count is 79', stateA.applied_count === '79', stateA.applied_count);
    ctx.expect('pending is only 080', stateA.pending_versions === MIGRATION_080, stateA.pending_versions);
    ctx.expect('migration status is PREFIX_WITH_PENDING', stateA.migration_status === 'PREFIX_WITH_PENDING', stateA.migration_status);
    ctx.expect('demo_data is 0', stateA.demo_data === '0', stateA.demo_data);
    const expected = { organizations: '1', admins: '1', staff: '1', customers: '1', products: '1', jobs: '5' };
    for (const [key, value] of Object.entries(expected)) {
      ctx.expect(`${key} is ${value}`, stateA[key] === value, stateA[key]);
    }
    return JSON.stringify(invariantOf(stateA));
  });

  let dumpA = null;
  await step('06_dump_a', 'pg_dump -Fc database A', async (ctx) => {
    dumpA = await dumpDatabase(ctx, workDir, DB_NAMES.a);
    const listing = run('pg_restore', ['--list', dumpA]);
    ctx.record('pg_restore --list <tmp>/a.dump', listing);
    ctx.expect('dump archive listing succeeds', listing.status === 0, `exit=${listing.status}`);
    ctx.expect('dump contains schema_migrations', /schema_migrations/.test(listing.stdout), 'schema_migrations in TOC');
    return 'A dumped in custom format';
  });

  await step('07_restore_a_into_b', 'Create B and pg_restore A dump into it', async (ctx) => {
    await createDatabase(adminPool, DB_NAMES.b, ctx);
    await restoreDatabase(ctx, dumpA, DB_NAMES.b);
    ctx.expect('B restored with exit-on-error/single-transaction', true, DB_NAMES.b);
    return DB_NAMES.b;
  });

  let stateBAt079 = null;
  await step('08_state_b_equals_a', 'Assert B head is 079 and invariants equal A', async (ctx) => {
    await withPool(DB_NAMES.b, async (pool) => {
      ctx.expect('B head is 079', (await headOf(pool)) === MIGRATION_079, await headOf(pool));
      ctx.expect('B has 79 migration rows', (await appliedCount(pool)) === 79, await appliedCount(pool));
    });
    stateBAt079 = await readMigrationState(ctx, DB_NAMES.b);
    ctx.expect(
      'B invariant output equals A',
      JSON.stringify(invariantOf(stateBAt079)) === JSON.stringify(invariantOf(stateA)),
      `${JSON.stringify(invariantOf(stateBAt079))} vs ${JSON.stringify(invariantOf(stateA))}`,
    );
    ctx.expect('B applied head equals A', stateBAt079.applied_head === stateA.applied_head, stateBAt079.applied_head);
    return JSON.stringify(invariantOf(stateBAt079));
  });

  await step('09_migrate_b_to_080', 'Apply 080 on B with the real dist/db/migrate.js', async (ctx) => {
    const result = run(process.execPath, [path.join(SERVER_DIST, 'db', 'migrate.js')], {
      env: { DATABASE_URL: databaseUrlFor(DB_NAMES.b), NODE_ENV: 'production' },
    });
    ctx.record(
      `NODE_ENV=production DATABASE_URL=${redactedUrlFor(DB_NAMES.b)} node server/dist/db/migrate.js`,
      result,
    );
    ctx.expect('migrate.js exits 0', result.status === 0, `exit=${result.status}`);
    ctx.expect(
      'migrate.js reports 080 applied',
      /Migration applied: 080_demo_data_retirement\.sql/.test(result.stdout),
      result.stdout.trim().split('\n').at(-1) ?? '',
    );
    await withPool(DB_NAMES.b, async (pool) => {
      ctx.expect('B head is 080', (await headOf(pool)) === MIGRATION_080, await headOf(pool));
      ctx.expect('B has 80 migration rows', (await appliedCount(pool)) === 80, await appliedCount(pool));
      ctx.expect('B has no demo columns', (await demoColumns(pool)).length === 0, (await demoColumns(pool)).join(','));
      ctx.expect('B has no demo tables', (await demoTables(pool)).length === 0, (await demoTables(pool)).join(','));
    });
    return '080 applied on B';
  });

  await step('10_schema_check_b', 'Run the real dist/db/schema-check.js CLI on B', async (ctx) => {
    const result = run(process.execPath, [path.join(SERVER_DIST, 'db', 'schema-check.js')], {
      env: {
        DATABASE_URL: databaseUrlFor(DB_NAMES.b),
        NODE_ENV: 'production',
        HEALTH_SCHEMA_VERSION: MIGRATION_080,
      },
    });
    ctx.record(
      `NODE_ENV=production HEALTH_SCHEMA_VERSION=${MIGRATION_080} DATABASE_URL=${redactedUrlFor(DB_NAMES.b)} node server/dist/db/schema-check.js`,
      result,
    );
    ctx.expect('schema-check exits 0', result.status === 0, `exit=${result.status}`);
    ctx.expect(
      'schema-check reports COMPATIBLE at 080',
      /Schema check: COMPATIBLE \(catalog 080_demo_data_retirement, count 80\)/.test(result.stdout),
      result.stdout.trim(),
    );
    return result.stdout.trim();
  });

  let stateBAt080 = null;
  await step('11_state_b_after_080', 'migration-state.mjs on B after 080', async (ctx) => {
    stateBAt080 = await readMigrationState(ctx, DB_NAMES.b);
    ctx.expect('applied head is 080', stateBAt080.applied_head === MIGRATION_080, stateBAt080.applied_head);
    ctx.expect('applied count is 80', stateBAt080.applied_count === '80', stateBAt080.applied_count);
    ctx.expect('migration status is EXACT', stateBAt080.migration_status === 'EXACT', stateBAt080.migration_status);
    ctx.expect('demo_data is 0', stateBAt080.demo_data === '0', stateBAt080.demo_data);
    const expected = { organizations: '1', admins: '1', staff: '1', customers: '1', products: '1', jobs: '5' };
    for (const [key, value] of Object.entries(expected)) {
      ctx.expect(`${key} unchanged`, stateBAt080[key] === value, stateBAt080[key]);
    }
    ctx.expect(
      'business invariant counts equal A',
      JSON.stringify(invariantOf(stateBAt080)) === JSON.stringify(invariantOf(stateA)),
      JSON.stringify(invariantOf(stateBAt080)),
    );
    return JSON.stringify(invariantOf(stateBAt080));
  });

  let dumpB = null;
  await step('12_dump_b', 'pg_dump -Fc database B after 080', async (ctx) => {
    dumpB = await dumpDatabase(ctx, workDir, DB_NAMES.b);
    const listing = run('pg_restore', ['--list', dumpB]);
    ctx.record('pg_restore --list <tmp>/b.dump', listing);
    ctx.expect('B dump archive listing succeeds', listing.status === 0, `exit=${listing.status}`);
    ctx.expect('B dump no longer references demo_datasets', !/TABLE public demo_datasets/.test(listing.stdout), 'demo_datasets absent from TOC');
    return 'B dumped';
  });

  await step('13_restore_b_into_c', 'Create C and pg_restore B dump into it', async (ctx) => {
    await createDatabase(adminPool, DB_NAMES.c, ctx);
    await restoreDatabase(ctx, dumpB, DB_NAMES.c);
    ctx.expect('C restored', true, DB_NAMES.c);
    return DB_NAMES.c;
  });

  await step('14_assert_c_equals_b', 'C head 080, no demo schema, identical invariants and PK sets', async (ctx) => {
    let cHead = null;
    let cColumns = null;
    let cTables = null;
    await withPool(DB_NAMES.c, async (pool) => {
      cHead = await headOf(pool);
      cColumns = await demoColumns(pool);
      cTables = await demoTables(pool);
    });
    ctx.expect('C head is 080', cHead === MIGRATION_080, cHead);
    ctx.expect('C has no data_class/demo_dataset_id columns', cColumns.length === 0, cColumns.join(','));
    ctx.expect('C has no demo tables', cTables.length === 0, cTables.join(','));

    const stateC = await readMigrationState(ctx, DB_NAMES.c);
    ctx.expect(
      'C invariant output equals B after 080',
      JSON.stringify(invariantOf(stateC)) === JSON.stringify(invariantOf(stateBAt080)),
      JSON.stringify(invariantOf(stateC)),
    );
    ctx.expect('C applied head equals B', stateC.applied_head === stateBAt080.applied_head, stateC.applied_head);
    ctx.expect('C migration status is EXACT', stateC.migration_status === 'EXACT', stateC.migration_status);

    const bKeys = await withPool(DB_NAMES.b, keySets);
    const cKeys = await withPool(DB_NAMES.c, keySets);
    const bTableNames = Object.keys(bKeys).sort();
    const cTableNames = Object.keys(cKeys).sort();
    ctx.expect('B and C expose the same table set', JSON.stringify(bTableNames) === JSON.stringify(cTableNames), `${bTableNames.length} tables`);
    const mismatches = [];
    for (const table of bTableNames) {
      if (JSON.stringify(bKeys[table]) !== JSON.stringify(cKeys[table])) mismatches.push(table);
    }
    ctx.expect('identical PK sets per table between B and C', mismatches.length === 0, mismatches.join(',') || 'all equal');

    const bCounts = await withPool(DB_NAMES.b, rowCounts);
    const cCounts = await withPool(DB_NAMES.c, rowCounts);
    ctx.expect('identical row counts per table between B and C', JSON.stringify(bCounts) === JSON.stringify(cCounts), 'row counts equal');
    return `${bTableNames.length} tables compared`;
  });

  await step('15_negative_d_setup', 'Create D from A dump and add one DEMO user in one demo dataset', async (ctx) => {
    await createDatabase(adminPool, DB_NAMES.d, ctx);
    await restoreDatabase(ctx, dumpA, DB_NAMES.d);
    await withPool(DB_NAMES.d, async (pool) => {
      ctx.expect('D head is 079 before the negative test', (await headOf(pool)) === MIGRATION_079, await headOf(pool));
      const org = (await pool.query(
        `SELECT o.id AS organization_id, u.id AS admin_id
           FROM organizations o
           JOIN users u ON u.organization_id = o.id AND u.role = 'ADMIN'
          LIMIT 1`,
      )).rows[0];
      const datasetId = (await pool.query(
        `INSERT INTO demo_datasets (organization_id, dataset_key, seed_version, created_by)
         VALUES ($1, $2, 'rh-seed-v1', $3) RETURNING id`,
        [org.organization_id, `rh-demo-${Date.now()}`, org.admin_id],
      )).rows[0].id;
      const demoUserId = (await pool.query(
        `INSERT INTO users
           (organization_id, name, email, password_hash, role, data_class, demo_dataset_id)
         VALUES ($1, 'Rehearsal Demo Staff', $2, 'rh-test-hash', 'STAFF', 'DEMO', $3)
         RETURNING id`,
        [org.organization_id, `rh-demo-${Date.now()}@rehearsal.test`, datasetId],
      )).rows[0].id;
      ctx.expect('one demo dataset and one DEMO user inserted', Boolean(datasetId && demoUserId), `${datasetId}/${demoUserId}`);
      ctx.expect('D has 12 demo columns before migration', (await demoColumns(pool)).length === 12, (await demoColumns(pool)).length);
      ctx.expect('D has both demo tables before migration', (await demoTables(pool)).length === 2, (await demoTables(pool)).join(','));
      seededGraph = { ...seededGraph, dDatasetId: datasetId, dDemoUserId: demoUserId };
    });
    const stateD = await readMigrationState(ctx, DB_NAMES.d);
    ctx.expect('demo_data is 2 before migration (dataset + user)', stateD.demo_data === '2', stateD.demo_data);
    ctx.expect('D applied head is 079 before migration', stateD.applied_head === MIGRATION_079, stateD.applied_head);
    return `demo_data=${stateD.demo_data}`;
  });

  await step('16_negative_d_migrate_fails', '080 must abort on D and leave the database untouched', async (ctx) => {
    const result = run(process.execPath, [path.join(SERVER_DIST, 'db', 'migrate.js')], {
      env: { DATABASE_URL: databaseUrlFor(DB_NAMES.d), NODE_ENV: 'production' },
    });
    ctx.record(
      `NODE_ENV=production DATABASE_URL=${redactedUrlFor(DB_NAMES.d)} node server/dist/db/migrate.js`,
      result,
    );
    ctx.expect('migrate.js exits non-zero', result.status !== 0, `exit=${result.status}`);
    ctx.expect(
      'failure is DEMO_RETIREMENT_PRECONDITION_FAILED',
      result.stderr.includes('DEMO_RETIREMENT_PRECONDITION_FAILED'),
      result.stderr.includes('DEMO_RETIREMENT_PRECONDITION_FAILED') ? 'message present' : summaryOf(result, 500),
    );
    ctx.expect(
      'failure reports demo_roots=1, demo_datasets=1, purge_receipts=0',
      /demo_roots=1, demo_datasets=1, purge_receipts=0/.test(result.stderr),
      'precondition counters present',
    );

    await withPool(DB_NAMES.d, async (pool) => {
      ctx.expect('D head stays 079', (await headOf(pool)) === MIGRATION_079, await headOf(pool));
      ctx.expect('D still has 79 migration rows', (await appliedCount(pool)) === 79, await appliedCount(pool));
      ctx.expect('D still has 12 demo columns', (await demoColumns(pool)).length === 12, (await demoColumns(pool)).length);
      ctx.expect('D still has both demo tables', (await demoTables(pool)).length === 2, (await demoTables(pool)).join(','));
      const demoRow = (await pool.query(
        'SELECT data_class, demo_dataset_id FROM users WHERE id = $1',
        [seededGraph.dDemoUserId],
      )).rows[0];
      ctx.expect(
        'DEMO user row and its dataset link remain',
        demoRow?.data_class === 'DEMO' && demoRow?.demo_dataset_id === seededGraph.dDatasetId,
        JSON.stringify(demoRow),
      );
    });

    const stateD = await readMigrationState(ctx, DB_NAMES.d);
    ctx.expect('demo_data is still 2 after the abort', stateD.demo_data === '2', stateD.demo_data);
    ctx.expect('D applied head is still 079', stateD.applied_head === MIGRATION_079, stateD.applied_head);
    ctx.expect('D pending is still 080', stateD.pending_versions === MIGRATION_080, stateD.pending_versions);
    return `exit=${result.status}; demo_data=${stateD.demo_data}`;
  });

  await step('17_drop_databases', 'Drop every rehearsal database and verify none remain', async (ctx) => {
    const names = [...createdDatabases];
    for (const name of names) {
      await dropDatabase(adminPool, name, ctx);
    }
    const remaining = await existingDatabases(adminPool, Object.values(DB_NAMES));
    ctx.expect('no rehearsal database remains', remaining.length === 0, remaining.map((row) => row.datname).join(','));
    ctx.expect('all created databases were dropped', createdDatabases.length === 0, `${names.length} dropped`);
    return names.join(', ');
  });
}

// ---------------------------------------------------------------------------
// Entry point: fail-closed, always clean up, always write results.json
// ---------------------------------------------------------------------------

try {
  await runRehearsal();
} catch (error) {
  failure = error;
  exitCode = 1;
} finally {
  if (adminPool) {
    if (createdDatabases.length > 0) {
      const cleanupContext = makeContext();
      for (const name of [...createdDatabases]) {
        try {
          await dropDatabase(adminPool, name, cleanupContext);
          log(`cleanup: dropped ${name}`);
        } catch (cleanupError) {
          exitCode = 1;
          log(`cleanup: FAILED to drop ${name}: ${redact(cleanupError.message)}`);
        }
      }
    }
    try {
      const remaining = await existingDatabases(adminPool, Object.values(DB_NAMES));
      if (remaining.length > 0) {
        exitCode = 1;
        log(`cleanup: databases still present: ${remaining.map((row) => row.datname).join(', ')}`);
      }
    } catch (error) {
      exitCode = 1;
      log(`cleanup: verification failed: ${redact(error.message)}`);
    }
    await adminPool.end().catch(() => {});
  }
  if (migrationTempDir) {
    await rm(migrationTempDir, { recursive: true, force: true }).catch(() => {});
  }
  if (workDir) {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }

  const payload = {
    runId: RUN_ID,
    generatedAt: new Date().toISOString(),
    status: exitCode === 0 && steps.every((entry) => entry.status === 'PASS') ? 'PASS' : 'FAIL',
    command: 'node docs/evidence/demo-retire-b/operations/rehearsal.mjs',
    prerequisite: 'cd server && npm run build',
    environment,
    databases: DB_NAMES,
    invariantKeys: INVARIANT_KEYS,
    steps,
    ...(failure
      ? { failure: redact(failure instanceof Error ? failure.message : String(failure)) }
      : {}),
  };
  await mkdir(HERE, { recursive: true });
  await writeFile(RESULTS_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

  const logPath = path.join(process.env.FLEET_EVIDENCE_DIR ?? tmpdir(), 'rehearsal.log');
  try {
    await writeFile(logPath, `${logLines.join('\n')}\n`, 'utf8');
  } catch {
    // Evidence log copy is best-effort; results.json is the primary record.
  }

  log(`\nRehearsal ${payload.status}. Results: ${redact(RESULTS_PATH)}`);
}

process.exitCode = exitCode;
