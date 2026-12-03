import type { Pool } from 'pg';

export async function seedInterventionOperationsProfile(
  pool: Pool,
  own: { organizationId: string; staffId: string; manager: { id: string } },
  size: number,
  demoDatasetId: string | null = null,
): Promise<void> {
  await pool.query(
    `WITH generated AS MATERIALIZED (
       SELECT gen_random_uuid() AS job_id, gen_random_uuid() AS source_id, gen_random_uuid() AS offer_id,
              g, CASE WHEN (g - 1) / 31 % 2 = 0 THEN $5::uuid ELSE NULL END AS demo_id,
              '2026-11-02T08:00Z'::timestamptz + (g % 31) * interval '1 day' AS anchor
         FROM generate_series(1,$4::int) g
     ), jobs AS (
       INSERT INTO job_cards (id, organization_id, type, status, title, assigned_to, created_by,
                              scheduled_at, scheduled_ends_at, engagement_kind, accepted_at, accepted_by, data_class, demo_dataset_id)
       SELECT job_id, $1, 'SALES_MEETING', CASE WHEN g % 10 < 2 THEN 'NEW' ELSE 'ACCEPTED' END,
              'Synthetic operation', $2::uuid, $3, '2026-12-02T14:00Z', '2026-12-02T15:00Z', 'SALES_MEETING',
              CASE WHEN g % 10 >= 2 THEN anchor + interval '45 minutes' END,
              CASE WHEN g % 10 >= 2 THEN $2::uuid END,
              CASE WHEN demo_id IS NULL THEN 'BUSINESS' ELSE 'DEMO' END, demo_id
         FROM generated
     ), sources AS (
       INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id,
         opened_at, opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
       SELECT source_id, $1, job_id, $2::uuid, anchor, 'CREATE', $3, anchor + interval '1 hour',
              'DECLINED', anchor + interval '15 minutes', $2::uuid, 'OTHER', 'Synthetic decline' FROM generated
     ), successors AS (
       INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id,
         opened_at, opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
       SELECT offer_id, $1, job_id, $2::uuid, anchor + interval '30 minutes', 'REOFFER', $3,
              CASE WHEN g % 10 = 0 THEN '2026-12-02T12:30Z' ELSE anchor + interval '90 minutes' END,
              CASE WHEN g % 10 = 0 THEN 'OPEN' WHEN g % 10 = 1 THEN 'DECLINED' ELSE 'ACCEPTED' END,
              CASE WHEN g % 10 <> 0 THEN anchor + interval '45 minutes' END,
              CASE WHEN g % 10 <> 0 THEN $2::uuid END,
              CASE WHEN g % 10 = 1 THEN 'OTHER' END,
              CASE WHEN g % 10 = 1 THEN 'Synthetic repeat' END FROM generated
     )
     INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata)
     SELECT $1, job_id, $3, 'JOB_ASSIGNMENT_OFFER_OPENED', jsonb_build_object('offerId', offer_id,
              'recovery', jsonb_build_object('v', 1, 'observedAt',
                to_char((anchor + interval '30 minutes') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'sources', jsonb_build_array(jsonb_build_object(
                  'kind','OFFER','role','INTERVENED','id',source_id,'state','DECLINED'))))
       FROM generated`, [own.organizationId, own.staffId, own.manager.id, size, demoDatasetId],
  );
}
