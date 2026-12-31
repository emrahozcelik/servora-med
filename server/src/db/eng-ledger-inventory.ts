import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';

export const ledgerTables = ['visit_cycles', 'visit_cycle_members', 'draft_time_preferences',
  'submission_preference_manifest', 'submission_schema_retries'];
export const ledgerViews = ['visit_cycle_evidence', 'visit_origin_evidence'];
export const ledgerTriggers = ['visit_cancellation_immutable', 'visit_cycle_commit', 'visit_member_commit',
  'visit_tip_commit', 'independent_routine_identity', 'visit_origin_guard', 'visit_activity_commit'];
export const cancellationRoutine = 'public.valid_visit_cancellation(uuid,uuid,uuid,uuid)';
export const ledgerRoutines = ['valid_visit_cancellation', 'protect_visit_cancellation', 'check_visit_cycle',
  'protect_independent_routine_identity', 'protect_visit_origin', 'verify_visit_activity'];

// PostgreSQL 17 deparses related constraints in a different order after restore.
// Match an entire shape, never a mix of individual source and restore hashes.
export const ledgerShapes = {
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

export const ledgerQueries = {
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

const common = {
  ledger: '52509237121513500c2e021f48c3ad0192a449271f7d33c3793744286b30e4f8',
  columns: '93552254e9ada99ed294c82b80866386686d408bd3f068c57ab58d51fa54e0c0',
  routines: '50b418d5d5620f9888e5f97692cc65c35005c78b567ad208d450794fa4311c37',
};

type Connection = Pick<PoolClient, 'query'>;

export async function verifyLedgerInventory(db: Connection) {
  // pg_get_constraintdef does not reflect disabled internal FK triggers.
  const disabled = await db.query("SELECT 1 FROM pg_trigger WHERE tgisinternal AND tgenabled <> 'O' LIMIT 1");
  if (disabled.rows.length) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  const measured: Record<string, string> = {};
  for (const [key, sql] of Object.entries(ledgerQueries)) {
    if (key === 'namespaces' || key === 'extensions') continue; // Checked by verifyAuxiliaryInventory.
    const { rows } = await db.query({ text: sql, rowMode: 'array' });
    const lines = rows.map(row => JSON.stringify(row)).sort();
    measured[key] = createHash('sha256').update(lines.join('\n')).digest('hex');
  }
  if (!Object.values(ledgerShapes).some(shape =>
    Object.entries({ ...common, ...shape }).every(([key, expected]) => measured[key] === expected))) {
    throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  }
}

const tipColumns = ['current_id', 'version', 'state', 'end_activity_id'];

// The caller supplies a validated, quoted role identifier. These grants have
// no effect on the product writer switch.
export async function grantLedgerAccess(db: Connection, runtime: string, writable: boolean) {
  const tables = ledgerTables.map(name => 'public.' + name).join(', ');
  const views = ledgerViews.map(name => 'public.' + name).join(', ');
  await db.query(`GRANT SELECT ON TABLE ${tables}, ${views} TO ${runtime}`);
  await db.query(`GRANT EXECUTE ON FUNCTION ${cancellationRoutine} TO ${runtime}`);
  if (writable) {
    await db.query(`GRANT INSERT ON TABLE ${tables} TO ${runtime}`);
    await db.query(`GRANT UPDATE (${tipColumns.join(', ')}) ON public.visit_cycles TO ${runtime}`);
    await db.query(`GRANT DELETE ON public.submission_schema_retries TO ${runtime}`);
  }
}

export async function verifyLedgerAccess(db: Connection, owner: string, runtime: string, active: boolean, writable: boolean) {
  const { rows } = await db.query(`
    SELECT NOT EXISTS (
      SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::name[])
      AND (has_table_privilege($2, c.oid, 'SELECT') <> $3
        OR has_table_privilege($2,c.oid,'INSERT') <> ($7 AND c.relname=ANY($8::name[]))
        OR has_table_privilege($2,c.oid,'DELETE') <> ($7 AND c.relname='submission_schema_retries')
        OR has_table_privilege($2,c.oid,'UPDATE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'))
    ) AND NOT EXISTS (
      SELECT FROM pg_attribute a WHERE a.attrelid='public.visit_cycles'::regclass
        AND a.attnum>0 AND NOT a.attisdropped AND (
          has_column_privilege($2,a.attrelid,a.attnum,'UPDATE') <> ($7 AND a.attname=ANY($9::name[]))
          OR CASE WHEN $7 AND a.attname=ANY($9::name[]) THEN
            (SELECT count(*)<>1 OR NOT bool_and(grantor=$5::regrole AND grantee=$2::regrole
              AND privilege_type='UPDATE' AND NOT is_grantable) FROM aclexplode(a.attacl))
          ELSE a.attacl IS NOT NULL END)
    ) AND NOT EXISTS (
      SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY($4::name[])
      AND (p.proowner<>$5::regrole OR NOT has_function_privilege($5,p.oid,'EXECUTE')
        OR has_function_privilege($2,p.oid,'EXECUTE') <> ($3 AND p.oid=$6::regprocedure)
        OR EXISTS (SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          WHERE a.grantor<>p.proowner OR (a.grantee<>p.proowner AND
            (a.is_grantable OR NOT $3 OR a.grantee<>$2::regrole OR p.oid<>$6::regprocedure))))
    ) AS valid
  `, [[...ledgerTables, ...ledgerViews], runtime, active, ledgerRoutines, owner, cancellationRoutine, writable, ledgerTables, tipColumns]);
  if (!rows[0]?.valid) throw new Error('PLATFORM_ACCESS_ACL_MISMATCH');
}
