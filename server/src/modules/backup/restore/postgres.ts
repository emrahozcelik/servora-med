import { assertRestoredDeliveryMarkers } from '../../job-cards/repository.js';
import { isOutcomeHead, resealRestoredGuards } from '../../../db/outcome-access.js';
import type { AccessProfile } from '../../../db/eng-profile.js';
import { ENG_HEAD } from '../../../db/eng-access.js';
import {
  assertRestoredMeetingHistory,
  MeetingHistoryRestoreError,
} from '../../job-cards/meeting-history-restore.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { finished } from 'node:stream/promises';
import { Pool, type PoolClient } from 'pg';
import {
  configurePlatformAccess, FENCED_RESTORE_INVOCATION_PREFIX, verifyPlatformRoleContract, verifyV5bRoleContract, type PlatformRoles,
} from '../../../db/platform-access.js';
import type { MigrationCatalog } from '../../../db/migration-catalog.js';
import { assertExactRecoveryHistory, assertExactRecoveryVersions } from '../../../db/recovery-catalog.js';

import { parseToolVersion, resolveBinary, runBinary, type ParsedToolVersion } from '../process.js';
import type { RestoreManifestV1 } from './manifest.js';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CLI_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const RESERVED_PRODUCTION_NAMES = new Set(['servora_med', 'servora', 'production']);
const CORE_RELATIONS = [
  'schema_migrations',
  'organizations',
  'users',
  'customers',
  'contacts',
  'products',
  'job_cards',
  'job_card_schedule_revisions',
  'job_card_assignment_history',
  'job_card_accountability_facts',
  'backup_runs',
  'restore_runs',
  'audit_events',
] as const;

export class RestorePostgresError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'RESTORE_DATABASE_CREATE_FAILED'
      | 'RESTORE_PG_RESTORE_FAILED'
      | 'RESTORE_INTEGRITY_FAILED' = 'RESTORE_DATABASE_CREATE_FAILED',
  ) {
    super(message);
    this.name = 'RestorePostgresError';
  }
}

export function validateTargetDatabaseName(value: string): boolean {
  return CLI_IDENTIFIER.test(value) && !RESERVED_PRODUCTION_NAMES.has(value.toLowerCase());
}

function quoteIdentifier(value: string): string {
  if (!IDENTIFIER.test(value)) throw new RestorePostgresError('target database identifier is unsafe');
  return `"${value.replaceAll('"', '""')}"`;
}

export function databaseNameFromUrl(databaseUrl: string): string {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new RestorePostgresError('target database URL is invalid');
  }
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!name || !IDENTIFIER.test(name)) throw new RestorePostgresError('target database URL has no safe database name');
  return name;
}

export function maintenanceDatabaseUrl(databaseUrl: string): string {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new RestorePostgresError('target database URL is invalid');
  }
  url.pathname = '/postgres';
  return url.toString();
}

export function targetDatabaseUrl(adminDatabaseUrl: string, targetDatabase: string): string {
  if (!validateTargetDatabaseName(targetDatabase)) throw new RestorePostgresError('target database identifier is unsafe');
  const url = new URL(adminDatabaseUrl);
  url.pathname = `/${targetDatabase}`;
  return url.toString();
}

function endpointKey(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return `${url.hostname.toLowerCase()}:${url.port || '5432'}`;
}

export function assertNotProductionTarget(
  targetDatabase: string,
  adminDatabaseUrl: string,
  productionDatabaseUrl?: string | null,
): void {
  if (!validateTargetDatabaseName(targetDatabase)) {
    throw new RestorePostgresError('target database name is reserved or unsafe');
  }
  if (productionDatabaseUrl) {
    const productionName = databaseNameFromUrl(productionDatabaseUrl);
    if (productionName === targetDatabase && endpointKey(adminDatabaseUrl) === endpointKey(productionDatabaseUrl)) {
      throw new RestorePostgresError('refusing to restore over the production database');
    }
  }
}

export function postgresConnectionEnv(databaseUrl: string, databaseOverride?: string): NodeJS.ProcessEnv {
  const url = new URL(databaseUrl);
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    LANG: process.env.LANG ?? 'C.UTF-8',
    PGHOST: url.hostname.replace(/^\[(.*)\]$/, '$1') || '127.0.0.1',
    PGDATABASE: databaseOverride ?? databaseNameFromUrl(databaseUrl),
    PGPASSFILE: process.env.PGPASSFILE,
  };
  if (url.port) env.PGPORT = url.port;
  if (url.username) env.PGUSER = decodeURIComponent(url.username);
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  for (const [key, parameter] of [['PGSSLMODE', 'sslmode'], ['PGSSLROOTCERT', 'sslrootcert'],
    ['PGSSLCERT', 'sslcert'], ['PGSSLKEY', 'sslkey']]) {
    const value = url.searchParams.get(parameter!);
    if (value) env[key!] = value;
  }
  return env;
}

export type NewTargetRestoreResult = {
  targetDatabase: string;
  targetDatabaseUrl: string;
  createdByInvocation: true;
  binding: RestoreTargetBinding;
  pgRestoreVersion: ParsedToolVersion;
};

export type RestoreTargetBinding = {
  identity: string;
  invocation: string;
  database: string;
  retainedOnFailure: boolean;
};

type CatalogClient = Pick<PoolClient, 'query'>;
const clusterIdentifierSql = '(SELECT system_identifier::text FROM pg_catalog.pg_control_system())';

async function readTargetBinding(client: CatalogClient, database: string) {
  const { rows } = await client.query<{ identity: string; invocation: string | null }>(`
    SELECT ${clusterIdentifierSql} || ':' || oid::text AS identity,
      pg_catalog.shobj_description(oid, 'pg_database') AS invocation
    FROM pg_catalog.pg_database WHERE datname=$1
  `, [database]);
  return rows[0];
}

async function assertRestoreBinding(client: CatalogClient, binding: RestoreTargetBinding) {
  const { rows } = await client.query<{ database: string }>('SELECT pg_catalog.current_database() AS database');
  const target = await readTargetBinding(client, binding.database);
  if (rows[0]?.database !== binding.database || target?.identity !== binding.identity
    || target.invocation !== binding.invocation) {
    throw new RestorePostgresError('restore target identity mismatch', 'RESTORE_INTEGRITY_FAILED');
  }
}

export async function withBoundRestoreTarget<T>(databaseUrl: string, binding: RestoreTargetBinding | undefined,
  use: (client: PoolClient) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5_000 });
  try {
    const client = await pool.connect();
    client.on('error', () => undefined);
    try {
      if (binding) {
        await client.query('SET search_path = pg_catalog, public');
        await assertRestoreBinding(client, binding);
      }
      return await use(client);
    } finally { client.release(true); }
  } finally { await pool.end(); }
}

async function loadBoundArchive(input: {
  pgRestoreBin: string; dumpPath: string; databaseUrl: string; binding: RestoreTargetBinding; signal?: AbortSignal;
}) {
  const { identity, database, invocation } = input.binding;
  if (!/^[0-9]{1,20}:[0-9]{1,10}$/.test(identity) || !/^servora-br7(?:-fenced)?:[a-f0-9-]{36}$/.test(invocation)
    || !validateTargetDatabaseName(database)) throw new Error('invalid restore binding');
  const psqlBin = resolveBinary(process.env.PSQL_BIN, 'psql');
  const psqlVersion = await runBinary(psqlBin, ['--version'], { timeoutMs: 10_000, signal: input.signal });
  if (parseToolVersion(psqlVersion.stdout, 'psql').major !== 17) throw new Error('PostgreSQL 17 psql is required');
  const gate = `DO $gate$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database
      WHERE datname = current_database() AND datname = '${database}'
        AND ${clusterIdentifierSql} || ':' || oid::text = '${identity}'
        AND pg_catalog.shobj_description(oid, 'pg_database') = '${invocation}')
    THEN RAISE EXCEPTION 'restore target identity mismatch'; END IF;
  END $gate$;`;

  const timeout = AbortSignal.timeout(6 * 60 * 60 * 1_000);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  signal.throwIfAborted();
  const producer = spawn(input.pgRestoreBin, ['--no-owner', '--no-acl', '--file=-', input.dumpPath], {
    stdio: ['ignore', 'pipe', 'ignore'], signal, killSignal: 'SIGKILL',
  });
  const producerExited = restoreProcessExited(producer);
  try {
    const consumer = spawn(psqlBin, [
      '--no-psqlrc', '--no-password', '--quiet', '--set=ON_ERROR_STOP=1', '-c', `BEGIN; ${gate}`, '-f', '-',
    ], {
      stdio: ['pipe', 'pipe', 'ignore'], signal, killSignal: 'SIGKILL',
      env: postgresConnectionEnv(input.databaseUrl, database),
    });
    const consumerExited = restoreProcessExited(consumer);
    const commitReceipt = `BR7_RESTORE_COMMITTED_${randomUUID()}`;
    let receiptTail = '';
    consumer.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      receiptTail = (receiptTail + chunk).slice(-(commitReceipt.length + 2));
    });
    try {
      // A process death or a truncated pipe must leave an open transaction
      // for PostgreSQL to roll back. Only successful generation can send COMMIT.
      const inputFinished = finished(consumer.stdin, { cleanup: true });
      const sqlRead = finished(producer.stdout, { cleanup: true });
      producer.stdout.pipe(consumer.stdin, { end: false });
      const submit = Promise.all([producerExited, sqlRead]).then(([success]) => {
        signal.throwIfAborted();
        if (!success) throw new Error('pg_restore stream failed');
        consumer.stdin.end(`\n${gate}\nCOMMIT;\n\\echo ${commitReceipt}\n`);
      });
      await Promise.all([submit, inputFinished, consumerExited.then((success) => {
        if (!success || !receiptTail.trimEnd().endsWith(commitReceipt)) throw new Error('psql did not confirm restore commit');
      })]);
    } finally {
      producer.stdout.unpipe(consumer.stdin);
      consumer.kill('SIGKILL');
      await consumerExited;
    }
  } finally {
    producer.kill('SIGKILL');
    producer.stdout.resume();
    await producerExited;
  }
}

function restoreProcessExited(child: ChildProcess): Promise<boolean> {
  // A failed spawn or cancellation still emits close once its pipes close.
  child.on('error', () => undefined);
  return new Promise((resolve) => child.once('close', (code) => resolve(code === 0)));
}

export function buildPgRestoreArgs(targetDatabase: string, dumpPath: string): string[] {
  return [
    '--exit-on-error',
    '--single-transaction',
    '--no-owner',
    '--no-acl',
    '--dbname', targetDatabase,
    dumpPath,
  ];
}

export async function inspectPgDumpArchive(input: {
  dumpPath: string;
  sourceServerVersion: string;
  pgRestoreBin?: string;
  databaseUrlForEnv?: string;
  signal?: AbortSignal;
}): Promise<ParsedToolVersion> {
  const pgRestoreBin = resolveBinary(input.pgRestoreBin ?? process.env.PG_RESTORE_BIN, 'pg_restore');
  try {
    const versionOutput = await runBinary(pgRestoreBin, ['--version'], { timeoutMs: 10_000, signal: input.signal });
    const restoreVersion = parseToolVersion(versionOutput.stdout, 'pg_restore');
    const sourceMajor = Number(/^\s*(\d+)/.exec(input.sourceServerVersion)?.[1]);
    if (Number.isFinite(sourceMajor) && restoreVersion.major < sourceMajor) {
      throw new RestorePostgresError('pg_restore is older than the source PostgreSQL server', 'RESTORE_PG_RESTORE_FAILED');
    }
    await runBinary(pgRestoreBin, ['-l', input.dumpPath], {
      timeoutMs: 60_000,
      signal: input.signal,
      env: postgresConnectionEnv(input.databaseUrlForEnv ?? 'postgresql://127.0.0.1/postgres', 'postgres'),
    });
    return restoreVersion;
  } catch (error) {
    if (error instanceof RestorePostgresError) throw error;
    throw new RestorePostgresError('pg_restore archive inspection failed', 'RESTORE_PG_RESTORE_FAILED');
  }
}

/** Read the canonical COPY ledger without executing any archive SQL. The
 * reviewed backup producer uses custom-format pg_dump's default COPY data.
 * Alternate ledger layouts/INSERT formats are unsupported and fail closed.
 */
export async function validateDumpMigrationHistory(input: {
  dumpPath: string; databaseUrlForEnv: string; catalog: MigrationCatalog;
  expectedHead: string; pgRestoreBin?: string; signal?: AbortSignal;
}): Promise<void> {
  try {
    const output = await runBinary(resolveBinary(input.pgRestoreBin ?? process.env.PG_RESTORE_BIN, 'pg_restore'),
      ['--data-only', '--table=schema_migrations', '--file=-', input.dumpPath], {
        timeoutMs: 60_000, signal: input.signal,
        env: postgresConnectionEnv(input.databaseUrlForEnv, 'postgres'),
      });
    const versions: string[] = [];
    let started = false, ended = false;
    for (const line of output.stdout.split('\n')) {
      if (line.startsWith('COPY ')) {
        if (started || line !== 'COPY public.schema_migrations (version, applied_at) FROM stdin;') {
          throw new Error('unsupported ledger COPY');
        }
        started = true;
      } else if (started && !ended) {
        if (line === '\\.') { ended = true; continue; }
        const fields = line.split('\t');
        if (fields.length !== 2) throw new Error('invalid ledger COPY row');
        versions.push(fields[0]!);
      }
    }
    if (!started || !ended) throw new Error('ledger COPY is missing');
    assertExactRecoveryVersions(versions.sort(), input.catalog, input.expectedHead);
  } catch (error) {
    const reason = error instanceof Error && /^RECOVERY_[A-Z_]+$/.test(error.message)
      ? error.message : 'backup migration history does not match the verified catalog';
    throw new RestorePostgresError(reason, 'RESTORE_INTEGRITY_FAILED');
  }
}

async function dropCreatedDatabase(pool: CatalogClient, database: string): Promise<void> {
  await pool.query(`DROP DATABASE ${quoteIdentifier(database)}`);
}

/**
 * Inspect pg_restore's archive and create a target only after every
 * pre-mutation check has succeeded. The target is never dropped unless this
 * invocation created it and the caller explicitly allows failure cleanup.
 */
export async function restoreDumpIntoNewDatabase(input: {
  adminDatabaseUrl: string;
  targetDatabase: string;
  dumpPath: string;
  sourceServerVersion: string;
  productionDatabaseUrl?: string | null;
  pgRestoreBin?: string;
  keepFailedTarget?: boolean;
  platformRoles?: PlatformRoles;
  profile?: AccessProfile;
  accessAdminDatabaseUrl?: string;
  invocationId?: string;
  signal?: AbortSignal;
}): Promise<NewTargetRestoreResult> {
  assertNotProductionTarget(input.targetDatabase, input.adminDatabaseUrl, input.productionDatabaseUrl);
  const adminUrl = maintenanceDatabaseUrl(input.adminDatabaseUrl);
  const targetUrl = targetDatabaseUrl(input.adminDatabaseUrl, input.targetDatabase);
  const pool = new Pool({ connectionString: adminUrl, max: 1, connectionTimeoutMillis: 5_000 });
  const pgRestoreBin = resolveBinary(input.pgRestoreBin ?? process.env.PG_RESTORE_BIN, 'pg_restore');
  let binding: RestoreTargetBinding | undefined;
  try {
    const creator = await pool.connect();
    creator.on('error', () => undefined);
    try {
      if (input.platformRoles) {
        assertPlatformRestoreAdmin(input.adminDatabaseUrl, input.accessAdminDatabaseUrl, input.platformRoles);
        if (input.profile?.kind === 'v5b') {
          await verifyV5bRoleContract(creator, input.platformRoles, input.profile.guard);
        } else {
          await verifyPlatformRoleContract(creator, input.platformRoles);
        }
      }
      if (input.accessAdminDatabaseUrl) {
        await assertRestoreClusters(creator, input.accessAdminDatabaseUrl, input.profile?.kind === 'v5b');
      }
      if (await readTargetBinding(creator, input.targetDatabase)) {
        throw new RestorePostgresError('target database already exists; overwrite is forbidden');
      }
      const restoreVersion = await inspectPgDumpArchive({
        dumpPath: input.dumpPath,
        sourceServerVersion: input.sourceServerVersion,
        pgRestoreBin,
        databaseUrlForEnv: input.adminDatabaseUrl,
        signal: input.signal,
      });
      const database = quoteIdentifier(input.targetDatabase);
      const prefix = input.platformRoles ? FENCED_RESTORE_INVOCATION_PREFIX : 'servora-br7:';
      const invocation = prefix + (input.invocationId ?? randomUUID());
      if (!/^servora-br7(?:-fenced)?:[a-f0-9-]{36}$/.test(invocation)) throw new RestorePostgresError('invalid restore invocation');
      await creator.query(`CREATE DATABASE ${database} ALLOW_CONNECTIONS false`);
      const created = await readTargetBinding(creator, input.targetDatabase);
      if (!created?.identity) throw new RestorePostgresError('restore target creation identity unavailable');
      await creator.query(`COMMENT ON DATABASE ${database} IS '${invocation}'`);
      binding = { database: input.targetDatabase, identity: created.identity, invocation,
        retainedOnFailure: input.platformRoles !== undefined };
      if (input.platformRoles) await creator.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
      await creator.query(`ALTER DATABASE ${database} ALLOW_CONNECTIONS true`);
      try {
        await loadBoundArchive({ pgRestoreBin, dumpPath: input.dumpPath, databaseUrl: targetUrl, binding, signal: input.signal });
      } catch {
        throw new RestorePostgresError('pg_restore failed before target validation', 'RESTORE_PG_RESTORE_FAILED');
      }
      return {
        targetDatabase: input.targetDatabase, targetDatabaseUrl: targetUrl, binding,
        createdByInvocation: true, pgRestoreVersion: restoreVersion,
      };
    } finally { creator.release(true); }
  } catch (error) {
    if (binding && !input.keepFailedTarget) await cleanFailedRestoreTarget(input.adminDatabaseUrl, binding).catch(() => undefined);
    throw error;
  } finally {
    await pool.end();
  }
}

async function assertRestoreClusters(creator: CatalogClient, accessAdminDatabaseUrl: string, requireSuperuser: boolean) {
  const pool = new Pool({ connectionString: maintenanceDatabaseUrl(accessAdminDatabaseUrl), max: 1, connectionTimeoutMillis: 5_000 });
  const sql = `SELECT ${clusterIdentifierSql} AS identity`;
  try {
    if (requireSuperuser) {
      const admin = await pool.query('SELECT rolsuper FROM pg_roles WHERE rolname=current_user');
      if (admin.rows[0]?.rolsuper !== true) {
        throw new RestorePostgresError('V5b seal requires a separate superuser', 'RESTORE_INTEGRITY_FAILED');
      }
    }
    const expected = await creator.query<{ identity: string }>(sql);
    const actual = await pool.query<{ identity: string }>(sql);
    if (!expected.rows[0]?.identity || expected.rows[0].identity !== actual.rows[0]?.identity) {
      throw new RestorePostgresError('restore connections disagree on cluster identity', 'RESTORE_INTEGRITY_FAILED');
    }
  } finally { await pool.end(); }
}

/** Only called for a new target owned by this restore invocation, after the
 * ledger/domain checks and operator reset. Legacy releases keep their ACL path. */
export function assertPlatformRestoreAdmin(restoreUrl: string, accessAdminUrl: string | undefined, roles: PlatformRoles) {
  try {
    const loader = new URL(restoreUrl);
    const admin = new URL(accessAdminUrl ?? '');
    for (const url of [loader, admin]) {
      // Keep both channels on the same explicit endpoint. Driver-specific
      // connection-string options must not redirect one side to another host.
      if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username
        || [...url.searchParams.keys()].some((key) => !['sslmode', 'sslrootcert', 'sslcert', 'sslkey'].includes(key))) throw new Error();
    }
    const logins = [loader, admin].map((url) => decodeURIComponent(url.username));
    if (endpointKey(restoreUrl) !== endpointKey(accessAdminUrl!) || logins[0] === logins[1]
      || logins.some((login) => Object.values(roles).includes(login))) throw new Error();
  } catch {
    throw new RestorePostgresError('separate platform access admin on the restore endpoint is required', 'RESTORE_INTEGRITY_FAILED');
  }
}

export async function sealRestoredPlatformAccess(
  target: NewTargetRestoreResult, accessAdminUrl: string, roles: PlatformRoles, catalog: MigrationCatalog,
  profile?: AccessProfile,
) {
  assertPlatformRestoreAdmin(target.targetDatabaseUrl, accessAdminUrl, roles);
  try {
    await withBoundRestoreTarget(targetDatabaseUrl(accessAdminUrl, target.targetDatabase), target.binding, async (client) => {
      await configurePlatformAccess(client, {
        database: target.targetDatabase,
        previousOwner: decodeURIComponent(new URL(target.targetDatabaseUrl).username),
        roles, profile, expectedIdentity: target.binding.identity, expectedRestoreInvocation: target.binding.invocation,
        expectedVersions: catalog.entries.map(({ version }) => version),
      });
    });
  } catch {
    throw new RestorePostgresError('restored platform ACL validation failed', 'RESTORE_INTEGRITY_FAILED');
  }
}

export type RestoredDatabaseEvidence = {
  schemaVersion: string;
  relations: string[];
  users: number;
  jobCards: number;
  orphanJobCards: number;
  nonTerminalBackupRuns: number;
  activeRestoreRuns: number;
  workerStateRows: number;
};

/** Validate schema and a small set of domain invariants without emitting rows. */
export async function validateRestoredDatabase(
  databaseUrl: string,
  manifest: Pick<RestoreManifestV1, 'database'>,
  catalog: MigrationCatalog,
  binding?: RestoreTargetBinding,
): Promise<RestoredDatabaseEvidence> {
  try {
    return await withBoundRestoreTarget(databaseUrl, binding, async (client) => {
      const relations: string[] = [];
      for (const relation of CORE_RELATIONS) {
        const result = await client.query<{ relation: string | null }>('SELECT to_regclass($1) AS relation', [relation]);
        if (!result.rows[0]?.relation) throw new RestorePostgresError(`required relation is missing: ${relation}`, 'RESTORE_INTEGRITY_FAILED');
        relations.push(relation);
      }
      const schemaVersion = await assertExactRecoveryHistory(client, catalog, manifest.database.schemaVersion);
      if (isOutcomeHead(schemaVersion)) {
        if (!binding) throw new RestorePostgresError('bound outcome target required', 'RESTORE_INTEGRITY_FAILED');
        await client.query('BEGIN');
        try {
          await assertRestoreBinding(client, binding);
          await resealRestoredGuards(client);
          await assertRestoredDeliveryMarkers(client);
          if (schemaVersion === ENG_HEAD) {
            // ENG-2b: semantic history checks after the ENG-1 slot reseal.
            try {
              await assertRestoredMeetingHistory(client);
            } catch (error) {
              if (error instanceof MeetingHistoryRestoreError) {
                throw new RestorePostgresError(
                  `restored meeting history is inconsistent: ${error.category}`,
                  'RESTORE_INTEGRITY_FAILED',
                );
              }
              throw error;
            }
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
      const counts = await client.query<{
        users: string;
        job_cards: string;
        orphan_job_cards: string;
        orphan_accountability_facts: string;
        non_terminal_backup_runs: string;
        active_restore_runs: string;
        worker_state_rows: string;
      }>(
        `SELECT
           (SELECT COUNT(*)::text FROM users) AS users,
           (SELECT COUNT(*)::text FROM job_cards) AS job_cards,
           (SELECT COUNT(*)::text FROM job_cards j LEFT JOIN users u ON u.id = j.assigned_to
              WHERE j.assigned_to IS NOT NULL AND u.id IS NULL) AS orphan_job_cards,
           (SELECT COUNT(*)::text FROM job_card_accountability_facts f
              LEFT JOIN job_cards j
                ON j.organization_id = f.organization_id AND j.id = f.job_card_id
              LEFT JOIN users responsible
                ON responsible.organization_id = f.organization_id AND responsible.id = f.responsible_user_id
              LEFT JOIN users actor
                ON actor.organization_id = f.organization_id AND actor.id = f.actor_user_id
              LEFT JOIN job_card_schedule_revisions r
                ON r.organization_id = f.organization_id AND r.job_card_id = f.job_card_id
               AND r.revision_no = f.schedule_revision_no
              LEFT JOIN job_card_activity_logs a
                ON a.organization_id = f.organization_id AND a.job_card_id = f.job_card_id
               AND a.id = f.source_activity_id
              WHERE j.id IS NULL OR responsible.id IS NULL OR actor.id IS NULL
                 OR r.revision_no IS NULL OR a.id IS NULL) AS orphan_accountability_facts,
           (SELECT COUNT(*)::text FROM backup_runs WHERE status IN ('QUEUED', 'RUNNING')) AS non_terminal_backup_runs,
           (SELECT COUNT(*)::text FROM restore_runs WHERE status = 'RUNNING') AS active_restore_runs,
           (SELECT COUNT(*)::text FROM backup_worker_state) AS worker_state_rows`,
      );
      const row = counts.rows[0]!;
      const orphanJobCards = Number(row.orphan_job_cards);
      if (!Number.isSafeInteger(orphanJobCards) || orphanJobCards !== 0) {
        throw new RestorePostgresError('restored job card references are inconsistent', 'RESTORE_INTEGRITY_FAILED');
      }
      const orphanAccountabilityFacts = Number(row.orphan_accountability_facts);
      if (!Number.isSafeInteger(orphanAccountabilityFacts) || orphanAccountabilityFacts !== 0) {
        throw new RestorePostgresError('restored accountability fact references are inconsistent', 'RESTORE_INTEGRITY_FAILED');
      }
      return {
        schemaVersion,
        relations,
        users: Number(row.users),
        jobCards: Number(row.job_cards),
        orphanJobCards,
        nonTerminalBackupRuns: Number(row.non_terminal_backup_runs),
        activeRestoreRuns: Number(row.active_restore_runs),
        workerStateRows: Number(row.worker_state_rows),
      };
    });
  } catch (error) {
    if (error instanceof RestorePostgresError) throw error;
    throw new RestorePostgresError('restored database validation failed', 'RESTORE_INTEGRITY_FAILED');
  }
}

/** Marked targets stay fenced for an operator on failure. PostgreSQL DROP
 * DATABASE cannot assert an OID atomically with a name-based drop. A later
 * connection, including the ACL admin channel, never drops a marked target.
 * The legacy path retains its existing cleanup for a matching invocation. */
export async function cleanFailedRestoreTarget(creatorUrl: string, binding: RestoreTargetBinding): Promise<void> {
  if (binding.retainedOnFailure) return;
  const pool = new Pool({ connectionString: maintenanceDatabaseUrl(creatorUrl), max: 1, connectionTimeoutMillis: 5_000 });
  try {
    const creator = await pool.connect();
    creator.on('error', () => undefined);
    try {
      const current = await readTargetBinding(creator, binding.database);
      if (current?.identity === binding.identity && current.invocation === binding.invocation) {
        await dropCreatedDatabase(creator, binding.database);
      }
    } finally { creator.release(true); }
  } finally { await pool.end(); }
}
