import { engAclDigest, engProfileForHead, type ProfileVersion } from './eng-acl-digest.js';
import { type AccessProfile, guardReads, installEngProfile, verifyEngProfile } from './eng-profile.js';
import { isOutcomeHead, OUTCOME_FOLLOWUP_HEAD, OUTCOME_WITHDRAWAL_HEAD, OUTCOME_CONTINUITY_HEAD, OUTCOME_HEAD, outcomeGuardHashesFor, outcomeTables, outcomeMutable, verifyOutcomeGuards } from './outcome-access.js';
import { ledgerTables, ledgerViews, ledgerRoutines, cancellationRoutine, grantLedgerAccess, verifyLedgerAccess } from './eng-ledger-inventory.js';
import { ENG_HEAD, LEDGER_HEAD, ENG_V2_HEAD, CALLBACK_HEAD, hasEngDeclarationGuard, isEngHead, engTables, verifyEngGuards, verifyEngInventory } from './eng-access.js';
import type { PoolClient } from 'pg';

import { MIGRATION_ADVISORY_LOCK_KEY } from './index.js';

export const PLATFORM_ACCESS_V1 = 'servora-platform-db-access-v1';
export const PLATFORM_ACCESS_V2 = 'servora-platform-db-access-v2';
export const PLATFORM_ACCESS_V3 = 'servora-platform-db-access-v3';
export const PLATFORM_ACCESS_V4 = 'servora-platform-db-access-v4';
export const PLATFORM_ACCESS_V5 = 'servora-platform-db-access-v5';
export const PLATFORM_ACCESS_V1_HEAD = '078_sale_delivery_attempt_foundation';
export const PLATFORM_ACCESS_V2_HEAD = '079_sale_delivery_attempts_writer';
export const PLATFORM_ACCESS_V3_HEAD = '080_demo_data_retirement';
export const PLATFORM_ACCESS_V4_HEAD = '081_user_avatars';
export const PLATFORM_ACCESS_V6 = 'servora-platform-db-access-v6';
export const PLATFORM_ACCESS_V6_HEAD = OUTCOME_HEAD;
export const PLATFORM_ACCESS_V7 = 'servora-platform-db-access-v7';
export const PLATFORM_ACCESS_V7_HEAD = OUTCOME_CONTINUITY_HEAD;
export const PLATFORM_ACCESS_V8 = 'servora-platform-db-access-v8';
export const PLATFORM_ACCESS_V8_HEAD = OUTCOME_WITHDRAWAL_HEAD;
export const PLATFORM_ACCESS_V9 = 'servora-platform-db-access-v9';
export const PLATFORM_ACCESS_V9_HEAD = OUTCOME_FOLLOWUP_HEAD;
export const PLATFORM_ACCESS_V10 = 'servora-platform-db-access-v10';
export const PLATFORM_ACCESS_V10_HEAD = ENG_HEAD;
export const PLATFORM_ACCESS_V11 = 'servora-platform-db-access-v11';
export const PLATFORM_ACCESS_V11_HEAD = ENG_V2_HEAD;
export const PLATFORM_ACCESS_V12 = 'servora-platform-db-access-v12';
export const PLATFORM_ACCESS_V12_HEAD = CALLBACK_HEAD;
export const PLATFORM_ACCESS_V13 = 'servora-platform-db-access-v13';
export const PLATFORM_ACCESS_V13_HEAD = LEDGER_HEAD;

// These relations must never enter the general CRUD grant list.
function ledgerRelations(head?: string) {
  return head === LEDGER_HEAD ? [...ledgerTables, ...ledgerViews] : [];
}
export const PLATFORM_ACCESS_V5_HEAD = '082_past_meeting_recovery';

export const PLATFORM_ACCESS_MARKER = 'platform-db-access.version';

const applicationTablesBefore080 = `
  audit_events backup_policy backup_runs backup_storage backup_worker_state
  calendar_event_activity_logs calendar_events calendar_reminders contacts
  conversation_participants conversation_user_states conversations
  customer_duplicate_review_events customer_duplicate_reviews customers
  demo_dataset_purge_operations demo_datasets in_app_notifications
  installation_module_state job_action_locations job_card_accountability_facts
  job_card_activity_logs job_card_assignment_history job_card_assignment_offer_notifications
  job_card_assignment_offers job_card_change_requests job_card_delivery_items
  job_card_early_start_authorizations job_card_lateness_alert_deliveries
  job_card_lifecycle_intents job_card_meeting_details job_card_notes
  job_card_overdue_incidents job_card_overdue_notification_deliveries job_card_sale_details
  job_card_sale_items job_card_schedule_revisions job_card_submission_episode_activations
  job_card_submission_reminders job_cards messages messaging_activity_logs
  operator_account_capabilities operator_accounts operator_audit_events operator_sessions
  organizations processed_actions products realtime_events restore_runs
  reverse_geocoding_quota_buckets sessions staff_confidential_notes staff_profiles
  users web_push_deliveries web_push_subscriptions weekly_report_recurrences
  weekly_report_submissions weekly_reports
`.trim().split(/\s+/);

const retiredTables = ['demo_dataset_purge_operations', 'demo_datasets'];
const retiredColumnsOn = ['users', 'customers', 'products', 'job_cards', 'conversations', 'calendar_events'];
const retiredIndexes = ['customers_duplicate_source_idx', ...retiredColumnsOn.map((table) => `${table}_demo_dataset_idx`)];
const applicationTables080 = applicationTablesBefore080.filter((table) => !retiredTables.includes(table));

const applicationTables081 = [...applicationTables080, 'user_avatars'];

const platformContracts = [
  [PLATFORM_ACCESS_V1, PLATFORM_ACCESS_V1_HEAD, applicationTablesBefore080],
  [PLATFORM_ACCESS_V2, PLATFORM_ACCESS_V2_HEAD, applicationTablesBefore080],
  [PLATFORM_ACCESS_V3, PLATFORM_ACCESS_V3_HEAD, applicationTables080],
  [PLATFORM_ACCESS_V4, PLATFORM_ACCESS_V4_HEAD, applicationTables081],
  [PLATFORM_ACCESS_V5, PLATFORM_ACCESS_V5_HEAD, applicationTables081],
  [PLATFORM_ACCESS_V6, PLATFORM_ACCESS_V6_HEAD, [...applicationTables081, ...outcomeTables]],
  [PLATFORM_ACCESS_V7, PLATFORM_ACCESS_V7_HEAD, [...applicationTables081, ...outcomeTables]],
  [PLATFORM_ACCESS_V8, PLATFORM_ACCESS_V8_HEAD, [...applicationTables081, ...outcomeTables]],
  [PLATFORM_ACCESS_V9, PLATFORM_ACCESS_V9_HEAD, [...applicationTables081, ...outcomeTables]],
  [PLATFORM_ACCESS_V13, PLATFORM_ACCESS_V13_HEAD, [...applicationTables081, ...outcomeTables, ...engTables]],
  [PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V12_HEAD, [...applicationTables081, ...outcomeTables, ...engTables]],
  [PLATFORM_ACCESS_V11, PLATFORM_ACCESS_V11_HEAD, [...applicationTables081, ...outcomeTables, ...engTables]],
  [PLATFORM_ACCESS_V10, PLATFORM_ACCESS_V10_HEAD, [...applicationTables081, ...outcomeTables, ...engTables]],
] as const;

export function platformContractHead(marker: string): string | undefined {
  return platformContracts.find(([version]) => version === marker)?.[1];
}

export function platformContractMarker(head: string | undefined): string | undefined {
  return platformContracts.find(([, version]) => version === head)?.[0];
}

function reviewedApplicationTables(head: string | undefined): readonly string[] {
  const contract = platformContracts.find(([, version]) => version === head);
  if (!contract) throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
  return contract[2];
}

async function readPlatformLedgerHead(client: QueryClient): Promise<string | undefined> {
  const history = await client.query<{ version: string }>('SELECT version FROM public.schema_migrations ORDER BY version DESC LIMIT 1');
  return history.rows[0]?.version;
}

export async function assertLegacyPlatformRollback(client: QueryClient, database: string, runtime: string) {
  platformIdentifier(database);
  platformIdentifier(runtime);
  await assertPlatformRuntimeIdentity(client, runtime);
  const applicationTables = reviewedApplicationTables(await readPlatformLedgerHead(client));
  const { rows } = await client.query<{ valid: boolean }>(`
    SELECT current_database()=$1 AND EXISTS
      (SELECT 1 FROM pg_database WHERE datname=$1 AND pg_get_userbyid(datdba)=$2)
      AND has_schema_privilege($2, 'public', 'USAGE')
      AND has_sequence_privilege($2, 'public.realtime_events_id_seq', 'USAGE')
      AND NOT EXISTS (SELECT 1 FROM unnest($3::text[]) t(name)
        WHERE NOT (has_table_privilege($2, format('public.%I', t.name),'SELECT')
          AND has_table_privilege($2, format('public.%I', t.name),'INSERT')
          AND has_table_privilege($2, format('public.%I', t.name),'UPDATE')
          AND has_table_privilege($2, format('public.%I', t.name),'DELETE'))) AS valid
  `, [database, runtime, applicationTables]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_LEGACY_ROLLBACK_UNVERIFIED');
}

// R4 already holds the migration lock on a second, live backend. Its own
// QUIESCENCE check excludes that PID. Never exempt a client by name alone.
export async function assertRebindIdle(client: QueryClient, heldGuard = false) {
  const result = await client.query(`
    SELECT 1 FROM pg_catalog.pg_stat_activity a
    WHERE a.datname = current_database() AND a.pid <> pg_backend_pid()
      AND ($1::boolean AND a.usename = current_user
        AND a.application_name = 'servora-med-recovery-guard' AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_database d ON d.oid = l.database
          WHERE d.datname = current_database() AND l.pid = a.pid AND l.locktype = 'advisory'
            AND l.classid = 0 AND l.objid = $2 AND l.objsubid = 1 AND l.granted AND l.mode = 'ExclusiveLock')) IS NOT TRUE
    UNION ALL SELECT 1 FROM pg_catalog.pg_prepared_xacts WHERE database = current_database()
    LIMIT 1
  `, [heldGuard, MIGRATION_ADVISORY_LOCK_KEY]);
  if (result.rows.length) throw new Error('PLATFORM_ACCESS_SESSIONS_PRESENT');
}

export async function verifyPlatformRuntime(pool: { connect(): Promise<PoolClient> }, env: NodeJS.ProcessEnv,
  expectedVersions: readonly string[], eng?: { guard: string; identity: string; profileVersion: ProfileVersion; requireIdle?: boolean; heldGuard?: boolean }) {
  const roles = readPlatformRoles(env);
  const client = await pool.connect();
  client.on('error', () => undefined);
  try {
    await client.query('SET search_path = pg_catalog, public');
    await assertPlatformRuntimeIdentity(client, roles.runtime);
    if (eng) await assertPlatformDatabaseIdentity(client, eng.identity);
    if (eng?.requireIdle) await assertRebindIdle(client, eng.heldGuard);
    await verifyPlatformAccess(client, env.PLATFORM_DB_NAME ?? '', roles, 'active',
      eng ? { kind: 'v5b', guard: eng.guard, profileVersion: eng.profileVersion } : { kind: 'v5a' });
    const { rows } = await client.query<{ version: string }>(
      'SELECT version FROM public.schema_migrations ORDER BY version ASC',
    );
    if (rows.length !== expectedVersions.length || rows.some(({ version }, index) => version !== expectedVersions[index])) {
      throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
    }
  } finally { client.release(true); }
}

export type PlatformRoles = { owner: string; migrator: string; runtime: string };
type QueryClient = Pick<PoolClient, 'query'>;

export function platformIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(value) || value.startsWith('pg_')) {
    throw new Error('PLATFORM_ACCESS_IDENTIFIER_INVALID');
  }
  return `"${value}"`;
}

export function readPlatformRoles(env: NodeJS.ProcessEnv): PlatformRoles {
  const roles = {
    owner: env.DB_SCHEMA_OWNER_ROLE ?? '',
    migrator: env.DB_MIGRATION_ROLE ?? '',
    runtime: env.DB_RUNTIME_ROLE ?? '',
  };
  validateRoleNames(roles);
  return roles;
}

function validateRoleNames(roles: PlatformRoles) {
  validateNames(Object.values(roles));
}

function validateNames(names: string[]) {
  names.forEach(platformIdentifier);
  if (new Set(names).size !== names.length) throw new Error('PLATFORM_ACCESS_ROLE_COLLISION');
}

type RoleRow = {
  rolname: string;
  rolcanlogin: boolean;
  unsafe: boolean;
};

async function verifyRoleAttributes(client: QueryClient, roles: PlatformRoles, names: string[]) {
  const result = await client.query<RoleRow>(`
    SELECT rolname, rolcanlogin,
           (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit) AS unsafe
    FROM pg_catalog.pg_roles WHERE rolname = ANY($1::name[])
  `, [names]);
  if (result.rows.length !== names.length || result.rows.some((row) =>
    row.unsafe || row.rolcanlogin !== (row.rolname === roles.migrator || row.rolname === roles.runtime))) {
    throw new Error('PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID');
  }
}

async function verifyMembership(client: QueryClient, roles: PlatformRoles, names: string[]) {
  const { rows } = await client.query<{ valid: boolean }>(`
    SELECT count(*) = 1 AND coalesce(bool_and(
      r.rolname = $1 AND u.rolname = $2 AND m.set_option
      AND NOT m.inherit_option AND NOT m.admin_option
    ), false) AS valid
    FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles u ON u.oid = m.member
    WHERE r.rolname = ANY($3::name[]) OR u.rolname = ANY($3::name[])
  `, [roles.owner, roles.migrator, names]);
  if (!rows[0]?.valid) throw new Error('PLATFORM_ACCESS_ROLE_MEMBERSHIP_INVALID');
}

export async function verifyPlatformRoleContract(client: QueryClient, roles: PlatformRoles) {
  await verifyRoleSet(client, roles, [roles.owner, roles.migrator, roles.runtime]);
}

export async function verifyV5bRoleContract(client: QueryClient, roles: PlatformRoles, guard: string) {
  await verifyRoleSet(client, roles, [roles.owner, roles.migrator, roles.runtime, guard]);
}

async function verifyRoleSet(client: QueryClient, roles: PlatformRoles, names: string[]) {
  validateNames(names);
  await verifyRoleAttributes(client, roles, names);
  await verifyMembership(client, roles, names);
}

export const FENCED_RESTORE_INVOCATION_PREFIX = 'servora-br7-fenced:';
type PlatformAccessMode = 'active' | 'restore-fenced';

// PostgreSQL 17's pgcrypto routines are extension members implemented in
// the reviewed extension library. Ordinary user functions are never allowed.
const pgcryptoRoutines = `
armor(bytea)=pg_armor
armor(bytea, text[], text[])=pg_armor
crypt(text, text)=pg_crypt
dearmor(text)=pg_dearmor
decrypt(bytea, bytea, text)=pg_decrypt
decrypt_iv(bytea, bytea, bytea, text)=pg_decrypt_iv
digest(bytea, text)=pg_digest
digest(text, text)=pg_digest
encrypt(bytea, bytea, text)=pg_encrypt
encrypt_iv(bytea, bytea, bytea, text)=pg_encrypt_iv
gen_random_bytes(integer)=pg_random_bytes
gen_random_uuid()=pg_random_uuid
gen_salt(text)=pg_gen_salt
gen_salt(text, integer)=pg_gen_salt_rounds
hmac(bytea, bytea, text)=pg_hmac
hmac(text, text, text)=pg_hmac
pgp_armor_headers(text)=pgp_armor_headers
pgp_key_id(bytea)=pgp_key_id_w
pgp_pub_decrypt(bytea, bytea)=pgp_pub_decrypt_text
pgp_pub_decrypt(bytea, bytea, text)=pgp_pub_decrypt_text
pgp_pub_decrypt(bytea, bytea, text, text)=pgp_pub_decrypt_text
pgp_pub_decrypt_bytea(bytea, bytea)=pgp_pub_decrypt_bytea
pgp_pub_decrypt_bytea(bytea, bytea, text)=pgp_pub_decrypt_bytea
pgp_pub_decrypt_bytea(bytea, bytea, text, text)=pgp_pub_decrypt_bytea
pgp_pub_encrypt(text, bytea)=pgp_pub_encrypt_text
pgp_pub_encrypt(text, bytea, text)=pgp_pub_encrypt_text
pgp_pub_encrypt_bytea(bytea, bytea)=pgp_pub_encrypt_bytea
pgp_pub_encrypt_bytea(bytea, bytea, text)=pgp_pub_encrypt_bytea
pgp_sym_decrypt(bytea, text)=pgp_sym_decrypt_text
pgp_sym_decrypt(bytea, text, text)=pgp_sym_decrypt_text
pgp_sym_decrypt_bytea(bytea, text)=pgp_sym_decrypt_bytea
pgp_sym_decrypt_bytea(bytea, text, text)=pgp_sym_decrypt_bytea
pgp_sym_encrypt(text, text)=pgp_sym_encrypt_text
pgp_sym_encrypt(text, text, text)=pgp_sym_encrypt_text
pgp_sym_encrypt_bytea(bytea, text)=pgp_sym_encrypt_bytea
pgp_sym_encrypt_bytea(bytea, text, text)=pgp_sym_encrypt_bytea
`.trim().split('\n');

// V10 V5a retains its historical table grants. V11 and later restrict both profiles.
function usesDetailColumns(head: string | undefined, guard?: string) {
  return guard !== undefined || hasEngDeclarationGuard(head);
}

async function verifyAuxiliaryInventory(client: QueryClient, head: string | undefined, owner: string, guard?: string) {
  if (isOutcomeHead(head)) {
    await verifyOutcomeGuards(client, owner, outcomeGuardHashesFor(head), head, guard);
  }
  if (isEngHead(head)) {
    await verifyEngGuards(client, owner, guard);
    await verifyEngInventory(client, head);
  }
  const { rows } = await client.query<{ valid: boolean }>(`
    SELECT
      NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname NOT IN
        ('public','pg_catalog','information_schema','pg_toast')
        AND NOT ($2 AND nspname='servora_guard') AND nspname !~ '^pg_(toast_)?temp_[0-9]+$')
      AND (SELECT array_agg(extname::text ORDER BY extname) FROM pg_extension)
        = ARRAY['pgcrypto','plpgsql']
      AND EXISTS (SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
        WHERE e.extname='pgcrypto' AND n.nspname='public'
          AND e.extversion='1.3')
      AND NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          JOIN pg_language l ON l.oid=p.prolang
        WHERE p.oid >= 16384 AND NOT ($2 AND n.nspname='servora_guard')
        AND NOT (n.nspname='public' AND p.proname=ANY($4::name[])) AND NOT (
          n.nspname='public' AND p.prokind='f' AND l.lanname='c'
          AND (p.proname || '(' || oidvectortypes(p.proargtypes) || ')=' || p.prosrc)=ANY($1::text[])
          AND p.probin='$libdir/pgcrypto' AND NOT p.prosecdef AND p.proconfig IS NULL
          AND EXISTS (
            SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid=d.refobjid
            WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid
              AND d.refclassid='pg_extension'::regclass AND d.deptype='e'
              AND e.extname='pgcrypto'
          )
        )
      )
      AND ($2 OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal))
      AND NOT EXISTS (SELECT 1 FROM pg_event_trigger)
      AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
          JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
          AND NOT ($3 AND c.relname='job_card_meeting_details')
          AND NOT ($5 AND c.relname='visit_cycles')
      ) AS valid
  `, [pgcryptoRoutines, isOutcomeHead(head), usesDetailColumns(head, guard), head === LEDGER_HEAD ? ledgerRoutines : [],
    head === LEDGER_HEAD && guard !== undefined]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
}

const deliveryIndex078 = 'job_cards_one_delivery_per_sale_idx';
const deliveryIndex079 = 'job_cards_one_open_or_completed_delivery_per_sale_idx';
// Canonical PostgreSQL 17 deparse of the reviewed migration predicates.
const deliveryPredicate078 = '(delivery_source_sale_id IS NOT NULL)';
// pg_restore deparses the same two status constants with element casts.
const deliveryPredicates079 = [
  "((delivery_source_sale_id IS NOT NULL) AND ((status)::text <> ALL ((ARRAY['CANCELLED'::character varying, 'INVALIDATED'::character varying])::text[])))",
  "((delivery_source_sale_id IS NOT NULL) AND ((status)::text <> ALL (ARRAY[('CANCELLED'::character varying)::text, ('INVALIDATED'::character varying)::text])))",
];

async function verifyIndexContract(client: QueryClient, head: string | undefined) {
  const current = head !== PLATFORM_ACCESS_V1_HEAD;
  const { rows } = await client.query<{ valid: boolean }>(`
    SELECT count(*) = 1 AND count(*) FILTER (
      WHERE c.relname=$1 AND a.amname='btree' AND ix.indisvalid AND ix.indisready AND ix.indislive
        AND ix.indisunique AND ix.indimmediate AND NOT ix.indnullsnotdistinct
        AND ix.indrelid='public.job_cards'::regclass AND ix.indpred IS NOT NULL
        AND ix.indnkeyatts=2 AND ix.indnatts=2
        AND pg_get_indexdef(ix.indexrelid,1,false)='organization_id'
        AND pg_get_indexdef(ix.indexrelid,2,false)='delivery_source_sale_id'
        AND pg_get_expr(ix.indpred,ix.indrelid,false)=ANY($3::text[])
    )=1 AS valid
    FROM pg_index ix JOIN pg_class c ON c.oid=ix.indexrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_am a ON a.oid=c.relam
    WHERE n.nspname='public' AND c.relname=ANY($2::name[])
  `, [current ? deliveryIndex079 : deliveryIndex078, [deliveryIndex078, deliveryIndex079],
    current ? deliveryPredicates079 : [deliveryPredicate078]]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_INDEX_CONTRACT_MISMATCH');
}

async function verifyInventory(client: QueryClient, applicationTables: readonly string[], head: string | undefined) {
  const result = await client.query<{ relname: string; relkind: string }>(`
    SELECT c.relname, c.relkind FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f','S')
    ORDER BY c.relname
  `);
  const names = result.rows.map(({ relname }) => relname).sort();
  const expected = [...applicationTables, ...ledgerRelations(head), 'schema_migrations', 'realtime_events_id_seq'].sort();
  if (names.length !== expected.length || expected.some((name, index) => names[index] !== name)
    || result.rows.some(({ relname, relkind }) => relkind !== (relname === 'realtime_events_id_seq' ? 'S' : head === LEDGER_HEAD && ledgerViews.includes(relname) ? 'v' : 'r'))) {
    throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  }
  const { rows } = await client.query<{ columns: number; indexes: number }>(`
    SELECT
      (SELECT count(*)::int FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
        JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND a.attnum>0 AND NOT a.attisdropped
          AND c.relname=ANY($1::name[]) AND a.attname IN ('demo_dataset_id','data_class')) AS columns,
      (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind='i' AND c.relname=ANY($2::name[])) AS indexes
  `, [retiredColumnsOn, retiredIndexes]);
  const retired = head === PLATFORM_ACCESS_V3_HEAD || head === PLATFORM_ACCESS_V4_HEAD
    || head === PLATFORM_ACCESS_V5_HEAD || isOutcomeHead(head);
  if (rows[0]?.columns !== (retired ? 0 : retiredColumnsOn.length * 2)
    || rows[0]?.indexes !== (retired ? 0 : retiredIndexes.length)) {
    throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  }
}

async function verifyOwnershipTransferScope(client: QueryClient, database: string, fromRole: string,
  applicationTables: readonly string[], head?: string) {
  const { rows } = await client.query<{ invalid: boolean }>(`
    SELECT EXISTS (
      SELECT 1 FROM pg_shdepend d
      JOIN pg_roles r ON r.oid = d.refobjid
      WHERE r.rolname = $1 AND d.refclassid = 'pg_authid'::regclass AND d.deptype = 'o'
        AND (d.dbid = 0 OR d.dbid = (SELECT oid FROM pg_database WHERE datname = $2))
        AND NOT (
          (d.dbid = 0 AND d.classid = 'pg_database'::regclass
            AND d.objid = (SELECT oid FROM pg_database WHERE datname = $2))
          OR (d.dbid <> 0 AND d.classid = 'pg_class'::regclass AND EXISTS (
            SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.oid = d.objid AND n.nspname = 'public'
              AND (c.relname = ANY($3::name[]) OR EXISTS (
                SELECT 1 FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid
                WHERE i.indexrelid = c.oid AND t.relnamespace = n.oid AND t.relname = ANY($3::name[])
              ))
          ))
          OR (d.dbid <> 0 AND d.classid = 'pg_namespace'::regclass
            AND EXISTS (SELECT 1 FROM pg_namespace n WHERE n.oid = d.objid AND n.nspname = 'public'))
          OR ($4 AND d.dbid<>0 AND d.classid='pg_namespace'::regclass AND d.objid=to_regnamespace('servora_guard'))
          OR ($4 AND d.dbid<>0 AND d.classid='pg_proc'::regclass AND EXISTS (
            SELECT FROM pg_proc p WHERE p.oid=d.objid AND p.pronamespace=to_regnamespace('servora_guard')
              AND p.proname IN ('outcome_write_guard','outcome_commit_guard') AND p.pronargs=0))
          OR ($5 AND d.dbid<>0 AND d.classid='pg_proc'::regclass AND EXISTS (
            SELECT FROM pg_proc p WHERE p.oid=d.objid AND p.pronamespace=to_regnamespace('servora_guard')
              AND p.proname IN ('eng_history_write','eng_history_commit','eng_declaration_guard') AND p.pronargs=0))
          OR (d.dbid<>0 AND d.classid='pg_proc'::regclass AND EXISTS (
            SELECT FROM pg_proc p WHERE p.oid=d.objid AND p.pronamespace='public'::regnamespace
              AND p.proname=ANY($6::name[])))
          OR (d.dbid <> 0 AND d.classid = 'pg_extension'::regclass
            AND EXISTS (SELECT 1 FROM pg_extension e WHERE e.oid = d.objid AND e.extname = 'pgcrypto'))
        )
    ) AS invalid
  `, [fromRole, database, [...applicationTables, ...ledgerRelations(head), 'schema_migrations', 'realtime_events_id_seq'], applicationTables.includes('job_outcome_reviews'), isEngHead(head),
    head === LEDGER_HEAD ? ledgerRoutines : []]);
  if (rows[0]?.invalid !== false) throw new Error('PLATFORM_ACCESS_REASSIGN_SCOPE_UNSAFE');
}

export async function assertPlatformRuntimeIdentity(client: QueryClient, runtime: string) {
  const result = await client.query<{ correct: boolean }>(
    'SELECT session_user = $1 AND current_user = $1 AS correct', [runtime],
  );
  if (!result.rows[0]?.correct) throw new Error('PLATFORM_ACCESS_RUNTIME_IDENTITY_MISMATCH');
}

export async function platformDatabaseIdentity(client: QueryClient) {
  const result = await client.query<{ identity: string }>(`
    SELECT (SELECT system_identifier::text FROM pg_catalog.pg_control_system()) || ':' || oid::text AS identity
    FROM pg_catalog.pg_database WHERE datname = pg_catalog.current_database()
  `);
  return result.rows[0]!.identity;
}

export async function assertPlatformDatabaseIdentity(client: QueryClient, expected: string) {
  if (!/^[0-9]{1,20}:[0-9]{1,10}$/.test(expected) || await platformDatabaseIdentity(client) !== expected) {
    throw new Error('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
  }
}

/** Catalog-only evidence for an operator. Never reads connection strings,
 * pg_authid or any application rows. */
export async function inspectPlatformAccess(client: QueryClient, database: string, roles: PlatformRoles) {
  const { rows } = await client.query(`
    SELECT d.datname AS database, pg_get_userbyid(d.datdba) AS owner,
           (SELECT system_identifier::text FROM pg_control_system()) || ':' || d.oid::text AS identity,
           d.datacl AS database_acl,
           (SELECT jsonb_agg(jsonb_build_object('schema',nspname,'owner',pg_get_userbyid(nspowner),'acl',nspacl))
             FROM pg_namespace WHERE nspname = 'public') AS schemas,
           (SELECT jsonb_agg(jsonb_build_object('name',c.relname,'type',c.relkind,'owner',pg_get_userbyid(c.relowner),'acl',c.relacl) ORDER BY c.relname)
             FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f','S')) AS relations,
           (SELECT jsonb_agg(jsonb_build_object('relation',c.relname,'column',a.attname,'acl',a.attacl) ORDER BY c.relname,a.attnum)
             FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL) AS column_acl,
           (SELECT jsonb_agg(jsonb_build_object('function',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),'acl',p.proacl))
             FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
           (SELECT jsonb_agg(jsonb_build_object('trigger',t.tgname,'enabled',t.tgenabled,'table',c.relname))
             FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
             WHERE n.nspname='public' AND NOT t.tgisinternal) AS triggers,
           (SELECT jsonb_agg(jsonb_build_object('owner',r.rolname,'ns',a.defaclnamespace,'type',a.defaclobjtype,'acl',a.defaclacl))
             FROM pg_default_acl a JOIN pg_roles r ON r.oid=a.defaclrole WHERE r.rolname=ANY($2::name[])) AS default_acl,
           (SELECT jsonb_agg(jsonb_build_object('role',pg_get_userbyid(roleid),'member',pg_get_userbyid(member),
                'admin',admin_option,'inherit',inherit_option,'set',set_option))
             FROM pg_auth_members WHERE pg_get_userbyid(member) = ANY($2::name[])
                OR pg_get_userbyid(roleid) = ANY($2::name[])) AS memberships
    FROM pg_database d WHERE d.datname = current_database() AND d.datname = $1
  `, [database, Object.values(roles)]);
  if (rows.length !== 1) throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
  return rows[0];
}

async function checkProfileRoles(client: QueryClient, roles: PlatformRoles, profile: AccessProfile) {
  if (profile.kind === 'v5a') {
    await verifyPlatformRoleContract(client, roles);
    return undefined;
  }
  if (profile.kind !== 'v5b') throw new Error('PLATFORM_ACCESS_PROFILE_INVALID');
  await verifyV5bRoleContract(client, roles, profile.guard);
  return profile.guard;
}

async function assertReviewedLedger(client: QueryClient, expectedVersions: readonly string[]) {
  const history = await client.query<{ version: string }>(
    'SELECT version FROM public.schema_migrations ORDER BY version ASC',
  );
  if (history.rows.length !== expectedVersions.length
    || history.rows.some(({ version }, index) => version !== expectedVersions[index])) {
    throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
  }
}

// The host coordinator must already have fenced writers and recorded pending.
// The migrator runs separately between these two admin transactions.
export async function transferEngGuardOwnership(client: QueryClient, input: {
  database: string; roles: PlatformRoles; profile: Extract<AccessProfile, { kind: 'v5b' }>;
  expectedIdentity: string; expectedVersions: readonly string[];
}, phase: 'prepare' | 'finish' | 'upgrade-v2' | 'upgrade-v3') {
  const { database, roles, profile, expectedVersions } = input;
  if (profile.kind !== 'v5b' || !['prepare', 'finish', 'upgrade-v2', 'upgrade-v3'].includes(phase)) {
    throw new Error('PLATFORM_ACCESS_PROFILE_INVALID');
  }
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL search_path = pg_catalog, public');
    await requireEngAdmin(client);
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
    await assertPlatformDatabaseIdentity(client, input.expectedIdentity);
    const target = await client.query(`
      SELECT current_database() = $1 AND NOT coalesce(
        starts_with(shobj_description(oid,'pg_database'), $2), false) AS valid
      FROM pg_database WHERE datname=current_database()
    `, [database, FENCED_RESTORE_INVOCATION_PREFIX]);
    if (target.rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
    await assertReviewedLedger(client, expectedVersions);
    const preparing = phase === 'prepare';
    // Each explicit upgrade checks the preceding grants and the new
    // physical guards before widening access in the same transaction.
    const head = expectedVersions.at(-1);
    if ((phase === 'upgrade-v2' && head !== ENG_V2_HEAD && head !== CALLBACK_HEAD)
      || (phase === 'upgrade-v3' && head !== LEDGER_HEAD)) throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
    const upgrade = phase === 'upgrade-v2' || phase === 'upgrade-v3' ? phase : undefined;
    await verifyAccessState(client, database, roles, 'active', profile, !preparing, upgrade);
    if (upgrade === 'upgrade-v3') {
      // Require the existing typed V12 grants and an ungranted 090 ledger first.
      await grantLedgerAccess(client, platformIdentifier(roles.runtime), true);
    } else if (upgrade === 'upgrade-v2') {
      await installEngProfile(client, platformIdentifier(profile.guard), platformIdentifier(roles.runtime), false, true);
    }
    await changeEngRoutineOwner(client, preparing ? roles.owner : profile.guard, roles.runtime);
    await verifyAccessState(client, database, roles, 'active', profile, preparing);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function requireEngAdmin(client: QueryClient) {
  const admin = await client.query('SELECT rolsuper FROM pg_roles WHERE rolname=current_user');
  if (admin.rows[0]?.rolsuper !== true) throw new Error('PLATFORM_ACCESS_ADMIN_REQUIRED');
}

async function changeEngRoutineOwner(client: QueryClient, nextOwner: string, runtime: string) {
  for (const name of ['eng_history_write', 'eng_history_commit']) {
    await client.query(`REVOKE ALL ON FUNCTION servora_guard.${name}() FROM PUBLIC, ${platformIdentifier(runtime)}`);
    await client.query(`ALTER FUNCTION servora_guard.${name}() OWNER TO ${platformIdentifier(nextOwner)}`);
  }
}

function definitionForHead(head: string | undefined) {
  const definition = engProfileForHead(head);
  if (!definition) throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
  return definition;
}

function assertProfileVersion(profile: AccessProfile, head?: string) {
  if (profile.kind !== 'v5b') return;
  // Pre-090 internal callers derived v1/v2 from the verified catalog.
  if (!isEngHead(head) || ((head === LEDGER_HEAD || profile.profileVersion !== undefined)
    && profile.profileVersion !== definitionForHead(head).profileVersion)) {
    throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
  }
}

export async function verifyPlatformAccess(client: QueryClient, database: string, roles: PlatformRoles,
  mode: PlatformAccessMode = 'active', profile: AccessProfile = { kind: 'v5a' }) {
  await verifyAccessState(client, database, roles, mode, profile, false);
}

async function verifyAccessState(client: QueryClient, database: string, roles: PlatformRoles,
  mode: PlatformAccessMode, profile: AccessProfile, migrationOwner: boolean, upgrading?: 'upgrade-v2' | 'upgrade-v3') {
  const guard = await checkProfileRoles(client, roles, profile);
  const head = await readPlatformLedgerHead(client);
  const applicationTables = reviewedApplicationTables(head);
  await verifyInventory(client, applicationTables, head);
  assertProfileVersion(profile, head);
  await verifyIndexContract(client, head);
  await verifyAuxiliaryInventory(client, head, roles.owner, migrationOwner ? roles.owner : guard);
  const ledgerActive = head === LEDGER_HEAD && mode === 'active' && upgrading !== 'upgrade-v3';
  const ledgerWritable = ledgerActive && guard !== undefined;
  if (head === LEDGER_HEAD) await verifyLedgerAccess(client, roles.owner, roles.runtime, ledgerActive, ledgerWritable);
  const detailColumns = usesDetailColumns(head, guard);
  if (detailColumns) {
    await verifyEngProfile(client, roles.owner, guard, roles.runtime, mode === 'active', hasEngDeclarationGuard(head) && upgrading !== 'upgrade-v2');
  }
  const { rows } = await client.query<{ valid: boolean }>(`
    SELECT current_database() = $1
      AND EXISTS (SELECT 1 FROM pg_database WHERE datname = $1 AND pg_get_userbyid(datdba) = $2)
      AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public' AND pg_get_userbyid(nspowner) = $2)
      AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto' AND pg_get_userbyid(extowner) = $2)
      AND NOT pg_has_role($3, $2, 'SET')
      AND NOT has_parameter_privilege($3, 'session_replication_role', 'SET')
      AND has_database_privilege($3, $1, 'CONNECT') = $6 AND NOT has_database_privilege($3, $1, 'CREATE')
      AND has_database_privilege($4, $1, 'CONNECT') = $6
      AND has_schema_privilege($3, 'public', 'USAGE') = $6 AND NOT has_schema_privilege($3, 'public', 'CREATE')
      AND has_table_privilege($3, 'public.schema_migrations', 'SELECT') = $6
      AND NOT has_table_privilege($3, 'public.schema_migrations', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege($3, 'public.schema_migrations', 'INSERT,UPDATE,REFERENCES')
      AND has_sequence_privilege($3, 'public.realtime_events_id_seq', 'USAGE') = $6
      AND has_sequence_privilege($3, 'public.realtime_events_id_seq', 'SELECT') = $6
      AND NOT has_sequence_privilege($3, 'public.realtime_events_id_seq', 'UPDATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE n.nspname = 'public' AND c.relkind IN ('r','S','v') AND pg_get_userbyid(c.relowner) <> $2
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE n.nspname = 'public' AND c.relkind IN ('r','S','v') AND (a.grantor <> (SELECT oid FROM pg_roles WHERE rolname=$2)
          OR (a.grantee <> (SELECT oid FROM pg_roles WHERE rolname=$2)
            AND NOT ($10::text IS NOT NULL AND a.grantee=$10::text::regrole AND NOT a.is_grantable
              AND a.privilege_type='SELECT' AND c.relname=ANY($11::text[]))
            AND (NOT $6 OR a.grantee <> (SELECT oid FROM pg_roles WHERE rolname=$3) OR a.is_grantable
              OR NOT (a.privilege_type = ANY(CASE
                  WHEN $12 AND c.relname='job_card_meeting_details' THEN ARRAY['SELECT']
                  WHEN c.relname=ANY($13::name[]) THEN
                    CASE WHEN $15 AND c.relname='submission_schema_retries' THEN ARRAY['SELECT','INSERT','DELETE']
                      WHEN $15 AND c.relname=ANY($16::name[]) THEN ARRAY['SELECT','INSERT']
                      ELSE ARRAY['SELECT'] END
                  WHEN c.relname='schema_migrations' THEN ARRAY['SELECT']
                  WHEN c.relkind='S' THEN ARRAY['USAGE','SELECT']
                  WHEN c.relname=ANY($9::text[]) THEN ARRAY['SELECT','INSERT']
                  ELSE ARRAY['SELECT','INSERT','UPDATE','DELETE'] END)))))
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
        WHERE n.nspname='public' AND (
          a.grantor<>n.nspowner OR (a.grantee<>n.nspowner
            AND (a.is_grantable OR a.privilege_type<>'USAGE' OR NOT (
              ($6 AND a.grantee=$3::text::regrole) OR ($10::text IS NOT NULL AND a.grantee=$10::text::regrole)))))
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_database d CROSS JOIN LATERAL aclexplode(d.datacl) a
        WHERE d.datname=$1 AND (a.grantor<>d.datdba OR (a.grantee<>d.datdba
          AND (NOT $6 OR a.grantee NOT IN (SELECT oid FROM pg_roles WHERE rolname IN ($3,$4))
            OR a.is_grantable OR a.privilege_type<>'CONNECT')))
      )
      -- Trusted pgcrypto code can be owned by the bootstrap superuser (OID 10).
      AND NOT EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE n.nspname='public' AND p.proname<>ALL($14::name[]) AND ((p.proowner<>10 AND pg_get_userbyid(p.proowner)<>$2) OR a.grantor<>p.proowner
          OR (a.grantee<>p.proowner AND (a.grantee<>0 OR a.is_grantable OR a.privilege_type<>'EXECUTE')))
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_default_acl d JOIN pg_roles r ON r.oid=d.defaclrole
        WHERE r.rolname<>$2 AND d.defaclnamespace IN
          (SELECT oid FROM pg_namespace WHERE nspname='public')
      )
      AND EXISTS (
        SELECT 1 FROM pg_roles r JOIN pg_default_acl d ON r.oid = d.defaclrole
        WHERE r.rolname = $2 AND d.defaclobjtype = 'f' AND d.defaclnamespace = 0
          AND NOT EXISTS (SELECT 1 FROM aclexplode(d.defaclacl) a WHERE a.grantee = 0)
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_default_acl d JOIN pg_roles r ON r.oid = d.defaclrole
          CROSS JOIN LATERAL aclexplode(d.defaclacl) a
        WHERE r.rolname = $2 AND a.grantee <> r.oid
          AND d.defaclobjtype IN ('r','S','f')
      )
      AND NOT EXISTS (
        SELECT 1 FROM unnest($5::text[]) AS t(name)
        WHERE ($6 AND NOT (has_table_privilege($3, format('public.%I', t.name), 'SELECT')
          AND has_table_privilege($3, format('public.%I', t.name), 'INSERT') = (NOT $12 OR t.name<>'job_card_meeting_details')
          AND has_table_privilege($3, format('public.%I', t.name), 'UPDATE') = ((t.name<>ALL($7::text[]) AND t.name<>ALL($9::text[])) OR t.name=ANY($8::text[]))
          AND has_table_privilege($3, format('public.%I', t.name), 'DELETE') = (t.name<>ALL($7::text[]) AND t.name<>ALL($9::text[]))))
          OR (NOT $6 AND has_table_privilege($3, format('public.%I', t.name), 'SELECT,INSERT,UPDATE,DELETE'))
          OR has_table_privilege($3, format('public.%I', t.name), 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
          OR has_table_privilege($3, format('public.%I', t.name), 'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,DELETE WITH GRANT OPTION')
      ) AS valid
  `, [database, roles.owner, roles.runtime, roles.migrator, applicationTables, mode === 'active', outcomeTables, outcomeMutable,
    detailColumns ? [...engTables, 'job_card_meeting_details'] : engTables, guard ?? null, guardReads, detailColumns,
    ledgerRelations(head), head === LEDGER_HEAD ? ledgerRoutines : [], ledgerWritable, ledgerTables]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_ACL_MISMATCH');
  if (guard && !migrationOwner) {
    const measured = await engAclDigest(client, roles, guard);
    const definition = definitionForHead(head);
    const expected = mode === 'active' ? definition.activeAclDigest : definition.fencedAclDigest;
    if (measured !== expected) throw new Error('PLATFORM_ACCESS_ACL_DIGEST_MISMATCH');
  }
}

export async function configurePlatformAccess(client: QueryClient, input: {
  database: string; previousOwner: string; roles: PlatformRoles; expectedVersions: readonly string[];
  expectedIdentity?: string;
  expectedRestoreInvocation?: string;
  profile?: AccessProfile;
}) {
  const { database, previousOwner, roles, expectedRestoreInvocation } = input;
  const fenced = expectedRestoreInvocation !== undefined;
  validateRoleNames(roles);
  const db = platformIdentifier(database);
  const prior = platformIdentifier(previousOwner);
  const owner = platformIdentifier(roles.owner);
  const runtime = platformIdentifier(roles.runtime);
  const migrator = platformIdentifier(roles.migrator);
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL search_path = pg_catalog, public');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
    const target = await client.query<{ database: string; owner: string; invocation: string | null }>(`
      SELECT current_database() AS database, pg_get_userbyid(datdba) AS owner,
        shobj_description(oid,'pg_database') AS invocation
      FROM pg_database WHERE datname = current_database()
    `);
    if (target.rows[0]?.database !== database || target.rows[0].owner !== previousOwner) {
      throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
    }
    const invocation = target.rows[0].invocation;
    const marked = invocation?.startsWith(FENCED_RESTORE_INVOCATION_PREFIX) === true;
    if (fenced ? !marked || invocation !== expectedRestoreInvocation || !input.expectedIdentity : marked) {
      throw new Error('PLATFORM_ACCESS_RESTORE_FENCE_REQUIRED');
    }
    const profile = input.profile ?? { kind: 'v5a' };
    const guard = await checkProfileRoles(client, roles, profile);
    if (guard || input.expectedIdentity !== undefined) {
      await assertPlatformDatabaseIdentity(client, input.expectedIdentity ?? '');
    }
    const head = input.expectedVersions.at(-1);
    assertProfileVersion(profile, head);
    if (guard && (!isEngHead(head) || guard === previousOwner)) throw new Error('PLATFORM_ACCESS_TARGET_MISMATCH');
    const applicationTables = reviewedApplicationTables(head);
    await assertReviewedLedger(client, input.expectedVersions);
    await verifyInventory(client, applicationTables, head);
    await verifyIndexContract(client, head);
    await verifyAuxiliaryInventory(client, head, previousOwner);
    if (previousOwner !== roles.owner) {
      // REASSIGN also touches shared objects; reject ownership outside this
      // target's supported inventory before executing it.
      await verifyOwnershipTransferScope(client, database, previousOwner, applicationTables, head);
      await client.query(`REASSIGN OWNED BY ${prior} TO ${owner}`);
    }
    await client.query(`ALTER SCHEMA public OWNER TO ${owner}`);
    await client.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC, ${runtime}, ${migrator}`);
    if (previousOwner !== roles.owner && previousOwner !== roles.runtime && previousOwner !== roles.migrator) {
      await client.query(`REVOKE ALL ON DATABASE ${db} FROM ${prior}`);
    }
    await client.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC, ${runtime}`);
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, ${runtime}`);
    await client.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, ${runtime}`);
    if (head === LEDGER_HEAD) {
      // pg_restore --no-acl reinstates PostgreSQL's default PUBLIC EXECUTE.
      for (const name of ledgerRoutines) {
        const signature = name === 'valid_visit_cancellation' ? cancellationRoutine : `public.${name}()`;
        await client.query(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, ${runtime}`);
      }
    }
    if (!fenced) {
      await client.query(`GRANT CONNECT ON DATABASE ${db} TO ${runtime}, ${migrator}`);
      await client.query(`GRANT USAGE ON SCHEMA public TO ${runtime}`);
      await client.query(`GRANT SELECT ON TABLE public.schema_migrations TO ${runtime}`);
      const relations = applicationTables
        .filter((t) => !usesDetailColumns(head, guard) || t !== 'job_card_meeting_details')
        .filter((t) => !(outcomeTables as readonly string[]).includes(t) && !(engTables as readonly string[]).includes(t))
        .map((name) => `public.${platformIdentifier(name)}`).join(', ');
      await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${relations} TO ${runtime}`);
      const tables = (names: readonly string[]) => names.map((n) => 'public.' + platformIdentifier(n)).join(', ');
      if (isOutcomeHead(head)) {
        await client.query(`GRANT SELECT, INSERT ON TABLE ${tables(outcomeTables)} TO ${runtime}`);
        await client.query(`GRANT UPDATE ON TABLE ${tables(outcomeMutable)} TO ${runtime}`);
      }
      if (isEngHead(head)) {
        await client.query(`GRANT SELECT, INSERT ON TABLE ${tables(engTables)} TO ${runtime}`);
      }
      if (head === LEDGER_HEAD) {
        await grantLedgerAccess(client, runtime, guard !== undefined);
      }
      await client.query(`GRANT USAGE, SELECT ON SEQUENCE public.realtime_events_id_seq TO ${runtime}`);
    }
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${owner} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`);
    if (guard) {
      await requireEngAdmin(client);
      await client.query('REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC');
      await changeEngRoutineOwner(client, guard, roles.runtime);
    }
    if (usesDetailColumns(head, guard)) {
      await installEngProfile(client, guard ? platformIdentifier(guard) : undefined, runtime, fenced, hasEngDeclarationGuard(head));
    }
    await verifyPlatformAccess(client, database, roles, fenced ? 'restore-fenced' : 'active', profile);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}
