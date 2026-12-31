import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';

type Connection = Pick<PoolClient, 'query'>;

/** V10 head. */
export const ENG_HEAD = '087_eng_meeting_history';

export const ENG_V2_HEAD = '088_eng_declaration_guard';
export const CALLBACK_HEAD = '089_callback_source_evidence';
export const LEDGER_HEAD = '090_eng_visit_ledger';
export function hasEngDeclarationGuard(head?: string): head is typeof ENG_V2_HEAD | typeof CALLBACK_HEAD | typeof LEDGER_HEAD {
  return head === ENG_V2_HEAD || head === CALLBACK_HEAD || head === LEDGER_HEAD;
}
export function isEngHead(head?: string): head is typeof ENG_HEAD | typeof ENG_V2_HEAD | typeof CALLBACK_HEAD | typeof LEDGER_HEAD {
  return head === ENG_HEAD || hasEngDeclarationGuard(head);
}

export const engTables = [
  'job_card_meeting_submissions',
  'job_card_meeting_submission_resolutions',
] as const;

/**
 * Pinned sha256 of the reviewed ENG guard routine sources, computed from
 * `pg_proc.prosrc` on PostgreSQL 17 from both a migrated catalog and a
 * pg_dump/pg_restore round trip.
 */
export const engGuardHashes: Readonly<Record<'eng_history_write' | 'eng_history_commit', string>> = {
  eng_history_write: 'ccd05e3ab7348146b79b881ff61fc646dc44bd8c9411e63a36a59e3e838240a8',
  eng_history_commit: '89d8087451363c212947ca32e183b16284b7364444e19899bce3bef7a6570103',
};

const engIndexes = [
  'job_card_meeting_submissions_sale_card_idx',
  'job_card_meeting_submission_resolutions_sale_card_idx',
  'job_card_meeting_submission_resolutions_follow_up_card_idx',
  'job_card_meeting_submission_resolutions_delivery_card_idx',
  'job_card_meeting_submission_resolutions_tip_activity_idx',
  'job_card_activity_logs_eng_proposal_submission_idx',
  'job_card_activity_logs_eng_proposal_previous_idx',
  'job_card_activity_logs_eng_proposal_receipt_idx',
] as const;

export const typedDetailColumns = [
  'detail_format', 'occurrence', 'typed_outcome', 'not_held_reason', 'other_explanation',
  'follow_up_intent', 'requested_channel', 'end_request_reason', 'preferred_at',
  'customer_confirmed_at', 'declaration_actor_id', 'declaration_customer_id',
  'declaration_contact_id', 'declaration_engagement_kind', 'declaration_at',
  'confirmed_effect_version', 'confirmed_effect_policy_version', 'confirmed_effect_signature',
] as const;

/** Columns 087 adds to existing tables; both ENG tables are covered in full. */
const engAddedColumns: Readonly<Record<string, readonly string[]>> = {
  job_card_meeting_details: [
    ...typedDetailColumns,
    'open_submission_id', 'current_proposal_activity_id',
  ],
  job_card_activity_logs: [
    'meeting_proposal_submission_id', 'meeting_proposal_previous_activity_id', 'meeting_proposal_receipt_id',
  ],
};

/**
 * Accepted sha256 digests of the sorted K-ENG1-2 inventory lines: ENG column
 * definitions, constraints and indexes. Deparse output is normalized by
 * removing the `public.` qualifier, which PostgreSQL omits only while `public`
 * is on the caller's search_path. The first value is the migrated catalog; the
 * second is PostgreSQL 17 pg_restore's equivalent deparse of the same CHECK
 * constraints (079 precedent).
 */
export const engInventoryDigests = [
  '15c7f7ed2d9f2041db91477638e73c6322fbfb509095ae7aede88d7c54bcebc2',
  '8417285da4c54ac6252a24634a756899d9c06b2c41611d68b20d39fe06c05753',
] as const;

type ExpectedEngTrigger = {
  table: string;
  name: string;
  tgtype: number;
  isConstraint: boolean;
  deferrable: boolean;
  deferred: boolean;
  routine: 'eng_history_write' | 'eng_history_commit';
  definition: string;
};

const expectedEngTriggers: readonly ExpectedEngTrigger[] = [
  {
    table: 'job_card_meeting_submissions', name: 'eng_write_after', tgtype: 5,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_after AFTER INSERT ON public.job_card_meeting_submissions FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_meeting_submissions', name: 'eng_write_before', tgtype: 11,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_before BEFORE DELETE ON public.job_card_meeting_submissions FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_meeting_submission_resolutions', name: 'eng_write_after', tgtype: 5,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_after AFTER INSERT ON public.job_card_meeting_submission_resolutions FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_meeting_submission_resolutions', name: 'eng_commit', tgtype: 9,
    isConstraint: true, deferrable: true, deferred: true, routine: 'eng_history_commit',
    definition: 'CREATE CONSTRAINT TRIGGER eng_commit AFTER DELETE ON public.job_card_meeting_submission_resolutions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_commit()',
  },
  {
    table: 'job_card_activity_logs', name: 'eng_write_after', tgtype: 5,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_after AFTER INSERT ON public.job_card_activity_logs FOR EACH ROW WHEN ((new.meeting_proposal_submission_id IS NOT NULL)) EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_activity_logs', name: 'eng_write_before', tgtype: 19,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_before BEFORE UPDATE ON public.job_card_activity_logs FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_lifecycle_intents', name: 'eng_write_before', tgtype: 19,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_before BEFORE UPDATE ON public.job_card_lifecycle_intents FOR EACH ROW WHEN (((old.state)::text <> \'PENDING\'::text)) EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'processed_actions', name: 'eng_write_before', tgtype: 19,
    isConstraint: false, deferrable: false, deferred: false, routine: 'eng_history_write',
    definition: 'CREATE TRIGGER eng_write_before BEFORE UPDATE ON public.processed_actions FOR EACH ROW WHEN (((old.status)::text <> \'processing\'::text)) EXECUTE FUNCTION servora_guard.eng_history_write()',
  },
  {
    table: 'job_card_meeting_details', name: 'eng_commit', tgtype: 21,
    isConstraint: true, deferrable: true, deferred: true, routine: 'eng_history_commit',
    definition: 'CREATE CONSTRAINT TRIGGER eng_commit AFTER INSERT OR UPDATE ON public.job_card_meeting_details DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_commit()',
  },
];

// Both inventory checks must reject an empty ACL. The schema owner needs
// EXECUTE to recreate a trigger during a reviewed ownership handoff.
export const engOwnerExecuteSql = `(
  SELECT count(*) = 1 AND bool_and(grantee = proowner AND grantor = proowner
    AND privilege_type = 'EXECUTE' AND NOT is_grantable)
  FROM aclexplode(proacl)
)`;

/**
 * Verify the two ENG guard routines and the exact nine ENG trigger bindings.
 * V3 guard verification remains in outcome-access.ts; together the two checks
 * pin the complete guard schema inventory at 087.
 */
export async function verifyEngGuards(client: Connection, owner: string, routineOwner = owner): Promise<void> {
  const { rows } = await client.query<{ valid: boolean }>(`
    WITH guards AS (
      SELECT oid FROM pg_namespace n WHERE nspname='servora_guard' AND nspowner=$1::regrole
        AND NOT EXISTS (SELECT FROM aclexplode(coalesce(nspacl,acldefault('n',nspowner))) WHERE grantee<>nspowner)
    ), routines AS (
      SELECT p.* FROM pg_proc p WHERE pronamespace IN (SELECT oid FROM guards)
        AND proname IN ('eng_history_write','eng_history_commit')
    )
    SELECT (SELECT count(*)=1 FROM guards)
      AND (SELECT count(*)=2 AND count(*) FILTER (WHERE proname='eng_history_write')=1
        AND count(*) FILTER (WHERE proname='eng_history_commit')=1 AND bool_and((
          proowner=$4::regrole AND pronargs=0 AND prokind='f' AND prorettype='trigger'::regtype
          AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
          AND prosecdef AND NOT proleakproof AND NOT proretset AND NOT proisstrict
          AND provolatile='v' AND proparallel='u' AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=CASE proname
            WHEN 'eng_history_write' THEN $2 ELSE $3 END
          AND ${engOwnerExecuteSql}
        ) IS TRUE) FROM routines) AS valid
  `, [owner, engGuardHashes.eng_history_write, engGuardHashes.eng_history_commit, routineOwner]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');

  const triggers = await client.query<{
    table_name: string; name: string; tgtype: number; tgenabled: string;
    tgdeferrable: boolean; tginitdeferred: boolean; constraint_trigger: boolean;
    routine: string | null; definition: string; tgnargs: number; tgattr: string;
    no_old_table: boolean; no_new_table: boolean;
  }>(`
    SELECT c.relname AS table_name, t.tgname AS name, t.tgtype, t.tgenabled,
           t.tgdeferrable, t.tginitdeferred, (t.tgconstraint<>0) AS constraint_trigger,
           p.proname AS routine, pg_get_triggerdef(t.oid) AS definition,
           t.tgnargs, t.tgattr::text AS tgattr,
           (t.tgoldtable IS NULL) AS no_old_table, (t.tgnewtable IS NULL) AS no_new_table
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    LEFT JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE NOT t.tgisinternal AND c.relnamespace='public'::regnamespace
      AND t.tgname IN ('eng_write_after','eng_write_before','eng_commit')
  `);
  if (triggers.rows.length !== expectedEngTriggers.length) {
    throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  }
  const byKey = new Map(triggers.rows.map((row) => [`${row.table_name}|${row.name}`, row]));
  for (const expected of expectedEngTriggers) {
    const row = byKey.get(`${expected.table}|${expected.name}`);
    if (!row || row.tgtype !== expected.tgtype || row.tgenabled !== 'O'
      || row.tgdeferrable !== expected.deferrable || row.tginitdeferred !== expected.deferred
      || row.constraint_trigger !== expected.isConstraint || row.routine !== expected.routine
      || row.definition !== expected.definition || row.tgnargs !== 0 || row.tgattr !== ''
      || row.no_old_table !== true || row.no_new_table !== true) {
      throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
    }
  }
}

/**
 * K-ENG1-2 inventory digest: all constraints of the two ENG tables, the
 * ENG-added constraints on detail and activity, and the eight ENG indexes.
 */
/** sha256 of the normalized K-ENG1-2 inventory lines on the connected database. */
export async function engInventoryDigest(client: Connection): Promise<string> {
  const columns = await client.query<{ line: string }>(`
    SELECT concat_ws('|', 'column', c.relname, a.attname, format_type(a.atttypid, a.atttypmod),
      a.attnotnull::text, coalesce(pg_get_expr(d.adbin, d.adrelid), ''), a.attidentity, a.attgenerated,
      coalesce(co.collname, '')) AS line
    FROM pg_attribute a
      JOIN pg_class c ON c.oid=a.attrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      LEFT JOIN pg_collation co ON co.oid=a.attcollation
    WHERE n.nspname='public' AND a.attnum > 0 AND NOT a.attisdropped AND (
      c.relname=ANY($1::text[])
      OR (c.relname='job_card_meeting_details' AND a.attname=ANY($2::text[]))
      OR (c.relname='job_card_activity_logs' AND a.attname=ANY($3::text[])))
  `, [engTables, engAddedColumns.job_card_meeting_details, engAddedColumns.job_card_activity_logs]);
  const constraints = await client.query<{ table_name: string; name: string; definition: string }>(`
    SELECT c.relname AS table_name, con.conname AS name, pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
      JOIN pg_class c ON c.oid=con.conrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND (
      c.relname IN ('job_card_meeting_submissions','job_card_meeting_submission_resolutions')
      OR (c.relname IN ('job_card_meeting_details','job_card_activity_logs') AND position('_eng_' in con.conname) > 0)
    )
  `);
  const indexes = await client.query<{ definition: string }>(`
    SELECT pg_get_indexdef(i.indexrelid) AS definition
    FROM pg_index i
      JOIN pg_class c ON c.oid=i.indexrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY($1::text[])
  `, [engIndexes]);
  const lines = [
    ...columns.rows.map(({ line }) => line),
    ...constraints.rows.map(({ table_name, name, definition }) => `${table_name}|${name}|${definition}`),
    ...indexes.rows.map(({ definition }) => `index|${definition}`),
  ].map((line) => line.replaceAll('public.', '')).sort();
  return createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex');
}

export async function verifyEngInventory(client: Connection, head: string): Promise<void> {
  const digest = await engInventoryDigest(client);
  const expected: readonly string[] = head === LEDGER_HEAD ? [
    'f90ba7c9ee19e2a779bda73a0f85f50373f416855c1b8b88be6f1967f4da2aac',
    'bdeea2d57bc7d17750f5186092da68aacd3ad4e0491fc918908e42bf432dcab9',
  ] : engInventoryDigests;
  if (!expected.includes(digest)) {
    throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
  }
  if (!hasEngDeclarationGuard(head)) return;

  // Check V11 card identity independently of the pinned V10 inventory. A disabled
  // internal trigger leaves the SQL constraint definition unchanged.
  const { rows } = await client.query(`
    SELECT EXISTS (
      SELECT FROM pg_constraint fk
      JOIN pg_constraint parent ON parent.conindid=fk.conindid AND parent.conrelid=fk.confrelid
      JOIN pg_index idx ON idx.indexrelid=parent.conindid
      JOIN pg_attribute a ON a.attrelid=fk.conrelid AND a.attname='required_card_type'
      JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      JOIN pg_constraint fixed ON fixed.conrelid=fk.conrelid AND fixed.conname='meeting_details_required_type_check'
      WHERE fk.conrelid='public.job_card_meeting_details'::regclass
        AND fk.confrelid='public.job_cards'::regclass
        AND a.attnotnull AND NOT a.attisdropped AND a.attgenerated='' AND a.attidentity=''
        AND format_type(a.atttypid, a.atttypmod)='character varying(40)'
        AND pg_get_expr(d.adbin,d.adrelid)=$default$'SALES_MEETING'::character varying$default$
        AND fixed.contype='c' AND fixed.convalidated
        AND pg_get_constraintdef(fixed.oid)=$check$CHECK (((required_card_type)::text = 'SALES_MEETING'::text))$check$
        AND fk.conname='meeting_details_card_identity_fk' AND fk.contype='f'
        AND fk.convalidated AND NOT fk.condeferrable
        AND parent.conname='job_cards_meeting_identity_key' AND parent.contype='u'
        AND idx.indisvalid AND idx.indisready AND idx.indimmediate
        AND pg_get_constraintdef(parent.oid)='UNIQUE (organization_id, id, customer_id, type)'
        AND replace(pg_get_constraintdef(fk.oid), 'public.', '') =
          'FOREIGN KEY (organization_id, job_card_id, declaration_customer_id, required_card_type) REFERENCES job_cards(organization_id, id, customer_id, type) ON UPDATE RESTRICT ON DELETE RESTRICT'
        AND (SELECT count(*)=4 AND bool_and(tgisinternal AND tgenabled='O')
             FROM pg_trigger WHERE tgconstraint=fk.oid)
    ) AS valid
  `);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
}

/**
 * Restore slot cross-check: slot pair shape, open submission targets and the
 * one-open-submission-per-card invariant. ENG-2 chain-set and confirmation
 * semantics are out of scope here.
 */
export async function verifyEngRestoreSlots(client: Connection): Promise<void> {
  const { rows } = await client.query<{ invalid: boolean }>(`
    SELECT (
      EXISTS (
        SELECT 1 FROM public.job_card_meeting_details d
        WHERE (d.open_submission_id IS NULL) <> (d.current_proposal_activity_id IS NULL)
      )
      OR EXISTS (
        SELECT 1 FROM public.job_card_meeting_details d
        WHERE d.open_submission_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.job_card_meeting_submissions s
          WHERE s.organization_id=d.organization_id AND s.job_card_id=d.job_card_id
            AND s.id=d.open_submission_id
            AND NOT EXISTS (
              SELECT 1 FROM public.job_card_meeting_submission_resolutions r
              WHERE r.organization_id=s.organization_id AND r.job_card_id=s.job_card_id
                AND r.submission_id=s.id
            )
        )
      )
      OR EXISTS (
        SELECT 1 FROM public.job_card_meeting_submissions s
        WHERE NOT EXISTS (
          SELECT 1 FROM public.job_card_meeting_submission_resolutions r
          WHERE r.organization_id=s.organization_id AND r.job_card_id=s.job_card_id
            AND r.submission_id=s.id
        ) AND NOT EXISTS (
          SELECT 1 FROM public.job_card_meeting_details d
          WHERE d.organization_id=s.organization_id AND d.job_card_id=s.job_card_id
            AND d.open_submission_id=s.id
        )
      )
    ) AS invalid
  `);
  if (rows[0]?.invalid !== false) throw new Error('ENG_RESTORE_INCONSISTENT');
}
