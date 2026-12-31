import { typedDetailColumns } from './eng-access.js';
import type { ProfileVersion } from './eng-acl-digest.js';
import type { PoolClient } from 'pg';

type Connection = Pick<PoolClient, 'query'>;
export type AccessProfile = { kind: 'v5a' } | { kind: 'v5b'; guard: string; profileVersion?: ProfileVersion };

export const guardReads = ['job_card_meeting_details', 'job_card_activity_logs',
  'job_card_meeting_submissions', 'job_card_meeting_submission_resolutions'];
const insert = ['organization_id', 'job_card_id'];
const update = ['meeting_at', 'outcome', 'unsuccessful_reason_code', 'meeting_summary',
  'next_follow_up_at', 'met_contact_id', 'updated_at'];
const typedUpdate = [...update, ...typedDetailColumns];
const slots = ['open_submission_id', 'current_proposal_activity_id'];

// Called only after role validation and the versioned object inventory check, within configure's transaction.
export async function installEngProfile(client: Connection, guard: string | undefined, runtime: string, fenced: boolean, typed: boolean) {
  if (guard) {
    await client.query(`GRANT USAGE ON SCHEMA public TO ${guard}`);
    await client.query(`GRANT SELECT ON ${guardReads.map(t => 'public.' + t).join(', ')} TO ${guard}`);
    await client.query(`GRANT UPDATE (${slots.join(', ')}) ON public.job_card_meeting_details TO ${guard}`);
  }
  if (!fenced) {
    await client.query(`GRANT SELECT, INSERT (${insert.join(', ')}), UPDATE (${(guard && typed ? typedUpdate : update).join(', ')})
      ON public.job_card_meeting_details TO ${runtime}`);
  }
}

export async function verifyEngProfile(client: Connection, owner: string, guard: string | undefined, runtime: string, active: boolean, typed: boolean) {
  const { rows } = await client.query(`
    WITH expected AS (
      SELECT $2::text::regrole::oid AS grantee, 'UPDATE' AS privilege_type, unnest($4::text[]) AS col
      UNION ALL SELECT $3::regrole::oid, 'INSERT', unnest($5::text[])
      UNION ALL SELECT $3::regrole::oid, 'UPDATE', unnest($6::text[])
    ), actual AS (
      SELECT acl.*, a.attname::text AS col FROM pg_attribute a
      CROSS JOIN LATERAL aclexplode(a.attacl) acl
      WHERE a.attrelid='public.job_card_meeting_details'::regclass AND a.attnum>0 AND NOT a.attisdropped
    )
    SELECT ($2::text IS NULL OR (has_schema_privilege($2,'public','USAGE')
      AND NOT has_schema_privilege($2,'public','CREATE')
      AND NOT has_schema_privilege($2,'servora_guard','USAGE,CREATE')
      AND NOT has_parameter_privilege($2,'session_replication_role','SET')
      AND NOT EXISTS (SELECT FROM unnest($7::text[]) t
        WHERE NOT has_table_privilege($2,format('public.%I',t),'SELECT'))))
      -- aclexplode emits no grant rows for an empty array. Both profiles require
      -- ungranted columns to have a NULL ACL even during ownership handoff.
      AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.job_card_meeting_details'::regclass
        AND attnum>0 AND NOT attisdropped AND cardinality(attacl)=0)
      AND NOT EXISTS (
        SELECT FROM actual a FULL JOIN expected e USING (grantee, privilege_type, col)
        WHERE a.grantee IS NULL OR e.grantee IS NULL OR a.is_grantable OR a.grantor<>$1::regrole
      ) AS valid
  `, [owner, guard ?? null, runtime, guard ? slots : [], active ? insert : [], active ? (guard && typed ? typedUpdate : update) : [], guardReads]);
  if (rows[0]?.valid !== true) throw new Error('PLATFORM_ACCESS_ACL_MISMATCH');
}
