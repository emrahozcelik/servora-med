// Exercise the numbered V13 catalog as the restricted runtime on isolated PG17.
import assert from 'node:assert/strict';
import { verifyPlatformAccess } from '../../server/dist/db/platform-access.js';
import { engAclDigest, engProfileV3 } from '../../server/dist/db/eng-acl-digest.js';
import { loadMigrationCatalog } from '../../server/dist/db/migration-catalog.js';
import { fileURLToPath } from 'node:url';

const roles = { owner: 'eng_owner', runtime: 'eng_runtime', migrator: 'eng_migrator' };
const profile = { kind: 'v5b', guard: 'eng_guard', profileVersion: 3 };
const relations = {
  visit_cycles: ['INSERT', 'SELECT'],
  visit_cycle_members: ['INSERT', 'SELECT'],
  draft_time_preferences: ['INSERT', 'SELECT'],
  submission_preference_manifest: ['INSERT', 'SELECT'],
  submission_schema_retries: ['DELETE', 'INSERT', 'SELECT'],
  visit_cycle_evidence: ['SELECT'],
  visit_origin_evidence: ['SELECT'],
};
const triggers = {
  visit_cancellation_immutable: 'job_cards.protect_visit_cancellation',
  visit_cycle_commit: 'visit_cycles.check_visit_cycle',
  visit_member_commit: 'visit_cycle_members.check_visit_cycle',
  visit_tip_commit: 'job_cards.check_visit_cycle',
  independent_routine_identity: 'job_cards.protect_independent_routine_identity',
  visit_origin_guard: 'job_card_activity_logs.protect_visit_origin',
  visit_activity_commit: 'job_card_activity_logs.verify_visit_activity',
};

export async function checkLedgerAccess(pool, faultId) {
  const db = await pool.connect();
  try {
    const { rows: [identity] } = await db.query('SELECT current_database() db, current_user AS role');
    assert.equal(identity.role, roles.runtime);
    assert.match(identity.db, /^servora_med_test_eng_(accept|restored|tip)856$/);
    const catalog = await loadMigrationCatalog(fileURLToPath(new URL('../../server/dist/db/migrations/', import.meta.url)));
    const ledger = await db.query('SELECT version FROM public.schema_migrations ORDER BY version');
    assert.equal(catalog.head?.version, '090_eng_visit_ledger');
    assert.deepEqual(ledger.rows.map(r => r.version), catalog.entries.map(e => e.version));
    const verify = () => verifyPlatformAccess(db, identity.db, roles, 'active', profile);
    if (faultId === undefined) {
      await verify();
    } else {
      assert.equal(identity.db, 'servora_med_test_eng_accept856');
      assert.match(faultId, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
      const fault = await db.query(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
        WHERE conrelid='public.processed_actions'::regclass AND conname='eng_accept_fault' AND convalidated`);
      assert.deepEqual(fault.rows, [{ definition:
        `CHECK ((((status)::text <> 'completed'::text) OR ((client_action_id)::text <> '${faultId}'::text)))` }]);
      await assert.rejects(verify(), { message: 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH' });
      assert.equal(await engAclDigest(db, roles, profile.guard), engProfileV3.activeAclDigest);
    }

    const { rows } = await db.query(`SELECT c.relname, pg_get_userbyid(c.relowner) AS owner,
      c.relkind='r' OR ('security_invoker=true'=ANY(c.reloptions)) AS invoker,
      ARRAY(SELECT p FROM unnest(ARRAY['DELETE','INSERT','MAINTAIN','REFERENCES','SELECT','TRIGGER','TRUNCATE','UPDATE']) p
        WHERE has_table_privilege(c.oid,p) ORDER BY p) AS grants,
      ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
        AND has_column_privilege(c.oid,a.attnum,'UPDATE') ORDER BY a.attname) AS writable,
      NOT EXISTS (SELECT FROM aclexplode(c.relacl) x WHERE x.grantee=0 OR x.is_grantable)
        AND NOT EXISTS (SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x
          WHERE a.attrelid=c.oid AND (x.grantee=0 OR x.is_grantable OR x.privilege_type<>'UPDATE'))
        AS restricted
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::name[])`,
    [Object.keys(relations)]);
    assert.equal(rows.length, Object.keys(relations).length);
    for (const row of rows) {
      assert.deepEqual(row, { relname: row.relname, owner: roles.owner, invoker: true,
        grants: relations[row.relname], restricted: true,
        writable: row.relname === 'visit_cycles' ? ['current_id', 'end_activity_id', 'state', 'version'] : [] });
    }
    const { rows: guards } = await db.query(`SELECT t.tgname, c.relname||'.'||p.proname AS binding
      FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_class c ON c.oid=t.tgrelid
      WHERE t.tgname=ANY($1::name[]) AND t.tgenabled='O' AND NOT t.tgisinternal
        AND c.relnamespace='public'::regnamespace AND p.pronamespace=c.relnamespace
        AND p.proowner='eng_owner'::regrole AND c.relowner=p.proowner
        AND NOT has_function_privilege(p.oid,'EXECUTE') AND NOT has_function_privilege('public',p.oid,'EXECUTE')`,
    [Object.keys(triggers)]);
    assert.equal(guards.length, Object.keys(triggers).length);
    assert.deepEqual(Object.fromEntries(guards.map(g => [g.tgname, g.binding])), triggers);
    const { rows: [fn] } = await db.query(`SELECT proowner='eng_owner'::regrole
      AND has_function_privilege(oid,'EXECUTE') AND NOT has_function_privilege('public',oid,'EXECUTE') AS valid
      FROM pg_proc WHERE oid='public.valid_visit_cancellation(uuid,uuid,uuid,uuid)'::regprocedure`);
    assert.equal(fn.valid, true);
    for (const sql of ['UPDATE visit_cycles SET root_id=root_id WHERE false',
      'UPDATE visit_cycle_members SET position=position WHERE false', 'DELETE FROM visit_cycles WHERE false']) {
      await assert.rejects(db.query(sql), { code: '42501' });
    }
    console.log(identity.db, faultId ? 'FP-15 fault rejected by V13, ACL unchanged' : 'V13 profile 3 verified', '3 writes denied');
  } finally { db.release(); }
}
