import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';

export type PreferenceSchema = 'preview' | 'draft-v1' | 'snapshot-v1';

export function preferenceSchemaRequired() {
  return new AppError('TIME_PREFERENCE_SCHEMA_REQUIRED', 503,
    'Takip zamanı kaydı için veritabanı sürümünü kontrol edin.');
}

// The configured contract must match the installed stage. An incomplete
// upgrade is never interpreted as an older, preference-free deployment.
export async function assertPreferenceSchema(db: Pick<PoolClient, 'query'>, expected: PreferenceSchema) {
  const { rows: [schema] } = await db.query(`SELECT
    to_regclass('public.draft_time_preferences') IS NOT NULL AS draft,
    to_regclass('public.submission_preference_manifest') IS NOT NULL AS manifest,
    count(*)::int AS columns,
    count(*) FILTER (WHERE (attname='time_preference' AND atttypid='jsonb'::regtype)
      OR (attname='preference_saved_version' AND atttypid='integer'::regtype AND attgenerated='s'))::int AS valid
    FROM pg_attribute WHERE attrelid='public.job_card_meeting_submissions'::regclass
      AND attname IN ('time_preference','preference_saved_version') AND NOT attisdropped`);
  const snapshot = expected === 'snapshot-v1';
  if (schema.draft !== (expected !== 'preview') || schema.manifest !== snapshot
    || schema.columns !== (snapshot ? 2 : 0) || schema.valid !== schema.columns) {
    throw preferenceSchemaRequired();
  }
}
