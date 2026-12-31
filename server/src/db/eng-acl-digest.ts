import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { ENG_HEAD, ENG_V2_HEAD, CALLBACK_HEAD, LEDGER_HEAD } from './eng-access.js';
import type { PlatformRoles } from './platform-access.js';

// Fixed reference values from isolated PG17 fixtures. Never learn a release
// policy from the database being checked.
export const engProfileV1 = Object.freeze({
  profileName: 'servora-eng-guard-profile',
  profileVersion: 1,
  activeAclDigest: 'd4e2f2c694a50753a9e84314a4265ab3c37000a387920879e87ea0a5f6966273',
  fencedAclDigest: 'f199bf2bae9329e6bb324f8b9045db248356a556c04b652be1167b8a2ab62e92',
});

export const engProfileV2 = Object.freeze({
  profileName: engProfileV1.profileName,
  profileVersion: 2,
  activeAclDigest: 'afc588d7dddaa87e4d609d8ed01a5940b634cf969a95ee1f721e171cc099c84b',
  fencedAclDigest: 'dc8f60ebe61e77a195b0c148d1374fdfc8e2a0252a3ccc532f87249e54d7081b',
});

// 090 has the same effective grants as the reviewed isolated ledger. The
// numbered schema and routine bodies are checked independently of these ACLs.
export const engProfileV3 = Object.freeze({
  profileName: engProfileV1.profileName,
  profileVersion: 3,
  activeAclDigest: '621741e1f08f4fad4fa57ed5b34a539740aea7931de05115a2f11499c96a3b3d',
  fencedAclDigest: '35ae7f14d35e9f8033fdf9b11d729445610492ce989c2a646ece34c4e29171f3',
});

export const engProfiles = [engProfileV1, engProfileV2, engProfileV3] as const;
export type ProfileVersion = typeof engProfiles[number]['profileVersion'];

export function engProfileForHead(head?: string) {
  if (head === ENG_HEAD) return engProfileV1;
  if (head === ENG_V2_HEAD || head === CALLBACK_HEAD) return engProfileV2;
  if (head === LEDGER_HEAD) return engProfileV3;
  return undefined;
}

// Preserve empty ACLs and overloaded function identities. A NULL object ACL has
// the PostgreSQL default privileges. Column and default ACL rows have no fallback.
const inventory = `
  WITH schemas AS (
    SELECT * FROM pg_catalog.pg_namespace WHERE nspname IN ('public','servora_guard')
  ), relations AS (
    SELECT c.*, n.nspname FROM pg_catalog.pg_class c JOIN schemas n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p','v','m','f','S')
  ), objects(key, owner_id, acl, crypto) AS (
    SELECT ARRAY['database','<database>'], datdba, coalesce(datacl,acldefault('d',datdba)), false
    FROM pg_catalog.pg_database WHERE datname=current_database()
    UNION ALL
    SELECT ARRAY['schema',nspname::text], nspowner, coalesce(nspacl,acldefault('n',nspowner)), false
    FROM schemas
    UNION ALL
    SELECT ARRAY['relation',relkind::text,nspname::text,relname::text], relowner,
      coalesce(relacl,acldefault(CASE WHEN relkind='S' THEN 's' ELSE 'r' END::"char",relowner)), false
    FROM relations
    UNION ALL
    SELECT ARRAY['column',c.nspname::text,c.relname::text,a.attname::text], c.relowner, a.attacl, false
    FROM relations c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
    WHERE a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
    UNION ALL
    SELECT ARRAY['routine',n.nspname::text,p.proname::text,oidvectortypes(p.proargtypes)], p.proowner,
      coalesce(p.proacl,acldefault('f',p.proowner)), EXISTS (
        SELECT FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_extension e ON e.oid=d.refobjid
        WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e'
          AND d.refclassid='pg_extension'::regclass AND e.extname='pgcrypto'
      )
    FROM pg_catalog.pg_proc p JOIN schemas n ON n.oid=p.pronamespace
    UNION ALL
    SELECT ARRAY['default',coalesce(n.nspname::text,'<global>'),d.defaclobjtype::text],
      d.defaclrole, d.defaclacl, false
    FROM pg_catalog.pg_default_acl d LEFT JOIN pg_catalog.pg_namespace n ON n.oid=d.defaclnamespace
  )
  SELECT key, crypto, owner_id=10 AS bootstrap, pg_get_userbyid(owner_id) AS owner,
    pg_get_userbyid(a.grantor) AS grantor, a.grantee=0 AS public_grant,
    pg_get_userbyid(a.grantee) AS grantee, a.privilege_type, a.is_grantable
  FROM objects LEFT JOIN LATERAL aclexplode(acl) a ON true
`;

type Entry = {
  key: string[]; crypto: boolean; bootstrap: boolean; owner: string;
  grantor: string | null; public_grant: boolean | null; grantee: string | null;
  privilege_type: string | null; is_grantable: boolean | null;
};

/** Hash only after checking the versioned inventory and four-role contract. */
export async function engAclDigest(client: Pick<PoolClient, 'query'>, roles: PlatformRoles, guard: string) {
  const slots = new Map([
    [roles.owner, '<owner>'], [roles.migrator, '<migrator>'], [roles.runtime, '<runtime>'], [guard, '<guard>'],
  ]);
  const { rows } = await client.query<Entry>(inventory);
  const lines = rows.map(row => {
    function slot(name: string | null) {
      if (name === null) return null;
      // Trusted pgcrypto member routines can belong to bootstrap after CREATE
      // EXTENSION or to the schema owner after restore. No other object qualifies.
      if (row.crypto && name === row.owner && (row.bootstrap || name === roles.owner)) return '<pgcrypto_owner>';
      const canonical = slots.get(name);
      if (!canonical) throw new Error('PLATFORM_ACCESS_ACL_DIGEST_MISMATCH');
      return canonical;
    }
    return JSON.stringify([row.key, slot(row.owner), slot(row.grantor),
      row.public_grant ? 'PUBLIC' : slot(row.grantee), row.privilege_type, row.is_grantable]);
  });
  return createHash('sha256').update(lines.sort().join('\n')).digest('hex');
}
