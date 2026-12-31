import type { PoolClient } from 'pg';
import { assertRestoredCallbackApprovals } from '../modules/job-cards/callback-approval-restore.js';

import { ledgerTriggers, verifyLedgerInventory } from './eng-ledger-inventory.js';
import { ENG_HEAD, LEDGER_HEAD, ENG_V2_HEAD, CALLBACK_HEAD, hasEngDeclarationGuard, isEngHead, engGuardHashes, engOwnerExecuteSql, verifyEngGuards, verifyEngInventory, verifyEngRestoreSlots } from './eng-access.js';

type Connection = Pick<PoolClient, 'query'>;
export const OUTCOME_HEAD = '083_outcome_review';
/** V3-FIX-01/02 head. 084 widens two vocabularies and the reviewed commit guard. */
export const OUTCOME_CONTINUITY_HEAD = '084_outcome_review_continuity';
export const OUTCOME_WITHDRAWAL_HEAD = '085_outcome_withdrawal_review';
export const OUTCOME_FOLLOWUP_HEAD = '086_outcome_followup_withdrawal';
export const outcomeTables = [
  'job_outcome_reviews', 'job_outcome_events', 'job_outcome_origins',
  'job_outcome_delivery_lines', 'job_outcome_corrections', 'job_outcome_plans', 'job_field_verifications',
] as const;
export const outcomeMutable = ['job_outcome_reviews', 'job_outcome_plans'] as const;
const writeTables = ['job_cards', ...outcomeTables];
const commitTables = [...writeTables, 'job_card_delivery_items', 'job_card_meeting_details',
  'job_card_accountability_facts', 'job_card_lifecycle_intents', 'job_card_assignment_offers', 'job_card_change_requests', 'job_card_activity_logs'];
/**
 * Pinned sha256 of the reviewed guard sources, per schema head. The write
 * guard is unchanged by 084; the commit guard gained the explicit negative
 * answer pairing and the staff-only actor list.
 */
const outcomeGuardHashes: Readonly<Record<string, readonly [string, string]>> = {
  [OUTCOME_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    'b43248ada798947301c0acecf655d9ebccc9e0e43fad8306dc3f93a368e4aa60',
  ],
  [OUTCOME_CONTINUITY_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    '1ca531c1390ac44b948c4fd6dd6af5f1fac8e7c6246ab265cdcaaed40519ea4a',
  ],
  [OUTCOME_WITHDRAWAL_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    'd7d868601f5bb9ccbb5ce8c5929d339fc9c366d5d8e064ea9b55a9a4534d4ca7',
  ],
  [OUTCOME_FOLLOWUP_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    '9626f4bdba22cb535146502bf8c4ba11fbcc8b389445607c56393d72d5ee11ac',
  ],
  // 087 adds the ENG history guards without changing either V3 routine.
  [ENG_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    '9626f4bdba22cb535146502bf8c4ba11fbcc8b389445607c56393d72d5ee11ac',
  ],
  [CALLBACK_HEAD]: [
    '3ba1d2bbcca1b3fe53edfb1b853e0412f5f27c1893ee72ad65216d1b55b5b95b',
    'f65b3d18c8a4451f46e9ceb5ef3463c6689827ee5e25492d1d98ba50aa4e82f6',
  ],
};

export function isOutcomeHead(head: string | undefined): head is typeof OUTCOME_HEAD | typeof OUTCOME_CONTINUITY_HEAD | typeof OUTCOME_WITHDRAWAL_HEAD | typeof OUTCOME_FOLLOWUP_HEAD | typeof ENG_HEAD | typeof ENG_V2_HEAD | typeof CALLBACK_HEAD | typeof LEDGER_HEAD {
  return !!head && (hasEngDeclarationGuard(head) || Object.hasOwn(outcomeGuardHashes, head));
}

export function outcomeGuardHashesFor(head: string): readonly [string, string] {
  const hashes = outcomeGuardHashes[head === ENG_V2_HEAD ? ENG_HEAD : head === LEDGER_HEAD ? CALLBACK_HEAD : head];
  if (!hashes) throw new Error('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
  return hashes;
}

// Trigger execution uses the registered OID. Runtime needs no schema or routine grant.
export async function verifyOutcomeGuards(client: Connection, owner: string, hashes: readonly [string, string], head?: string, engOwner = owner) {
  if (head === LEDGER_HEAD) await verifyLedgerInventory(client);
  if (isEngHead(head)) {
    const { rows } = await client.query<{ valid: boolean }>(`
      WITH guards AS (
        SELECT oid FROM pg_namespace n WHERE nspname='servora_guard' AND nspowner=$1::regrole
          AND NOT EXISTS (SELECT FROM aclexplode(coalesce(nspacl,acldefault('n',nspowner))) WHERE grantee<>nspowner)
      ), routines AS (
        SELECT p.* FROM pg_proc p WHERE pronamespace IN (SELECT oid FROM guards)
      ), triggers AS (
        SELECT t.*,c.relname,c.relnamespace,p.proname FROM pg_trigger t
          JOIN pg_class c ON c.oid=t.tgrelid LEFT JOIN routines p ON p.oid=t.tgfoid
        WHERE NOT t.tgisinternal AND t.tgname<>ALL($11::name[])
      )
      SELECT (SELECT count(*)=1 FROM guards)
        AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace IN (SELECT oid FROM guards))
        AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace IN (SELECT oid FROM guards))
        AND NOT EXISTS (SELECT FROM pg_default_acl WHERE defaclnamespace IN (SELECT oid FROM guards))
        AND (SELECT count(*)=4 + ($9::boolean)::int
          AND count(*) FILTER (WHERE proname='outcome_write_guard')=1
          AND count(*) FILTER (WHERE proname='outcome_commit_guard')=1
          AND count(*) FILTER (WHERE proname='eng_history_write')=1
          AND count(*) FILTER (WHERE proname='eng_history_commit')=1
          AND bool_and((
            proowner=CASE WHEN proname IN ('eng_history_write','eng_history_commit')
              THEN $8::regrole ELSE $1::regrole END AND pronargs=0 AND prokind='f' AND prorettype='trigger'::regtype
            AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
            AND NOT proleakproof AND NOT proretset AND NOT proisstrict
            AND provolatile='v' AND proparallel='u' AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
            AND CASE WHEN proname IN ('eng_history_write','eng_history_commit')
              THEN ${engOwnerExecuteSql}
              ELSE NOT EXISTS (SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee<>proowner)
            END
            AND CASE proname
              WHEN 'outcome_write_guard' THEN NOT prosecdef
                AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=$2
              WHEN 'outcome_commit_guard' THEN NOT prosecdef
                AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=$3
              WHEN 'eng_declaration_guard' THEN $9 AND NOT prosecdef
                AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=$10
              WHEN 'eng_history_write' THEN prosecdef
                AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=$6
              WHEN 'eng_history_commit' THEN prosecdef
                AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=$7
              ELSE false END
          ) IS TRUE) FROM routines)
        AND (SELECT count(*)=cardinality($4::text[])+cardinality($5::text[])+9+2*($9::boolean)::int
          AND count(*) FILTER (WHERE (
            relnamespace='public'::regnamespace AND tgenabled='O' AND tgqual IS NULL
            AND tgnargs=0 AND tgattr=''::int2vector AND tgoldtable IS NULL AND tgnewtable IS NULL
            AND ((tgname='outcome_write' AND proname='outcome_write_guard' AND relname=ANY($4)
              AND tgtype=CASE relname WHEN 'job_cards' THEN 23 ELSE 27 END
              AND tgconstraint=0 AND NOT tgdeferrable AND NOT tginitdeferred)
            OR (tgname='outcome_commit' AND proname='outcome_commit_guard' AND relname=ANY($5)
              AND tgtype=CASE relname WHEN 'job_cards' THEN 21 ELSE 29 END
              AND tgconstraint<>0 AND tgdeferrable AND tginitdeferred))
          ))=cardinality($4::text[])+cardinality($5::text[])
          AND bool_and((
            relnamespace='public'::regnamespace AND tgenabled='O'
            AND tgnargs=0 AND tgattr=''::int2vector AND tgoldtable IS NULL AND tgnewtable IS NULL
            AND (
              (tgqual IS NULL AND (
                (tgname='outcome_write' AND proname='outcome_write_guard' AND relname=ANY($4)
                  AND tgtype=CASE relname WHEN 'job_cards' THEN 23 ELSE 27 END
                  AND tgconstraint=0 AND NOT tgdeferrable AND NOT tginitdeferred)
                OR (tgname='outcome_commit' AND proname='outcome_commit_guard' AND relname=ANY($5)
                  AND tgtype=CASE relname WHEN 'job_cards' THEN 21 ELSE 29 END
                  AND tgconstraint<>0 AND tgdeferrable AND tginitdeferred)))
              OR ($9 AND proname='eng_declaration_guard' AND tgqual IS NULL
                AND tgconstraint=0 AND NOT tgdeferrable AND NOT tginitdeferred
                AND ((tgname='eng_parent' AND relname='job_cards' AND tgtype=19)
                  OR (tgname='eng_declaration' AND relname='job_card_meeting_details' AND tgtype=23)))
              OR (tgname IN ('eng_write_after','eng_write_before','eng_commit')
                AND proname IN ('eng_history_write','eng_history_commit'))
            )
          ) IS TRUE) FROM triggers) AS valid
    `, [owner, ...hashes, writeTables, commitTables,
      engGuardHashes.eng_history_write, engGuardHashes.eng_history_commit, engOwner, hasEngDeclarationGuard(head),
      '77812082f4f7b80bff7ea6299d9f083ae236e7c350d2c091329dfee03f8a8e6d', head === LEDGER_HEAD ? ledgerTriggers : []]);
    if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
    return;
  }
  const { rows } = await client.query<{ valid: boolean }>(`
    WITH guards AS (
      SELECT oid FROM pg_namespace n WHERE nspname='servora_guard' AND nspowner=$1::regrole
        AND NOT EXISTS (SELECT FROM aclexplode(coalesce(nspacl,acldefault('n',nspowner))) WHERE grantee<>nspowner)
    ), routines AS (
      SELECT p.* FROM pg_proc p WHERE pronamespace IN (SELECT oid FROM guards)
    ), triggers AS (
      SELECT t.*,c.relname,c.relnamespace,p.proname FROM pg_trigger t
        JOIN pg_class c ON c.oid=t.tgrelid LEFT JOIN routines p ON p.oid=t.tgfoid
      WHERE NOT t.tgisinternal
    )
    SELECT (SELECT count(*)=1 FROM guards)
      AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace IN (SELECT oid FROM guards))
      AND NOT EXISTS (SELECT FROM pg_type WHERE typnamespace IN (SELECT oid FROM guards))
      AND NOT EXISTS (SELECT FROM pg_default_acl WHERE defaclnamespace IN (SELECT oid FROM guards))
      AND (SELECT count(*)=2 AND count(*) FILTER (WHERE proname='outcome_write_guard')=1
        AND count(*) FILTER (WHERE proname='outcome_commit_guard')=1 AND bool_and((
          proowner=$1::regrole AND pronargs=0 AND prokind='f' AND prorettype='trigger'::regtype
          AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
          AND NOT prosecdef AND NOT proleakproof AND NOT proretset AND NOT proisstrict
          AND provolatile='v' AND proparallel='u' AND proconfig=ARRAY['search_path=pg_catalog, pg_temp']
          AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=CASE proname WHEN 'outcome_write_guard' THEN $2 ELSE $3 END
          AND NOT EXISTS (SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) WHERE grantee<>proowner)
        ) IS TRUE) FROM routines)
      AND (SELECT count(*)=cardinality($4::text[])+cardinality($5::text[]) AND bool_and((
        relnamespace='public'::regnamespace AND tgenabled='O' AND tgqual IS NULL
        AND tgnargs=0 AND tgattr=''::int2vector AND tgoldtable IS NULL AND tgnewtable IS NULL
        AND ((tgname='outcome_write' AND proname='outcome_write_guard' AND relname=ANY($4)
          AND tgtype=CASE relname WHEN 'job_cards' THEN 23 ELSE 27 END
          AND tgconstraint=0 AND NOT tgdeferrable AND NOT tginitdeferred)
        OR (tgname='outcome_commit' AND proname='outcome_commit_guard' AND relname=ANY($5)
          AND tgtype=CASE relname WHEN 'job_cards' THEN 21 ELSE 29 END
          AND tgconstraint<>0 AND tgdeferrable AND tginitdeferred))
      ) IS TRUE) FROM triggers) AS valid
  `, [owner, ...hashes, writeTables, commitTables]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
}

// pg_dump --no-acl omits the migration REVOKEs. Reapply only on a bound fresh restore.
export async function resealRestoredGuards(client: Connection) {
  const { rows } = await client.query<{ owner: string }>(`
    SELECT current_user AS owner FROM pg_roles WHERE rolname=current_user
      AND NOT (rolsuper OR rolreplication OR rolbypassrls)
      AND EXISTS (SELECT FROM pg_database WHERE datname=current_database() AND datdba=pg_roles.oid)
  `);
  if (!rows[0]) throw new Error('OUTCOME_RESTORE_OWNER_INVALID');
  await client.query('REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC');
  await client.query('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA servora_guard FROM PUBLIC');
  const { rows: ledger } = await client.query<{ version: string }>(
    'SELECT version FROM public.schema_migrations ORDER BY version DESC LIMIT 1',
  );
  const head = ledger[0]?.version ?? '';
  await verifyOutcomeGuards(client, rows[0].owner, outcomeGuardHashesFor(head), head);
  if (isEngHead(head)) {
    await verifyEngGuards(client, rows[0].owner);
    await verifyEngInventory(client, head);
    await verifyEngRestoreSlots(client);
    if (head === LEDGER_HEAD) {
      const { assertRestoredVisitCycles } = await import('../modules/job-cards/visit-cycle.js');
      await assertRestoredVisitCycles(client, 'snapshot-v1');
    }
    if (hasEngDeclarationGuard(head)) {
      const result = await client.query(`
        SELECT FROM public.job_card_meeting_details d JOIN public.job_cards j ON j.id=d.job_card_id
        WHERE d.detail_format=1 AND (j.type<>'SALES_MEETING' OR d.declaration_customer_id IS DISTINCT FROM j.customer_id)
        LIMIT 1`);
      if (result.rowCount) throw new Error('ENG_RESTORE_INCONSISTENT');
    }
  }
  // COPY precedes constraint triggers. A valid catalog does not certify copied state.
  // Recheck all restored aggregates with the pinned commit function itself.
  // A temporary input avoids UPDATEs, version changes and user triggers on business rows.
  await client.query(`
    CREATE TEMP TABLE outcome_restore_keys(organization_id uuid,job_card_id uuid) ON COMMIT DROP;
    CREATE TRIGGER restored_proof AFTER INSERT ON pg_temp.outcome_restore_keys
      FOR EACH ROW EXECUTE FUNCTION servora_guard.outcome_commit_guard();
    INSERT INTO pg_temp.outcome_restore_keys
      SELECT organization_id,job_card_id FROM public.job_outcome_reviews
      UNION SELECT organization_id,id FROM public.job_cards WHERE retrospective_recorded_at IS NOT NULL
      UNION SELECT organization_id,job_card_id FROM public.job_field_verifications
      UNION SELECT organization_id,job_card_id FROM public.job_card_assignment_offers WHERE close_reason='OUTCOME_REVIEW'
      UNION SELECT organization_id,job_card_id FROM public.job_card_change_requests WHERE resolution='PREVIOUS_MEETING_RECORDED';
    DROP TABLE pg_temp.outcome_restore_keys;
  `);
  const invalid = await client.query(`
    SELECT 1 FROM public.job_outcome_reviews r
      JOIN public.job_cards j ON (j.organization_id,j.id)=(r.organization_id,r.job_card_id)
      LEFT JOIN public.job_outcome_origins o ON (o.organization_id,o.job_card_id,o.review_id)=(r.organization_id,r.job_card_id,r.review_id)
      LEFT JOIN public.job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id,e.event_no)=(r.organization_id,r.job_card_id,r.review_id,r.version)
      LEFT JOIN public.processed_actions p ON p.id=e.receipt_id
      LEFT JOIN public.job_card_lifecycle_intents i ON i.id=o.intent_id
    WHERE ((r.phase='APPLIED')=(o.review_id IS NOT NULL)
      AND p.status='completed' AND p.user_id=e.actor_id AND p.organization_id=r.organization_id
      AND p.request_hash=e.request_hash AND p.writer_generation_id=e.writer_generation_id
      AND (r.phase<>'APPLIED' OR (o.review_id=j.outcome_origin_id AND e.event_no=o.event_no
        AND i.state='COMPLETED' AND i.user_id=e.actor_id AND i.request_hash=e.request_hash
        AND i.client_action_id=p.client_action_id AND i.operation_key=p.operation_key
        AND e.actual_at BETWEEN o.lower_at AND o.upper_at
        AND (r.kind<>'DELIVERY' OR (j.type='PRODUCT_DELIVERY' AND j.delivery_source_sale_id=o.source_sale_id
          AND EXISTS (SELECT FROM public.job_card_accountability_facts f
            WHERE f.source_activity_id=o.activity_id AND f.job_card_id=j.id AND f.fact_type='SUBMITTED')
          AND EXISTS(SELECT FROM public.job_outcome_delivery_lines d WHERE d.review_id=o.review_id AND d.job_card_id=j.id)
          AND NOT EXISTS(SELECT FROM public.job_card_delivery_items t LEFT JOIN public.job_outcome_delivery_lines d
            ON d.item_id=t.id AND d.review_id=o.review_id AND d.event_no=e.event_no WHERE t.job_card_id=j.id
            AND (t.quantity=d.quantity AND t.product_id=d.product_id AND t.delivered_at=coalesce(
              (SELECT c.actual_at FROM public.job_outcome_corrections c WHERE c.organization_id=t.organization_id
                AND c.job_card_id=t.job_card_id AND c.item_id=t.id ORDER BY c.job_version DESC LIMIT 1),d.delivered_at)) IS NOT TRUE)))))
    ) IS NOT TRUE LIMIT 1
  `);
  if (invalid.rowCount !== 0) throw new Error('OUTCOME_RESTORE_INCONSISTENT');
  await assertRestoredCallbackApprovals(client);
}
