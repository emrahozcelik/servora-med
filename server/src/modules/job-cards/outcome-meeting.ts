import type { PoolClient } from 'pg';
import { getAllowedLifecycleCommands } from './policy.js';
import { isInstantBreached, lateStartBreachAt, lateStartDeadlineAt } from './overdue-incidents.js';
import type { JobCardActor } from './types.js';
import type { OutcomeFacts } from './outcome-policy.js';

export type MeetingWindow = {
  kind:'NEVER_ACCEPTED'|'PRIOR_CYCLE'|'CURRENT_CYCLE'; lower:string; reset:string|null;
  request:string|null; activity:string|null; created:string|null; nextStart:string; nextEnd:string;
  linkedSale?:{id:string;version:number};
  target?:{id:string;version:number;title:string}|null;
};

// The E1 certificate is intentionally narrow. It must survive dump/restore and
// cannot depend on tuple transaction IDs, timestamps alone or staff free text.
export async function meetingWindow(c:PoolClient,user:JobCardActor,f:OutcomeFacts & {now:string}) {
  const {rows:[row]}=await c.query(`
    WITH a AS (SELECT * FROM job_card_activity_logs WHERE organization_id=$1 AND job_card_id=$2),
      h AS (SELECT * FROM job_card_assignment_history WHERE organization_id=$1 AND job_card_id=$2),
      q AS (SELECT * FROM job_card_change_requests WHERE organization_id=$1 AND job_card_id=$2),
      o AS (SELECT * FROM job_card_assignment_offers WHERE organization_id=$1 AND job_card_id=$2),
      r AS (SELECT * FROM job_card_schedule_revisions WHERE organization_id=$1 AND job_card_id=$2)
    SELECT j.accepted_at::text AS accepted,j.scheduled_at::text AS start,j.scheduled_ends_at::text AS finish,
      r.created_at AS effective,
      (NOT EXISTS(SELECT FROM q WHERE state='OPEN' OR requested_at>=j.accepted_at)
        AND NOT EXISTS(SELECT FROM o WHERE state IN ('RELEASED','DECLINED','EXPIRED') AND closed_at>=j.accepted_at)
        AND (j.accepted_by=j.assigned_to AND j.accepted_at>=h.changed_at)
        AND (o.id IS NULL OR (o.state='ACCEPTED' AND o.assignee_user_id=j.assigned_to))) AS current_ok,
      (NOT EXISTS(SELECT FROM q WHERE state='OPEN' OR job_status_at_request='ACCEPTED')
        AND NOT EXISTS(SELECT FROM o WHERE state IN ('ACCEPTED','RELEASED'))
        AND NOT EXISTS(SELECT FROM a WHERE event_type IN ('JOB_ACCEPTED','JOB_ASSIGNMENT_RELEASED')
          OR old_value->>'status'='ACCEPTED' OR new_value->>'status'='ACCEPTED' OR new_value->>'acceptedAt' IS NOT NULL)
        AND NOT EXISTS(SELECT FROM job_card_lifecycle_intents WHERE organization_id=$1 AND job_card_id=$2
          AND command='ACCEPT_ASSIGNMENT' AND state='COMPLETED')) AS never_ok,
      prior.*
    FROM job_cards j JOIN job_card_meeting_details m ON (m.organization_id,m.job_card_id)=(j.organization_id,j.id)
      JOIN h ON h.to_user_id=j.assigned_to AND h.source<>'BASELINE' AND h.from_user_id IS NULL
      JOIN r ON r.revision_no=$3 AND r.scheduled_at=j.scheduled_at AND r.scheduled_ends_at=j.scheduled_ends_at
      LEFT JOIN o ON o.id=$4 AND o.assignee_user_id=j.assigned_to
      LEFT JOIN LATERAL (
        SELECT q.id AS request,change.id AS activity,birth.id AS created,
          coalesce(birth.new_value->>'acceptedAt',q.requested_at::text) AS lower,r.created_at::text AS reset
        FROM q CROSS JOIN a birth CROSS JOIN a change CROSS JOIN r old
        WHERE old.revision_no=r.revision_no-1 AND r.source='RESCHEDULE'
          AND r.revision_no=(SELECT max(revision_no) FROM r)
          AND (SELECT count(*) FROM r)=r.revision_no
          AND NOT EXISTS (SELECT FROM r prev JOIN r following ON following.revision_no=prev.revision_no+1
            WHERE prev.created_at>=following.created_at)
          AND j.version>=r.revision_no
          AND q.requested_by=j.assigned_to AND q.state='OPEN' AND q.job_status_at_request='ACCEPTED'
          AND q.reason_code='CUSTOMER_POSTPONED' AND q.requested_at>=greatest(h.changed_at,old.created_at)
          AND q.requested_at<r.created_at AND NOT EXISTS (SELECT FROM q earlier WHERE earlier.id<>q.id
            AND (earlier.state='OPEN' OR earlier.resolved_at IS NULL OR earlier.resolved_at>=q.requested_at
              OR earlier.job_status_at_request<>'ACCEPTED'))
          AND o.opened_reason='RESCHEDULE' AND o.opened_at=r.created_at AND o.opened_by=r.created_by
          AND o.state IN ('OPEN','EXPIRED') AND (SELECT count(*) FROM o)=1
          AND birth.event_type='JOB_CREATED' AND birth.new_value->>'status'='ACCEPTED'
          AND (birth.new_value->>'version')::integer BETWEEN 1 AND j.version-1 AND birth.new_value->>'assignedTo'=j.assigned_to::text
          AND birth.new_value->>'engagementKind'=j.engagement_kind
          AND birth.metadata->>'sourceJobCardId' IS NOT DISTINCT FROM j.source_job_card_id::text
          AND ((birth.new_value->>'acceptedAt' IS NULL AND birth.new_value->>'acceptedBy' IS NULL) OR
            (birth.new_value->>'acceptedBy'=j.assigned_to::text
             AND (birth.new_value->>'acceptedAt')::timestamptz BETWEEN h.changed_at AND q.requested_at))
          AND change.event_type='JOB_FIELDS_UPDATED' AND change.actor_id=r.created_by
          AND change.old_value->>'status'='ACCEPTED' AND change.new_value->>'status'='NEW'
          AND (change.old_value-ARRAY['status','scheduledAt','scheduledEndsAt'])='{}'
          AND (change.new_value-ARRAY['status','scheduledAt','scheduledEndsAt'])='{}'
          AND (change.old_value->>'scheduledAt')::timestamptz=old.scheduled_at
          AND (change.old_value->>'scheduledEndsAt')::timestamptz=old.scheduled_ends_at
          AND (change.new_value->>'scheduledAt')::timestamptz=j.scheduled_at
          AND (change.new_value->>'scheduledEndsAt')::timestamptz=j.scheduled_ends_at
          -- V3-FIX-01: the review conversation is not a lifecycle fact. Its two
          -- anchors must not invalidate the certificate the review itself is
          -- built on, or a prior-cycle request could never be answered.
          AND NOT EXISTS(SELECT FROM a WHERE event_type NOT IN ('JOB_CREATED','JOB_FIELDS_UPDATED','JOB_CHANGE_REQUESTED',
            'JOB_ASSIGNMENT_OFFER_OPENED','JOB_START_REMINDER_SENT','JOB_OVERDUE_ENDED_BY_EXTENSION','JOB_ASSIGNMENT_OFFER_EXPIRED',
            'JOB_OUTCOME_REVIEW_REQUESTED','JOB_OUTCOME_REVIEW_ANSWERED',
            'JOB_OUTCOME_REVIEW_CHANGED'))
          AND (SELECT count(*) FROM a WHERE event_type='JOB_CREATED')=1
          AND NOT EXISTS (SELECT FROM a other WHERE other.event_type='JOB_FIELDS_UPDATED' AND other.id<>change.id
            AND (jsonb_typeof(other.old_value)='object' AND jsonb_typeof(other.new_value)='object'
              AND (other.old_value-ARRAY['priority','description'])='{}'
              AND (other.new_value-ARRAY['priority','description'])='{}') IS NOT TRUE)
      ) prior ON true
    WHERE j.organization_id=$1 AND j.id=$2 AND j.started_at IS NULL AND j.retrospective_recorded_at IS NULL
      AND j.outcome_origin_id IS NULL AND j.staff_completed_at IS NULL AND m.meeting_at IS NULL AND m.outcome IS NULL
      AND (SELECT count(*) FROM h)=1 AND ($4::uuid IS NULL OR o.id IS NOT NULL)
      AND NOT EXISTS(SELECT FROM a WHERE event_type IN ('JOB_STARTED','JOB_PAST_MEETING_RECORDED','JOB_SUBMITTED_FOR_APPROVAL'))
      `,
    [user.organizationId,f.id,f.revision,f.offer]);
  if (!row || !row.start || !row.finish) return null;
  const window:MeetingWindow={kind:'NEVER_ACCEPTED',lower:f.assignedSince,reset:null,request:null,activity:null,
    created:null,nextStart:row.start,nextEnd:row.finish};
  // Never infer a sale from a note. Preserve a single compatible SALE-002 pair
  // and bind its identity/version to every review command, including APPLY.
  const sales=await c.query(`SELECT s.id,s.version,
    s.type='SALE' AND s.assigned_to=$3 AND s.customer_id=$4 AND s.invalidated_at IS NULL
      AND s.status IN ('ACCEPTED','IN_PROGRESS','WAITING_APPROVAL')
      AND EXISTS (SELECT FROM job_card_sale_details sd WHERE sd.organization_id=$1 AND sd.job_card_id=s.id
        AND sd.sold_at<=clock_timestamp())
      AND EXISTS (SELECT FROM job_card_sale_items l WHERE l.organization_id=$1 AND l.job_card_id=s.id) AS valid
    FROM job_cards s WHERE s.organization_id=$1 AND s.sale_source_visit_id=$2 ORDER BY id LIMIT 2`,
    [user.organizationId,f.id,f.staff,f.customer]);
  if (sales.rows.length>1 || (sales.rows.length && !sales.rows[0].valid)) return null;
  if (sales.rows.length) window.linkedSale={id:sales.rows[0].id,version:sales.rows[0].version};
  if (f.status==='NEW' && !row.accepted) {
    if (row.never_ok && f.clear) return window;
    if (row.request) {
      const candidates=await c.query(`SELECT id,title,version, assigned_to=$3 AND source_job_card_id IS NULL
        AND engagement_kind='CUSTOMER_VISIT' AND status IN ('NEW','ACCEPTED')
        AND scheduled_at=$4 AND scheduled_ends_at=$5 AND invalidated_at IS NULL AS compatible
        FROM job_cards WHERE organization_id=$1 AND id<>$2 AND customer_id=$6 AND type='SALES_MEETING'
        AND status<>'CANCELLED' AND scheduled_at<$5 AND scheduled_ends_at>$4 ORDER BY id LIMIT 2`,
        [user.organizationId,f.id,f.staff,row.start,row.finish,f.customer]);
      if (candidates.rows.length>1 || (candidates.rowCount && !candidates.rows[0].compatible)) return null;
      const match=candidates.rows[0];
      return {...window,target:match?{id:match.id,version:match.version,title:match.title}:null,kind:'PRIOR_CYCLE' as const,request:row.request,activity:row.activity,
      created:row.created,lower:row.lower,reset:row.reset};
    }
  }
  if (f.status==='ACCEPTED' && row.current_ok && user.role==='STAFF') {
    const instant=new Date(f.now);
    const deadlineAt=lateStartDeadlineAt(row.finish);
    if (deadlineAt && isInstantBreached(lateStartBreachAt({deadlineAt,acceptedAt:new Date(row.accepted),
      revisionEffectiveAt:row.effective}),instant) && getAllowedLifecycleCommands(user,{
        organizationId:user.organizationId,assignedTo:f.staff,status:'ACCEPTED',type:'SALES_MEETING',
        scheduledAt:row.start},instant,{assignmentWindowEnabled:true}).includes('START')) {
      return {...window,kind:'CURRENT_CYCLE' as const,lower:row.accepted};
    }
  }
  return null;
}
