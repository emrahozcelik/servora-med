-- JOB-019. Late same-manager callbacks require an immutable source declaration.
-- Replace only the outcome commit/restore guard. No backfill or ACL changes.
DO $$
BEGIN
  IF (SELECT max(version) FROM schema_migrations) IS DISTINCT FROM '088_eng_declaration_guard'
  THEN RAISE EXCEPTION 'Unexpected pre-callback catalog'; END IF;
END $$;

DO $install$
DECLARE
  ns text := current_schema();
  guard_ns text := CASE WHEN current_schema()='public' THEN 'servora_guard' ELSE current_schema() END;
BEGIN
  EXECUTE format($ddl$
CREATE OR REPLACE FUNCTION %1$I.outcome_commit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE
  org uuid;
  jid uuid;
  -- ECMAScript String.trim whitespace, independent of the database locale.
  whitespace CONSTANT text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
BEGIN
  IF TG_OP='DELETE' THEN
    org:=OLD.organization_id;
    jid:=OLD.job_card_id;
  ELSE
    org:=NEW.organization_id;
    IF TG_TABLE_NAME='job_cards' THEN jid:=NEW.id; ELSE jid:=NEW.job_card_id; END IF;
  END IF;
  -- Check the transition only. A later write on a card must not invalidate
  -- a withdrawal that was legitimately closed by an older server.
  IF TG_TABLE_NAME='job_outcome_reviews' AND TG_OP IN ('INSERT','UPDATE') THEN
    IF NEW.phase='WITHDRAWN' AND EXISTS (
      SELECT FROM %2$I.job_outcome_events prior
      WHERE (prior.organization_id,prior.job_card_id,prior.review_id)=(org,jid,NEW.review_id)
        AND prior.event_no<NEW.version AND prior.actor_id=NEW.staff_id
        AND prior.action='REPORT_NOT_DELIVERED'
    ) THEN RAISE EXCEPTION 'OUTCOME_NEGATIVE_REQUIRES_DECISION' USING ERRCODE='23514'; END IF;
  END IF;
  IF EXISTS (
    SELECT FROM %2$I.job_cards j LEFT JOIN %2$I.job_field_verifications v
      ON (v.organization_id,v.job_card_id)=(j.organization_id,j.id)
    LEFT JOIN %2$I.job_card_lifecycle_intents i ON i.id=v.intent_id
    LEFT JOIN %2$I.contacts fc ON (fc.organization_id,fc.id)=(v.organization_id,v.contact_id)
    LEFT JOIN %2$I.job_outcome_origins o ON (o.organization_id,o.job_card_id,o.review_id)=(j.organization_id,j.id,v.origin_id)
    LEFT JOIN %2$I.job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id,e.event_no)=(o.organization_id,o.job_card_id,o.review_id,o.event_no)
    LEFT JOIN %2$I.job_card_activity_logs pm ON (pm.organization_id,pm.job_card_id,pm.id)=(j.organization_id,j.id,v.pm_activity_id)
    WHERE j.organization_id=org AND j.id=jid AND (
      ((v.job_card_id IS NOT NULL) = ((j.status='COMPLETED' OR (j.status='INVALIDATED' AND j.manager_approved_at IS NOT NULL))
        AND NOT j.legacy_field_approval
        AND (j.retrospective_recorded_at IS NOT NULL OR j.outcome_origin_id IS NOT NULL)))
      AND (v.job_card_id IS NULL OR (
        j.customer_id=v.customer_id AND fc.customer_id=v.customer_id AND j.manager_approved_by=v.manager_id
        AND EXISTS (SELECT FROM %2$I.job_card_activity_logs a WHERE a.organization_id=j.organization_id
          AND a.job_card_id=j.id AND a.actor_id=v.manager_id AND a.client_action_id=i.client_action_id
          AND a.event_type='JOB_APPROVED' AND (a.old_value->>'version')::int=v.job_version)
        AND EXISTS (SELECT FROM %2$I.audit_events a WHERE a.organization_id=v.organization_id
          AND a.id::text=v.evidence->>'contactAuditId' AND a.subject_type='CONTACT'
          AND a.subject_id=v.contact_id AND a.event_type='CONTACT_CREATED'
          AND a.new_value->>'customerId'=v.customer_id::text
          AND a.metadata->>'action' IS DISTINCT FROM 'STAFF_ENRICHMENT'
          AND a.actor_user_id<>v.declarant_id
          AND CASE WHEN v.evidence ? 'callbackSource' THEN
            a.actor_user_id=v.manager_id AND v.contact_version=1
            AND a.created_at>coalesce(o.applied_at,j.retrospective_recorded_at)
            AND fc.created_at>coalesce(o.applied_at,j.retrospective_recorded_at)
            AND NOT EXISTS (SELECT FROM %2$I.audit_events other
              WHERE other.organization_id=a.organization_id AND other.subject_type='CONTACT'
                AND other.subject_id=a.subject_id AND other.event_type='CONTACT_CREATED' AND other.id<>a.id)
            AND (TG_TABLE_NAME<>'job_field_verifications' OR TG_OP<>'INSERT'
              OR (fc.is_active AND fc.version=1 AND
                translate(btrim(fc.phone,whitespace),whitespace||'().-','') ~ '^([+]?90|0)?[1-9][0-9]{9}$'))
            AND v.evidence#>>'{callbackSource,kind}' IN
              ('OFFICIAL_WEBSITE','SWITCHBOARD','ORGANIZATION_DOCUMENT','OTHER_INDEPENDENT')
            AND length(v.evidence#>>'{callbackSource,description}') BETWEEN 1 AND 200
            AND btrim(v.evidence#>>'{callbackSource,description}',whitespace)=v.evidence#>>'{callbackSource,description}'
            AND v.evidence->'callbackSource'=jsonb_build_object(
              'version',1,'createdBy',a.actor_user_id,'kind',v.evidence#>>'{callbackSource,kind}',
              'description',v.evidence#>>'{callbackSource,description}')
          ELSE
            a.created_at<=coalesce(o.applied_at,j.retrospective_recorded_at)
            OR (v.contact_version=1 AND a.actor_user_id<>v.manager_id)
          END)
        AND (j.type<>'SALES_MEETING' OR v.evidence->'confirmedInPerson'='true'::jsonb)
        AND v.job_version=i.expected_version AND v.job_version<j.version
        AND i.command='APPROVE' AND i.state='COMPLETED' AND i.user_id=v.manager_id
        AND i.reserved_at=j.manager_approved_at AND i.completed_at>=v.recorded_at
        AND (CASE WHEN j.outcome_origin_id IS NOT NULL THEN
          v.origin_id=j.outcome_origin_id AND v.declarant_id=e.actor_id AND v.verified_at>=(v.evidence->>'actual')::timestamptz
        ELSE j.retrospective_recorded_at IS NOT NULL AND pm.event_type='JOB_PAST_MEETING_RECORDED'
          AND v.declarant_id=pm.actor_id AND v.verified_at>=(v.evidence->>'actual')::timestamptz END)
      ))
    ) IS NOT TRUE
  ) THEN RAISE EXCEPTION 'FIELD_VERIFICATION_REQUIRED' USING ERRCODE='23514'; END IF;
  IF EXISTS (SELECT FROM %2$I.job_card_assignment_offers x WHERE x.organization_id=org AND x.job_card_id=jid
       AND x.close_reason='OUTCOME_REVIEW' AND NOT EXISTS (SELECT FROM %2$I.job_outcome_reviews r
         WHERE r.organization_id=org AND r.job_card_id=jid AND r.offer_id=x.id
           AND (r.source='EARLY_REPORT' OR (r.kind='PRIOR_CYCLE' AND r.phase='APPLIED'))))
     OR EXISTS (SELECT FROM %2$I.job_card_change_requests q WHERE q.organization_id=org AND q.job_card_id=jid
       AND q.resolution='PREVIOUS_MEETING_RECORDED' AND NOT EXISTS (SELECT FROM %2$I.job_outcome_reviews r
         WHERE r.organization_id=org AND r.job_card_id=jid AND r.request_id=q.id AND r.phase='APPLIED'))
  THEN RAISE EXCEPTION 'OUTCOME_ORPHAN' USING ERRCODE='23514'; END IF;
  IF EXISTS (
    SELECT FROM %2$I.job_outcome_corrections c
    JOIN %2$I.job_cards j ON j.organization_id=org AND j.id=jid
    JOIN %2$I.job_outcome_origins o ON o.organization_id=org AND o.job_card_id=jid
    JOIN %2$I.job_outcome_events e ON e.organization_id=org AND e.job_card_id=jid AND e.review_id=o.review_id AND e.event_no=o.event_no
    JOIN %2$I.job_card_activity_logs a ON a.id=c.activity_id
    JOIN %2$I.job_card_activity_logs v ON v.id=c.revision_id
    LEFT JOIN %2$I.job_outcome_delivery_lines d ON d.organization_id=org AND d.job_card_id=jid AND d.item_id=c.item_id AND d.event_no=e.event_no
    WHERE c.organization_id=org AND c.job_card_id=jid AND (
      c.actor_id=e.actor_id AND a.actor_id=c.actor_id AND c.job_version<=j.version
      AND c.actual_at BETWEEN o.lower_at AND o.upper_at
      AND (e.payload#>>'{window,reset}' IS NULL OR c.actual_at<(e.payload#>>'{window,reset}')::timestamptz)
      AND v.event_type='JOB_REVISION_REQUESTED' AND v.created_at>=o.applied_at AND v.created_at<=a.created_at
      AND a.created_at<=c.recorded_at
      AND c.prior_at=coalesce((SELECT prev.actual_at FROM %2$I.job_outcome_corrections prev
        WHERE prev.organization_id=org AND prev.job_card_id=jid AND prev.item_id IS NOT DISTINCT FROM c.item_id
        AND prev.job_version<c.job_version ORDER BY prev.job_version DESC LIMIT 1),
        CASE WHEN c.item_id IS NULL THEN e.actual_at ELSE d.delivered_at END)
      AND ((j.type='SALES_MEETING' AND c.item_id IS NULL AND a.event_type='MEETING_DETAILS_UPDATED'
            AND (a.metadata->>'priorMeetingAt')::timestamptz=c.prior_at AND (a.metadata->>'meetingAt')::timestamptz=c.actual_at)
        OR (j.type='PRODUCT_DELIVERY' AND d.item_id=c.item_id AND a.event_type='DELIVERY_ITEM_UPDATED'
            AND a.new_value->>'itemId'=c.item_id::text AND (a.old_value->>'deliveredAt')::timestamptz=c.prior_at
            AND (a.new_value->>'deliveredAt')::timestamptz=c.actual_at))
    ) IS NOT TRUE
  ) THEN RAISE EXCEPTION 'OUTCOME_CORRECTION' USING ERRCODE='23514'; END IF;
  -- Validate successor and expiry evidence on restored data as well as on live transitions.
  IF EXISTS (
    SELECT FROM %2$I.job_outcome_plans plan
    JOIN %2$I.job_cards source ON source.organization_id=org AND source.id=jid
    LEFT JOIN %2$I.processed_actions pr ON pr.id=plan.expiry_receipt_id
    LEFT JOIN %2$I.job_card_lifecycle_intents ai ON ai.id=plan.approval_intent_id
    WHERE plan.organization_id=org AND plan.job_card_id=jid AND (
      plan.review_id=source.outcome_origin_id
      AND (plan.state<>'EXPIRED' OR
        (pr.organization_id=org AND pr.status='completed' AND pr.operation_key='JOB_OUTCOME_REVIEW'
        AND pr.response_body->>'phase'='EXPIRED' AND pr.response_body->>'reviewId'=plan.review_id::text
        AND (pr.response_body->>'jobVersion')::integer=plan.expired_job_version
        AND source.version>=plan.expired_job_version AND pr.completed_at=plan.expired_at
        AND (source.status<>'COMPLETED' OR EXISTS(SELECT FROM %2$I.job_outcome_plans next_plan
          WHERE next_plan.organization_id=org AND next_plan.job_card_id=jid AND next_plan.review_id=plan.review_id
          AND next_plan.generation=2))))
      AND (plan.generation=1 OR (source.status='COMPLETED' AND ai.command='APPROVE' AND ai.state='COMPLETED'
        AND ai.user_id=source.manager_approved_by AND EXISTS (
          SELECT FROM %2$I.job_outcome_plans first_plan WHERE first_plan.organization_id=org AND first_plan.job_card_id=jid
            AND first_plan.review_id=plan.review_id AND first_plan.generation=1 AND first_plan.state='EXPIRED'
            AND first_plan.expired_job_version<=ai.expected_version AND first_plan.expired_at<=ai.reserved_at)
        AND (plan.state='RELEASED' OR EXISTS(SELECT FROM %2$I.job_cards child
          WHERE child.organization_id=org AND child.id=plan.target_job_id AND child.source_job_card_id=jid))))
    ) IS NOT TRUE
  ) THEN RAISE EXCEPTION 'OUTCOME_PLAN_GENERATION' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='job_outcome_plans' THEN
    IF NOT EXISTS (
      SELECT FROM %2$I.job_outcome_reviews r
      JOIN %2$I.job_outcome_events d ON (d.organization_id,d.job_card_id,d.review_id,d.event_no)
        =(org,jid,r.review_id,NEW.decision_no)
      JOIN %2$I.job_card_schedule_revisions s ON (s.organization_id,s.job_card_id,s.revision_no)=(org,jid,r.revision_no)
      JOIN %2$I.job_cards j ON (j.organization_id,j.id)=(org,jid)
      LEFT JOIN %2$I.job_cards t ON (t.organization_id,t.id)=(org,NEW.target_job_id)
      WHERE (r.organization_id,r.job_card_id,r.review_id)=(org,jid,NEW.review_id)
        AND r.kind='PRIOR_CYCLE' AND r.phase='APPLIED' AND (
          (NEW.generation=1 AND NEW.staff_id=r.staff_id AND NEW.starts_at=s.scheduled_at AND NEW.ends_at=s.scheduled_ends_at)
          OR (NEW.generation=2 AND NEW.kind='FOLLOW_UP_HOLD' AND j.status='COMPLETED' AND EXISTS (
            SELECT FROM %2$I.job_outcome_plans first_plan WHERE first_plan.organization_id=org AND first_plan.job_card_id=jid
              AND first_plan.review_id=r.review_id AND first_plan.generation=1 AND first_plan.state='EXPIRED')))

        AND d.event_no=r.version-1 AND d.action='CONFIRM' AND d.payload->>'plan'=NEW.kind
        AND (NEW.state<>'LINKED' OR (t.type='SALES_MEETING' AND t.assigned_to=NEW.staff_id AND t.customer_id=j.customer_id
          AND t.scheduled_at=NEW.starts_at AND t.scheduled_ends_at=NEW.ends_at AND (
            (NEW.kind='INDEPENDENT' AND t.source_job_card_id IS NULL AND t.engagement_kind='CUSTOMER_VISIT'
              AND t.title=d.payload->>'purpose' AND t.status IN ('NEW','ACCEPTED'))
            OR (NEW.kind='FOLLOW_UP_HOLD' AND j.status='COMPLETED' AND t.source_job_card_id=jid AND t.engagement_kind='FOLLOW_UP'
              AND EXISTS (SELECT FROM %2$I.job_card_lifecycle_intents a JOIN %2$I.job_card_activity_logs l
                ON l.organization_id=org AND l.job_card_id=t.id AND l.event_type='JOB_CREATED'
                  AND l.client_action_id=a.client_action_id AND l.actor_id=a.user_id
                WHERE a.organization_id=org AND a.job_card_id=jid AND a.id=NEW.approval_intent_id
                  AND a.command='APPROVE' AND a.state='COMPLETED')))))
    ) THEN RAISE EXCEPTION 'OUTCOME_PLAN_LINK' USING ERRCODE='23514'; END IF;
  END IF;
  IF NOT EXISTS (SELECT FROM %2$I.job_outcome_reviews WHERE organization_id=org AND job_card_id=jid) THEN RETURN NULL; END IF;
  IF EXISTS (
    SELECT FROM %2$I.job_outcome_reviews r
    JOIN %2$I.job_cards j ON (j.organization_id,j.id)=(r.organization_id,r.job_card_id)
    LEFT JOIN %2$I.job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id,e.event_no)=(r.organization_id,r.job_card_id,r.review_id,r.version)
    LEFT JOIN %2$I.processed_actions p ON p.id=e.receipt_id
    LEFT JOIN %2$I.job_outcome_origins o ON (o.organization_id,o.job_card_id,o.review_id)=(r.organization_id,r.job_card_id,r.review_id)
    LEFT JOIN %2$I.job_card_lifecycle_intents i ON i.id=o.intent_id
    WHERE r.organization_id=org AND r.job_card_id=jid AND (
      (p.status='completed' AND p.organization_id=r.organization_id AND p.user_id=e.actor_id
       AND p.writer_generation_id=e.writer_generation_id AND p.request_hash=e.request_hash
       AND (r.phase='APPLIED')=(o.review_id IS NOT NULL)
       AND (SELECT count(*) FROM %2$I.job_outcome_events z WHERE z.organization_id=org AND z.job_card_id=jid AND z.review_id=r.review_id)=r.version
       AND ((r.phase='AWAITING_STAFF' AND e.action IN ('REQUEST','CONFIRM'))
         OR (r.phase='AWAITING_MANAGER' AND e.action IN ('RESULT_REPORTED','DECLARE','REPORT_NOT_DELIVERED'))
         OR (r.phase='AWAITING_MANAGER' AND e.action='WITHDRAW' AND EXISTS (
             SELECT FROM %2$I.job_outcome_events prior
             WHERE (prior.organization_id,prior.job_card_id,prior.review_id)=(org,jid,r.review_id)
               AND prior.event_no<e.event_no AND prior.action='REPORT_NOT_DELIVERED'
               AND prior.actor_id=e.actor_id))
         OR (r.phase='WITHDRAWN' AND e.action='WITHDRAW') OR (r.phase='RETURNED' AND e.action='RETURN')
         OR (r.phase='SUPERSEDED' AND e.action='SUPERSEDE') OR r.phase='APPLIED')
       AND NOT EXISTS (SELECT FROM %2$I.job_outcome_events z JOIN %2$I.processed_actions p2 ON p2.id=z.receipt_id
         WHERE z.organization_id=org AND z.job_card_id=jid AND z.review_id=r.review_id AND
          (z.event_no<=r.version AND p2.organization_id=org AND p2.user_id=z.actor_id AND p2.request_hash=z.request_hash
            AND p2.writer_generation_id=z.writer_generation_id AND p2.status='completed'
            AND p2.operation_key='JOB_OUTCOME_REVIEW'
            AND (z.action IN ('APPLY','DIRECT_REPORT','WITHDRAW','DECLARE','RESULT_REPORTED','REPORT_NOT_DELIVERED'))=(z.actor_id=r.staff_id)
            AND (z.event_no<>1 OR (z.actor_id=r.opened_by AND z.recorded_at=r.opened_at AND
              z.action=CASE r.source WHEN 'EARLY_REPORT' THEN 'RESULT_REPORTED' ELSE r.source END))) IS NOT TRUE)
       AND (r.source<>'EARLY_REPORT' OR EXISTS(SELECT FROM %2$I.job_card_assignment_offers x
          JOIN %2$I.job_card_lifecycle_intents ii ON ii.organization_id=org AND ii.job_card_id=jid
          JOIN %2$I.job_outcome_events first_event ON first_event.organization_id=org AND first_event.job_card_id=jid
            AND first_event.review_id=r.review_id AND first_event.event_no=1 AND first_event.payload->>'intent'=ii.id::text
          WHERE x.organization_id=org AND x.job_card_id=jid AND x.id=r.offer_id AND x.closed_by=r.staff_id
            AND x.close_reason='OUTCOME_REVIEW' AND ii.state='COMPLETED' AND ii.command='REPORT_OUTCOME'
            AND ii.user_id=r.staff_id AND ii.reserved_at<x.acceptance_due_at AND ii.request_hash=first_event.request_hash))
       AND (r.kind<>'PRIOR_CYCLE' OR r.phase<>'APPLIED' OR EXISTS(SELECT FROM %2$I.job_card_change_requests q
          JOIN %2$I.job_outcome_plans pl ON pl.organization_id=org AND pl.job_card_id=jid AND pl.review_id=r.review_id
          JOIN %2$I.job_card_assignment_offers x ON x.organization_id=org AND x.job_card_id=jid AND x.id=r.offer_id
          JOIN %2$I.job_card_activity_logs log ON log.organization_id=org AND log.job_card_id=jid AND log.id::text=e.payload#>>'{window,activity}'
          WHERE q.organization_id=org AND q.job_card_id=jid AND q.id=r.request_id AND q.requested_by=r.staff_id
          AND pl.generation=1 AND pl.decision_no=r.version-1 AND pl.staff_id=r.staff_id
          AND (pl.release_reason IS NULL OR (j.manager_approved_at IS NOT NULL AND EXISTS (
            SELECT FROM %2$I.job_card_lifecycle_intents rel
             WHERE rel.organization_id=org AND rel.job_card_id=jid AND rel.id=pl.approval_intent_id
               AND rel.user_id=j.manager_approved_by AND rel.command='APPROVE' AND rel.state='COMPLETED')))
          AND pl.kind=e.payload->>'plan' AND (pl.state<>'HELD' OR j.status NOT IN ('COMPLETED','INVALIDATED','CANCELLED'))
          AND EXISTS(SELECT FROM %2$I.job_card_activity_logs b WHERE b.organization_id=org AND b.job_card_id=jid
            AND b.id::text=e.payload#>>'{window,created}' AND b.event_type='JOB_CREATED'
            AND b.new_value->>'assignedTo'=r.staff_id::text AND b.new_value->>'status'='ACCEPTED'
            AND b.new_value->>'engagementKind'=j.engagement_kind
            AND b.metadata->>'sourceJobCardId' IS NOT DISTINCT FROM j.source_job_card_id::text
            AND o.lower_at=coalesce((b.new_value->>'acceptedAt')::timestamptz,q.requested_at))
          AND q.resolution='PREVIOUS_MEETING_RECORDED' AND q.job_status_at_request='ACCEPTED'
          AND log.event_type='JOB_FIELDS_UPDATED' AND log.old_value->>'status'='ACCEPTED' AND log.new_value->>'status'='NEW'
          AND (x.close_reason='OUTCOME_REVIEW' OR x.state='EXPIRED') AND e.actual_at<x.opened_at))
       AND (r.phase<>'APPLIED' OR r.kind='CURRENT_CYCLE' OR EXISTS (
         SELECT FROM %2$I.job_outcome_events d WHERE d.organization_id=org AND d.job_card_id=jid AND d.review_id=r.review_id
          AND d.event_no=r.version-1 AND d.actor_id<>r.staff_id AND
          ((r.kind='DELIVERY' AND d.action IN ('REQUEST','CONFIRM')) OR
           (d.action='CONFIRM' AND d.actual_at=e.actual_at AND d.payload->>'evidence'=e.payload->>'evidence'))))
       AND (r.closed_at IS NOT NULL OR (j.version=r.base_job_version AND j.assigned_to=r.staff_id AND j.status='NEW'))
       AND (r.phase<>'APPLIED' OR (
         e.action IN ('APPLY','DIRECT_REPORT') AND e.event_no=o.event_no AND e.actor_id=r.staff_id
         AND j.assigned_to=r.staff_id AND j.outcome_origin_id=r.review_id AND j.manager_approved_by IS DISTINCT FROM r.staff_id
         AND i.command='APPLY_OUTCOME' AND i.state='COMPLETED' AND i.expected_version=r.base_job_version
         AND i.user_id=e.actor_id AND i.request_hash=e.request_hash AND i.writer_generation_id=e.writer_generation_id
         AND i.client_action_id=p.client_action_id AND i.operation_key=p.operation_key
         AND e.actual_at BETWEEN o.lower_at AND o.upper_at AND e.recorded_at=o.applied_at
         AND ((r.kind='DELIVERY' AND j.type='PRODUCT_DELIVERY' AND j.accepted_at IS NULL
           AND j.delivery_source_sale_id=o.source_sale_id AND j.delivery_evidence='DECLARED'
           AND EXISTS (SELECT FROM %2$I.job_card_accountability_facts f WHERE f.organization_id=org AND f.job_card_id=jid
             AND f.source_activity_id=o.activity_id AND f.fact_type='SUBMITTED' AND f.seq_no=1 AND f.actor_user_id=r.staff_id)
           AND EXISTS (SELECT FROM %2$I.job_outcome_delivery_lines d WHERE d.organization_id=org AND d.job_card_id=jid AND d.review_id=r.review_id AND d.event_no=e.event_no)
           AND NOT EXISTS (SELECT FROM %2$I.job_card_delivery_items t LEFT JOIN %2$I.job_outcome_delivery_lines d
             ON d.organization_id=t.organization_id AND d.job_card_id=t.job_card_id AND d.item_id=t.id AND d.review_id=r.review_id AND d.event_no=e.event_no
             WHERE t.organization_id=org AND t.job_card_id=jid AND
             (t.delivery_purpose='SALE' AND t.quantity=d.quantity AND t.product_id=d.product_id AND t.delivered_at=coalesce(
                (SELECT c.actual_at FROM %2$I.job_outcome_corrections c WHERE c.organization_id=org AND c.job_card_id=jid
                  AND c.item_id=t.id ORDER BY c.job_version DESC LIMIT 1),d.delivered_at)
              AND d.delivered_at BETWEEN o.lower_at AND o.upper_at) IS NOT TRUE))
         OR (r.kind<>'DELIVERY' AND j.type='SALES_MEETING' AND (r.kind='CURRENT_CYCLE')=(j.accepted_at IS NOT NULL)
           AND EXISTS (SELECT FROM %2$I.job_card_meeting_details m WHERE m.organization_id=org AND m.job_card_id=jid
             AND m.meeting_at=coalesce(
               (SELECT c.actual_at FROM %2$I.job_outcome_corrections c WHERE c.organization_id=org AND c.job_card_id=jid
                 AND c.item_id IS NULL ORDER BY c.job_version DESC LIMIT 1),e.actual_at) AND m.meeting_at BETWEEN o.lower_at AND o.upper_at)))
       ))) IS NOT TRUE
    )
  ) THEN RAISE EXCEPTION 'OUTCOME_PROOF' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $guard$;

$ddl$,guard_ns,ns);
  EXECUTE format('REVOKE ALL ON FUNCTION %I.outcome_commit_guard() FROM PUBLIC',guard_ns);
END $install$;
