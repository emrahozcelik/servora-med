import type { Pool } from 'pg';

// These disposable schemas have no background workers. Compare exact rows
// including receipts, reservations, linked ledger rows and the outbox.
export async function effects(pool: Pool, excludeIntents = false) {
  const tables = [
    'job_cards', 'job_card_meeting_details', 'job_card_activity_logs', 'processed_actions',
    'job_card_schedule_revisions', 'job_card_assignment_history', 'job_card_assignment_offers',
    'visit_cycles', 'visit_cycle_members', 'job_card_notes', 'job_card_change_requests',
    'job_card_delivery_items', 'job_card_overdue_incidents', 'job_card_lateness_alert_deliveries',
    'job_card_accountability_facts', 'job_card_overdue_notification_deliveries', 'calendar_reminders',
    'realtime_events', 'in_app_notifications', 'audit_events', 'job_outcome_origins',
    'job_outcome_events', 'job_outcome_reviews', 'job_outcome_plans', 'draft_time_preferences', 'submission_preference_manifest',
    'submission_schema_retries',
  ];
  if (!excludeIntents) tables.push('job_card_lifecycle_intents');
  return (await pool.query('SELECT ' + tables.map(table =>
    '(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text FROM ' + table + ' r) AS ' + table
  ).join(','))).rows[0];
}
