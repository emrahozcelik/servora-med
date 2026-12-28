import type { Pool } from 'pg';
import { productiveWorkOnly } from '../src/modules/job-cards/productive-work-sql.js';
import { addressDigest, departureNameSql, matchesAddress } from '../src/modules/people/address-reservation.js';

// Aggregate across the isolated fixture. Never return a row, identifier,
// text value, address digest, organization or per-person breakdown.
const impact = `
WITH inactive AS (
  SELECT id, organization_id, version, name <> ${departureNameSql} AS readable_name,
         email, password_hash <> '!offboarded' AS credential, must_change_password, last_login_at,
         email ~ '^retired-[0-9a-f-]{36}@staff[.]invalid$' AS synthetic
    FROM users WHERE role='STAFF' AND NOT is_active
), classified AS (
  SELECT i.*, e.exits, e.markers, c.claims,
         (i.synthetic AND e.matches=1 AND e.exits=1 AND c.claims<=1 AND c.valid=c.claims
          AND e.reservation_version=(i.version-c.claims)::text) IS TRUE AS verified
    FROM inactive i
    CROSS JOIN LATERAL (
      SELECT count(*) AS exits, max(metadata->>'addressReservationVersion') AS reservation_version,
             count(*) FILTER (WHERE metadata ?| ARRAY['alias','addressDigest']) AS markers,
             count(*) FILTER (WHERE metadata->>'alias'=i.email
               AND metadata->>'addressDigest' ~ '^[0-9a-f]{64}$') AS matches
        FROM audit_events WHERE organization_id=i.organization_id AND subject_type='USER'
          AND subject_id=i.id AND event_type='USER_OFFBOARDED'
    ) e
    CROSS JOIN LATERAL (
      SELECT count(*) AS claims, count(*) FILTER (WHERE a.subject_id<>i.id AND EXISTS
        (SELECT FROM users holder WHERE holder.organization_id=i.organization_id AND holder.id=a.subject_id)) AS valid
      FROM audit_events a WHERE organization_id=i.organization_id
        AND subject_type='USER' AND event_type='USER_CREATED'
        AND metadata->>'reassignEmailFromUserId'=i.id::text
    ) c
), legacy AS (
  SELECT * FROM classified WHERE NOT synthetic AND markers=0
), projected AS (
  -- Model identity-only cleanup without consuming any reservation.
  SELECT u.organization_id, u.id, 'STAFF'::text AS role, false AS is_active,
         CASE WHEN claims>0 THEN u.email END AS email,
         CASE WHEN claims=0 THEN ${addressDigest('u', 'u.email')} END AS reservation FROM legacy u
), retained AS (
  -- Scope simulated events to this check. The production matcher must still
  -- reject ordinary creation when the directory email no longer matches.
  WITH audit_events AS (
    SELECT organization_id, id AS subject_id, 'USER' AS subject_type,
           'USER_OFFBOARDED' AS event_type, jsonb_build_object('addressDigest', reservation) AS metadata
      FROM projected WHERE reservation IS NOT NULL
  )
  SELECT u.id FROM projected u JOIN (
    SELECT organization_id,id,lower(email) AS email FROM legacy
  ) candidate USING (organization_id,id)
  -- A conflicting claim requires review. Keep its readable address in
  -- place and never count it as a proven digest reservation.
  WHERE u.reservation IS NOT NULL AND ${matchesAddress}
), identity_changes AS (
  (SELECT organization_id,id FROM legacy EXCEPT ALL SELECT organization_id,id FROM projected)
  UNION ALL
  (SELECT organization_id,id FROM projected EXCEPT ALL SELECT organization_id,id FROM legacy)
), work_scope AS (
  SELECT organization_id,id,false AS projected FROM legacy
  UNION ALL SELECT organization_id,id,true FROM projected
), work_totals AS (
  -- REPORT-002 measures the assignee at approval, including work submitted
  -- on their behalf. Compare daily buckets so opposite changes cannot cancel.
  SELECT count(*) FILTER (WHERE NOT s.projected) AS before_count,
         count(*) FILTER (WHERE s.projected) AS after_count
    FROM work_scope s JOIN organizations o ON o.id=s.organization_id
    JOIN job_cards j ON j.organization_id=s.organization_id AND j.assigned_to=s.id
   WHERE j.status='COMPLETED' AND j.manager_approved_at IS NOT NULL AND ${productiveWorkOnly('j')}
   GROUP BY s.organization_id,s.id,(j.manager_approved_at AT TIME ZONE o.timezone)::date,j.type
), linked_jobs AS (
  SELECT j.id, j.assigned_to, j.status FROM job_cards j WHERE EXISTS (
    SELECT FROM legacy l WHERE l.organization_id=j.organization_id
      AND l.id IN (j.assigned_to,j.created_by,j.accepted_by,j.staff_completed_by,j.manager_approved_by,
                   j.revision_requested_by,j.cancelled_by,j.follow_up_proposed_assignee,j.follow_up_proposed_by,j.invalidated_by))
), devices AS (
  SELECT * FROM web_push_subscriptions WHERE recipient_user_id IN (SELECT id FROM legacy)
)
SELECT jsonb_build_object(
  'identityChanges', (SELECT count(*) FROM identity_changes),
  'completedBefore', (SELECT coalesce(sum(before_count),0) FROM work_totals),
  'completedProjected', (SELECT coalesce(sum(after_count),0) FROM work_totals),
  'expectedWorkTotalDelta', (SELECT coalesce(sum(abs(after_count-before_count)),0) FROM work_totals),
  'inactiveStaff', (SELECT count(*) FROM inactive),
  'legacyStaff', (SELECT count(*) FROM legacy),
  'residual', (SELECT jsonb_build_object(
    'name', count(*) FILTER (WHERE readable_name), 'email', count(*),
    'credential', count(*) FILTER (WHERE credential), 'passwordChange', count(*) FILTER (WHERE must_change_password),
    'lastLogin', count(last_login_at), 'phone', count(p.phone), 'title', count(p.title),
    'region', count(p.region), 'manager', count(p.manager_user_id),
    'avatars', (SELECT count(*) FROM user_avatars WHERE user_id IN (SELECT id FROM legacy)),
    'unrevokedSessions', (SELECT count(*) FROM sessions WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM legacy)),
    'pushSubscriptions', (SELECT count(*) FROM devices WHERE disabled_at IS NULL OR auth <> 'removed'
                           OR p256dh <> 'removed' OR endpoint <> 'removed:' || id::text),
    'queuedDeliveries', (SELECT count(*) FROM web_push_deliveries WHERE state IN ('PENDING','CLAIMED')
                           AND subscription_id IN (SELECT id FROM devices)),
    'creationPayloads', (SELECT count(*) FROM audit_events WHERE subject_type='USER' AND event_type='USER_CREATED'
                           AND subject_id IN (SELECT id FROM legacy) AND new_value ?| ARRAY['name','email'])
  ) FROM legacy l LEFT JOIN staff_profiles p ON p.user_id=l.id AND p.organization_id=l.organization_id),
  'exceptions', jsonb_build_object(
    'unverifiedReservation', (SELECT count(*) FROM classified WHERE (synthetic OR markers>0)
      AND NOT verified),
    'missingExit', (SELECT count(*) FROM legacy WHERE exits=0),
    'duplicateExit', (SELECT count(*) FROM legacy WHERE exits>1),
    'unexpectedClaim', (SELECT count(*) FROM legacy WHERE claims>0),
    'missingProfile', (SELECT count(*) FROM legacy l WHERE NOT EXISTS (SELECT FROM staff_profiles WHERE user_id=l.id)),
    'openJobs', (SELECT count(*) FROM linked_jobs WHERE assigned_to IN (SELECT id FROM legacy)
      AND status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED')),
    'customers', (SELECT count(*) FROM customers WHERE assigned_staff_user_id IN (SELECT id FROM legacy)),
    'activeCalendar', (SELECT count(*) FROM calendar_events WHERE status='ACTIVE' AND assigned_user_id IN (SELECT id FROM legacy)),
    'pendingReminders', (SELECT count(*) FROM calendar_reminders WHERE state IN ('PENDING','CLAIMED')
      AND recipient_user_id IN (SELECT id FROM legacy)),
    'enabledRecurrences', (SELECT count(*) FROM weekly_report_recurrences WHERE enabled AND staff_user_id IN (SELECT id FROM legacy))
  ),
  'linked', jsonb_build_object(
    'jobs', (SELECT count(*) FROM linked_jobs),
    'completedJobs', (SELECT count(*) FROM linked_jobs WHERE status='COMPLETED'),
    'saleItems', (SELECT count(*) FROM job_card_sale_items WHERE job_card_id IN (SELECT id FROM linked_jobs)),
    'deliveryItems', (SELECT count(*) FROM job_card_delivery_items WHERE job_card_id IN (SELECT id FROM linked_jobs)),
    'assignments', (SELECT count(*) FROM job_card_assignment_history a WHERE EXISTS
      (SELECT FROM legacy l WHERE l.id IN (a.from_user_id,a.to_user_id,a.changed_by))),
    'performanceFacts', (SELECT count(*) FROM job_card_accountability_facts a WHERE EXISTS
      (SELECT FROM legacy l WHERE l.id IN (a.responsible_user_id,a.actor_user_id))),
    'meetings', (SELECT count(*) FROM job_card_meeting_submissions m WHERE EXISTS
      (SELECT FROM legacy l WHERE l.id IN (m.submitted_by,m.assigned_to_at_submit))),
    'meetingResolutions', (SELECT count(*) FROM job_card_meeting_submission_resolutions WHERE resolved_by IN (SELECT id FROM legacy)),
    'weeklyReports', (SELECT count(*) FROM weekly_reports WHERE staff_user_id IN (SELECT id FROM legacy)),
    'weeklySubmissions', (SELECT count(*) FROM weekly_report_submissions WHERE submitted_by IN (SELECT id FROM legacy)),
    'calendar', (SELECT count(*) FROM calendar_events c WHERE EXISTS
      (SELECT FROM legacy l WHERE l.id IN (c.assigned_user_id,c.created_by,c.updated_by,c.cancelled_by))),
    'confidentialNotes', (SELECT count(*) FROM staff_confidential_notes n WHERE EXISTS
      (SELECT FROM legacy l WHERE l.id IN (n.staff_user_id,n.author_user_id))),
    'locations', (SELECT count(*) FROM job_action_locations WHERE actor_user_id IN (SELECT id FROM legacy)),
    'messagesSent', (SELECT count(*) FROM messages WHERE sender_user_id IN (SELECT id FROM legacy)),
    'notifications', (SELECT count(*) FROM in_app_notifications WHERE recipient_user_id IN (SELECT id FROM legacy)),
    'processedActions', (SELECT count(*) FROM processed_actions WHERE user_id IN (SELECT id FROM legacy))
  ),
  'reservations', jsonb_build_object(
    'heldForReview', (SELECT count(*) FROM projected WHERE email IS NOT NULL),
    'retained', (SELECT count(*) FROM retained),
    'previouslyAllocated', (SELECT count(*) FROM classified WHERE verified AND claims=1)
  )
) AS report`;

// All work joins use the same immutable tenant/user pair. Losing or adding
// even one such pair invalidates the projection before any report is emitted.
export async function inactiveStaffImpact(pool: Pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [{ report }] } = await client.query(impact);
    const released = report.legacyStaff - report.reservations.retained - report.reservations.heldForReview;
    if (report.identityChanges !== 0 || report.expectedWorkTotalDelta !== 0 || released !== 0) {
      throw new Error('Unsafe Staff impact projection');
    }
    return { ...report, releasedByCleanup: released };
  } finally {
    try { await client.query('ROLLBACK'); } finally { client.release(); }
  }
}
