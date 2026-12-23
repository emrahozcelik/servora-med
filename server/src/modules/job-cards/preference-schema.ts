import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';

export type PreferenceSchema = 'preview' | 'draft-v1' | 'snapshot-v1';

export function preferenceSchemaRequired() {
  return new AppError('TIME_PREFERENCE_SCHEMA_REQUIRED', 503,
    'Takip zamanı kaydı için veritabanı sürümünü kontrol edin.');
}

type Catalog = Pick<PoolClient, 'query'>;

export async function hasRetryTable(db: Catalog) {
  return (await db.query("SELECT to_regclass('public.submission_schema_retries') IS NOT NULL AS installed"))
    .rows[0].installed === true;
}

// Required column layout for the staged writer. A trailing ? marks nullable
// data. The generated reference must remain a stored expression.
const draft = {
  organization_id: 'uuid', job_card_id: 'uuid', staff_id: 'uuid', saved_version: 'int4',
  activity_id: 'uuid', suggestion: 'jsonb', selected_at: 'timestamptz', reason: 'text?', explanation: 'text?',
};
const manifest = {
  organization_id: 'uuid', job_card_id: 'uuid', submission_id: 'uuid', saved_version: 'int4', snapshot_digest: 'bytea',
};
const extension = { time_preference: 'jsonb?', preference_saved_version: 'int4?s' };

export async function assertPreferenceSchema(db: Catalog, expected: PreferenceSchema) {
  const { rows } = await db.query(`SELECT c.relname, c.relkind,
    has_table_privilege(c.oid,'SELECT') AS readable, has_table_privilege(c.oid,'INSERT') AS writable,
    has_table_privilege(c.oid,'DELETE') AS removable,
    jsonb_object_agg(a.attname, t.typname::text || CASE WHEN a.attnotnull THEN '' ELSE '?' END
      || a.attgenerated::text) AS columns
    FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
    JOIN pg_type t ON t.oid=a.atttypid
    WHERE c.relnamespace='public'::regnamespace AND c.relname IN
      ('draft_time_preferences','submission_preference_manifest','job_card_meeting_submissions','submission_schema_retries')
    GROUP BY c.oid`);
  function check(name: string, fields: Record<string, string>, required: boolean) {
    const row = rows.find(r => r.relname === name);
    if (!required && name !== 'job_card_meeting_submissions') {
      if (row) throw preferenceSchemaRequired();
      return;
    }
    if (!row || row.relkind !== 'r' || !row.readable || !row.writable
      || (name === 'submission_schema_retries' && !row.removable)
      || Object.entries(fields).some(([field, type]) => row.columns[field] !== (required ? type : undefined))) {
      throw preferenceSchemaRequired();
    }
  }
  const snapshot = expected === 'snapshot-v1';
  check('draft_time_preferences', draft, expected !== 'preview');
  check('job_card_meeting_submissions', extension, snapshot);
  check('submission_preference_manifest', manifest, snapshot);
  if (snapshot || rows.some(r => r.relname === 'submission_schema_retries')) {
    check('submission_schema_retries', { intent_id: 'uuid' }, true);
  }
}
