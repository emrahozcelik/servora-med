// PG17 acceptance only. Never register this fixture as a release profile.
// Isolated 089/V12 + eng-b1.sql (1583c3947224316211de311b210644eca27e587383aa55efa95a57e8ce1fcec8).
// Pin only the fields selected below for the ledger, namespaces, extensions,
// relations, columns, constraints, indexes, routines and triggers. PG17
// deparses some expressions differently after pg_restore.
import { createHash } from 'node:crypto';
import { engAclDigest } from '../dist/db/eng-acl-digest.js';
import { verifyV5bRoleContract } from '../dist/db/platform-access.js';
import { verifyEngProfile } from '../dist/db/eng-profile.js';

const reference = {
  ledger: '65b96436fca2b3dbabb2e9c0ab7b7fc7b65757eecac2b9cf2bf868cfe47d4bc7',
  namespaces: '32f51f7da0fe82fe2ce606d236de8675f2f38a839bf5be30d7aa4f972823859f',
  extensions: 'd131ddc3e38d8a3c83e3b44e1d02896598bdbecb1c889410dff746e083b1ba4b',
  columns: '93552254e9ada99ed294c82b80866386686d408bd3f068c57ab58d51fa54e0c0',
  routines: '27e995729f3956e1737c9a3cd493ed7b4403d04f41bb24441afc64e361a9a0cc',
  source: {
    relations: '4f34419e92737f13dc80cf98e4b3ed3a0475b484ba988eaca715a1b2e4126eac',
    constraints: '6eb3eedc99b6c8649db328a566462e5eff7fdac4d5d07806b976953787c46049',
    indexes: '26c0ea54e9dfc9bc457e2581d374f7ac9ad21266a025d2f2bab318e987a502f6',
    triggers: '8e182ab1b6a39ca5af1057bc55c7a227632621fc96eafd0137765390c68aa06b',
  },
  restored: {
    relations: '0443f22474c10c4bdbe41229e38b47eba5f95c6f4150fb67298406dcc1dba00d',
    constraints: 'ae85334712471b7ea02928ba82b416b2d4cda2f0b97bb69ab7fcc68d7cfa5ae0',
    indexes: 'cabd7b86874a281161a0b78a3b8445239d4da57217cefded970f96d10b72049c',
    triggers: '68e3b500f8da9ec675cb9b7f0e3ef46c90872db0a5e738ebb400197d8e953bc0',
  },
};

const queries = {
  ledger: 'SELECT version FROM public.schema_migrations',
  namespaces: `SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_(toast_)?temp_[0-9]+$'`,
  extensions: 'SELECT extname, extversion, extnamespace::regnamespace::text FROM pg_extension',
  relations: `SELECT relname, relkind, relpersistence, relrowsecurity, relforcerowsecurity, reloptions,
    CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(oid, false) END AS definition
    FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind NOT IN ('i','I')`,
  columns: `SELECT c.relname, a.attname, format_type(a.atttypid,a.atttypmod), a.attnotnull,
    a.attidentity, a.attgenerated, pg_get_expr(d.adbin,d.adrelid), a.attcollation::regcollation::text
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','v','S') AND a.attnum>0 AND NOT a.attisdropped`,
  constraints: `SELECT conrelid::regclass::text, conname, convalidated, pg_get_constraintdef(oid)
    FROM pg_constraint WHERE connamespace='public'::regnamespace`,
  indexes: `SELECT pg_get_indexdef(indexrelid), indisvalid, indisready, indislive FROM pg_index i
    JOIN pg_class c ON c.oid=i.indexrelid WHERE c.relnamespace='public'::regnamespace`,
  routines: `SELECT pronamespace::regnamespace::text, pg_get_functiondef(oid), proleakproof
    FROM pg_proc WHERE pronamespace IN ('public'::regnamespace,'servora_guard'::regnamespace)`,
  triggers: `SELECT tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal`,
};

export async function verifyPendingInventory(db, database, roles, guard, stage, faultId) {
  if (!['source', 'restored', 'restore-fenced'].includes(stage)) throw new Error('ENG_PENDING_STAGE');
  const active = stage !== 'restore-fenced';
  const inventory = stage === 'source' ? reference.source : reference.restored;
  const { rows: [target] } = await db.query(`
    SELECT current_database()=$1 AND current_user=$4 AND current_schema()='public'
      AND current_setting('server_version_num')::int / 10000 = 17 AS valid,
      NOT has_database_privilege('public',current_database(),'CONNECT,TEMP,CREATE')
      AND has_database_privilege($2,current_database(),'CONNECT')=$5
      AND has_database_privilege($3,current_database(),'CONNECT')=$5
      AND NOT has_parameter_privilege($2,'session_replication_role','SET') AS restricted,
      NOT EXISTS (SELECT FROM pg_event_trigger) AND NOT EXISTS
        (SELECT FROM pg_trigger WHERE tgisinternal AND tgenabled<>'O') AS protected
  `, [database, roles.runtime, roles.migrator, active ? roles.runtime : roles.owner, active]);
  if (!target.valid) throw new Error('ENG_PENDING_TARGET');
  if (!target.restricted) throw new Error('ENG_PENDING_DATABASE_ACL');
  if (!target.protected) throw new Error('ENG_PENDING_TRIGGERS');
  await verifyV5bRoleContract(db, roles, guard);
  await verifyEngProfile(db, roles.owner, guard, roles.runtime, active, true);
  for (const [key, sql] of Object.entries(queries)) {
    const { rows } = await db.query({ text: sql, rowMode: 'array' });
    // FP-15 injects exactly one temporary fault before the browser run.
    // Check the entire definition, including the run-specific UUID. Neither
    // the clean source nor any restored copy may contain this constraint.
    if (key === 'constraints' && faultId !== undefined) {
      const fault = rows.findIndex(([table, name, valid, definition]) =>
        table === 'processed_actions' && name === 'eng_accept_fault' && valid &&
        definition === `CHECK ((((status)::text <> 'completed'::text) OR ((client_action_id)::text <> '${faultId}'::text)))`);
      if (stage !== 'source' || fault < 0 || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(faultId)) throw new Error('ENG_PENDING_FAULT');
      rows.splice(fault, 1);
    }
    const lines = rows.map(row => JSON.stringify(row)).sort();
    const digest = createHash('sha256').update(lines.join('\n')).digest('hex');
    if (digest !== (inventory[key] ?? reference[key])) {
      throw new Error('ENG_PENDING_' + key.toUpperCase());
    }
  }
  // The release digest remains specific to 089 without the pending objects.
  // Slot resolution errors propagate separately from a measured ACL mismatch.
  const acl = await engAclDigest(db, roles, guard);
  const expected = active
    ? '621741e1f08f4fad4fa57ed5b34a539740aea7931de05115a2f11499c96a3b3d'
    : '35ae7f14d35e9f8033fdf9b11d729445610492ce989c2a646ece34c4e29171f3';
  if (acl !== expected) {
    throw new Error('ENG_PENDING_ACL');
  }
}
