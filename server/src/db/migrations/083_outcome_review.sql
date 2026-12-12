-- V6. No backfill. Only a sealed origin can use the additional startless edge.
DO $$
BEGIN
  IF (SELECT max(version) FROM schema_migrations) IS DISTINCT FROM '082_past_meeting_recovery'
    OR EXISTS (SELECT FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE NOT tgisinternal AND c.relnamespace=current_schema()::regnamespace)
    OR (current_schema()='public' AND EXISTS (SELECT FROM pg_namespace WHERE nspname='servora_guard'))
  THEN RAISE EXCEPTION 'Unexpected pre-review catalog'; END IF;
END $$;

DO $$
BEGIN
  IF current_schema()='public' THEN
    CREATE SCHEMA servora_guard;
    REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC;
  END IF;
END $$;
ALTER TABLE job_card_assignment_offers ADD UNIQUE (organization_id, job_card_id, id);
ALTER TABLE job_card_change_requests ADD UNIQUE (organization_id, job_card_id, id);
ALTER TABLE job_card_delivery_items ADD UNIQUE (organization_id, job_card_id, id);
ALTER TABLE job_card_lifecycle_intents
  ADD UNIQUE (organization_id, job_card_id, id),
  ADD COLUMN writer_generation_id uuid,
  DROP CONSTRAINT job_card_lifecycle_intents_command_check,
  ADD CONSTRAINT job_card_lifecycle_intents_command_check CHECK(command IN (
    'ACCEPT_ASSIGNMENT','START','SUBMIT_FOR_APPROVAL','APPROVE','REQUEST_REVISION',
    'WITHDRAW_FROM_APPROVAL','RESUME','CANCEL','DECLINE_ASSIGNMENT','RELEASE_ASSIGNMENT',
    'RECORD_PAST_MEETING','APPLY_OUTCOME','REPORT_OUTCOME'));
ALTER TABLE processed_actions ADD COLUMN writer_generation_id uuid;

ALTER TABLE job_card_assignment_offers
  DROP CONSTRAINT job_card_assignment_offers_close_reason_check,
  ADD CONSTRAINT job_card_assignment_offers_close_reason_check CHECK (
    close_reason IS NULL OR close_reason IN (
      'SCHEDULE_CONFLICT',
      'ON_LEAVE',
      'TOO_FAR',
      'MISSING_STOCK_OR_EQUIPMENT',
      'OTHER',
      'OUT_OF_TOWN',
      'CUSTOMER_POSTPONED',
      'WRONG_PRODUCT',
      'REASSIGNED',
      'RESCHEDULED',
      'CANCELLED',
      'INVALIDATED',
      'OFFBOARDING_TRANSFER',
      'PLANNED_WINDOW_PASSED', 'OUTCOME_REVIEW'
    )
  ),
  -- Same complete closure shape as 065, with the three new decline/release
  -- reason codes in the DECLINED/RELEASED branch.
  DROP CONSTRAINT job_card_assignment_offers_closure_check,
  ADD CONSTRAINT job_card_assignment_offers_closure_check CHECK (
    (
      state = 'OPEN'
      AND closed_at IS NULL
      AND closed_by IS NULL
      AND close_reason IS NULL
      AND close_text IS NULL
    ) OR (
      state IN ('ACCEPTED', 'DECLINED', 'RELEASED', 'EXPIRED', 'WITHDRAWN')
      AND closed_at IS NOT NULL
      AND (closed_by IS NULL) = (state = 'EXPIRED')
      AND (
        (
          state IN ('DECLINED', 'RELEASED')
          AND close_reason IN (
            'SCHEDULE_CONFLICT',
            'ON_LEAVE',
            'TOO_FAR',
            'MISSING_STOCK_OR_EQUIPMENT',
            'OTHER',
            'OUT_OF_TOWN',
            'CUSTOMER_POSTPONED',
            'WRONG_PRODUCT'
          )
          AND close_text IS NOT NULL
        ) OR (
          state = 'WITHDRAWN'
          AND close_reason IN (
            'REASSIGNED',
            'RESCHEDULED',
            'CANCELLED',
            'INVALIDATED',
            'OFFBOARDING_TRANSFER',
            'PLANNED_WINDOW_PASSED', 'OUTCOME_REVIEW'
          )
          AND close_text IS NULL
        ) OR (
          state IN ('ACCEPTED', 'EXPIRED')
          AND close_reason IS NULL
          AND close_text IS NULL
        )
      )
    )
  );
ALTER TABLE job_card_change_requests
  DROP CONSTRAINT job_card_change_requests_resolution_check,
  ADD CONSTRAINT job_card_change_requests_resolution_check CHECK (
    resolution IS NULL OR resolution IN (
      'CANCELLED',
      'CORRECTED',
      'RESCHEDULED',
      'LINKED_JOB_CREATED',
      'REJECTED',
      'SUPERSEDED',
      'ACKNOWLEDGED_ONLY',
      'MEETING_HELD', 'PREVIOUS_MEETING_RECORDED'
    )
  );
CREATE TABLE job_outcome_reviews (
  organization_id uuid NOT NULL, job_card_id uuid NOT NULL, review_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('DELIVERY','NEVER_ACCEPTED','PRIOR_CYCLE','CURRENT_CYCLE')),
  source text NOT NULL CHECK(source IN ('REQUEST','DIRECT_REPORT','EARLY_REPORT')),
  staff_id uuid NOT NULL, opened_by uuid NOT NULL,
  opened_at timestamptz NOT NULL CHECK(isfinite(opened_at)), closed_at timestamptz,
  base_job_version integer NOT NULL CHECK(base_job_version>0),
  revision_no integer NOT NULL, offer_id uuid, request_id uuid,
  phase text NOT NULL CHECK(phase IN ('AWAITING_STAFF','AWAITING_MANAGER','APPLIED','WITHDRAWN','RETURNED','SUPERSEDED')),
  version integer NOT NULL CHECK(version>0),
  proof_hash text NOT NULL CHECK(proof_hash ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(organization_id, job_card_id, review_id),
  FOREIGN KEY(organization_id,job_card_id) REFERENCES job_cards(organization_id,id),
  FOREIGN KEY(organization_id,staff_id) REFERENCES users(organization_id,id),
  FOREIGN KEY(organization_id,opened_by) REFERENCES users(organization_id,id),
  FOREIGN KEY(organization_id,job_card_id,revision_no) REFERENCES job_card_schedule_revisions(organization_id,job_card_id,revision_no),
  FOREIGN KEY(organization_id,job_card_id,offer_id) REFERENCES job_card_assignment_offers(organization_id,job_card_id,id),
  FOREIGN KEY(organization_id,job_card_id,request_id) REFERENCES job_card_change_requests(organization_id,job_card_id,id),
  CHECK((closed_at IS NULL)=(phase IN ('AWAITING_STAFF','AWAITING_MANAGER'))),
  CHECK(closed_at IS NULL OR (isfinite(closed_at) AND closed_at>=opened_at)),
  CHECK((kind='PRIOR_CYCLE')=(request_id IS NOT NULL)),
  CHECK(kind='CURRENT_CYCLE' OR offer_id IS NOT NULL),
  CHECK((kind='CURRENT_CYCLE')=(source='DIRECT_REPORT'))
);
CREATE UNIQUE INDEX job_outcome_one_open ON job_outcome_reviews(organization_id,job_card_id) WHERE closed_at IS NULL;
CREATE INDEX job_outcome_queue ON job_outcome_reviews(organization_id,staff_id,phase,opened_at,review_id);

CREATE TABLE job_outcome_events (
  organization_id uuid NOT NULL,job_card_id uuid NOT NULL,review_id uuid NOT NULL,
  event_no integer NOT NULL CHECK(event_no>0), actor_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('REQUEST','DECLARE','CONFIRM','RETURN','WITHDRAW','SUPERSEDE','APPLY','RESULT_REPORTED','DIRECT_REPORT','PLAN')),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 2000),
  actual_at timestamptz, recorded_at timestamptz NOT NULL CHECK(isfinite(recorded_at)),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
  receipt_id uuid NOT NULL UNIQUE REFERENCES processed_actions(id) ON DELETE RESTRICT,
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  writer_generation_id uuid NOT NULL,
  PRIMARY KEY(organization_id,job_card_id,review_id,event_no),
  FOREIGN KEY(organization_id,job_card_id,review_id) REFERENCES job_outcome_reviews,
  FOREIGN KEY(organization_id,actor_id) REFERENCES users(organization_id,id),
  CHECK(actual_at IS NULL OR (isfinite(actual_at) AND actual_at<=recorded_at))
);
CREATE TABLE job_outcome_origins (
  organization_id uuid NOT NULL,job_card_id uuid NOT NULL,review_id uuid NOT NULL,
  event_no integer NOT NULL,intent_id uuid NOT NULL UNIQUE,activity_id uuid NOT NULL,
  source_sale_id uuid, lower_at timestamptz NOT NULL CHECK(isfinite(lower_at)),
  upper_at timestamptz NOT NULL CHECK(isfinite(upper_at) AND upper_at>=lower_at),
  applied_at timestamptz NOT NULL CHECK(isfinite(applied_at) AND applied_at>=upper_at),
  PRIMARY KEY(organization_id,job_card_id), UNIQUE(organization_id,job_card_id,review_id),
  FOREIGN KEY(organization_id,source_sale_id) REFERENCES job_cards(organization_id,id),
  FOREIGN KEY(organization_id,job_card_id,activity_id) REFERENCES job_card_activity_logs(organization_id,job_card_id,id),
  FOREIGN KEY(organization_id,job_card_id,intent_id) REFERENCES job_card_lifecycle_intents(organization_id,job_card_id,id),
  FOREIGN KEY(organization_id,job_card_id,review_id,event_no) REFERENCES job_outcome_events DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE job_outcome_delivery_lines (
  organization_id uuid NOT NULL,job_card_id uuid NOT NULL,review_id uuid NOT NULL,event_no integer NOT NULL,
  item_id uuid NOT NULL,product_id uuid NOT NULL,quantity numeric(12,3) NOT NULL CHECK(quantity BETWEEN .001 AND 999999999.999),
  delivered_at timestamptz NOT NULL CHECK(isfinite(delivered_at)),
  PRIMARY KEY(organization_id,job_card_id,review_id,event_no,item_id),
  FOREIGN KEY(organization_id,job_card_id,item_id) REFERENCES job_card_delivery_items(organization_id,job_card_id,id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id,job_card_id,review_id,event_no) REFERENCES job_outcome_events
);
CREATE TABLE job_outcome_plans (
  organization_id uuid NOT NULL,job_card_id uuid NOT NULL,review_id uuid NOT NULL,
  generation integer NOT NULL CHECK(generation>0),version integer NOT NULL CHECK(version>0),
  staff_id uuid NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  decision_no integer NOT NULL, target_job_id uuid,approval_intent_id uuid UNIQUE,
  release_reason text CHECK(release_reason IS NULL OR length(btrim(release_reason)) BETWEEN 1 AND 2000),
  kind text NOT NULL CHECK(kind IN ('RELEASE','INDEPENDENT','FOLLOW_UP_HOLD')),
  state text NOT NULL CHECK(state IN ('HELD','RELEASED','LINKED','EXPIRED')),
  PRIMARY KEY(organization_id,job_card_id,review_id,generation),
  UNIQUE(organization_id,target_job_id),
  FOREIGN KEY(organization_id,job_card_id,review_id,decision_no) REFERENCES job_outcome_events,
  FOREIGN KEY(organization_id,staff_id) REFERENCES users(organization_id,id),
  FOREIGN KEY(organization_id,target_job_id) REFERENCES job_cards(organization_id,id),
  FOREIGN KEY(organization_id,job_card_id,approval_intent_id) REFERENCES job_card_lifecycle_intents(organization_id,job_card_id,id),
  CHECK(isfinite(starts_at) AND isfinite(ends_at) AND ends_at>starts_at),
  CHECK((state='LINKED')=(target_job_id IS NOT NULL) AND target_job_id IS DISTINCT FROM job_card_id),
  CHECK((state IN ('LINKED','RELEASED') AND kind='FOLLOW_UP_HOLD')=(approval_intent_id IS NOT NULL)),
  CHECK((state='RELEASED' AND kind='FOLLOW_UP_HOLD')=(release_reason IS NOT NULL)),
  CHECK((kind='FOLLOW_UP_HOLD' AND ((state='HELD' AND version=1) OR (state IN ('LINKED','RELEASED') AND version=2))) OR (kind='RELEASE' AND state='RELEASED') OR (kind='INDEPENDENT' AND state='LINKED'))
);
CREATE UNIQUE INDEX job_outcome_one_hold ON job_outcome_plans(organization_id,job_card_id) WHERE state='HELD';
CREATE INDEX job_outcome_slot ON job_outcome_plans(organization_id,staff_id,starts_at,ends_at) WHERE state='HELD';

ALTER TABLE job_cards
  ADD COLUMN outcome_origin_id uuid, ADD UNIQUE(organization_id,id,outcome_origin_id),
  ADD FOREIGN KEY(organization_id,id,outcome_origin_id) REFERENCES job_outcome_origins(organization_id,job_card_id,review_id) DEFERRABLE INITIALLY DEFERRED,
  DROP CONSTRAINT job_cards_started_status_timestamp_check,
  ADD CONSTRAINT job_cards_started_status_timestamp_check CHECK(
    status NOT IN ('IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED','COMPLETED')
    OR started_at IS NOT NULL OR type='SALE' OR retrospective_recorded_at IS NOT NULL OR outcome_origin_id IS NOT NULL),
  ADD CHECK(outcome_origin_id IS NULL OR (type IN ('PRODUCT_DELIVERY','SALES_MEETING')
    AND started_at IS NULL AND retrospective_recorded_at IS NULL AND status NOT IN ('NEW','ACCEPTED')));
ALTER TABLE job_outcome_origins ADD FOREIGN KEY(organization_id,job_card_id,review_id)
  REFERENCES job_cards(organization_id,id,outcome_origin_id) DEFERRABLE INITIALLY DEFERRED;

-- Bind routines to the installation schema, including isolated schema rehearsals.
DO $install$
DECLARE
  ns text := current_schema();
  guard_ns text := CASE WHEN current_schema()='public' THEN 'servora_guard' ELSE current_schema() END;
  t text;
BEGIN
  EXECUTE format($ddl$
CREATE FUNCTION %1$I.outcome_write_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
  IF TG_TABLE_NAME='job_cards' THEN
    IF TG_OP='INSERT' THEN
      IF NEW.outcome_origin_id IS NOT NULL THEN RAISE EXCEPTION 'OUTCOME_INSERT' USING ERRCODE='23514'; END IF;
    ELSIF NEW.outcome_origin_id IS DISTINCT FROM OLD.outcome_origin_id THEN
      IF (OLD.outcome_origin_id IS NULL AND OLD.started_at IS NULL AND OLD.retrospective_recorded_at IS NULL
          AND OLD.staff_completed_at IS NULL AND OLD.delivery_evidence IS NULL
          AND NEW.version=OLD.version+1 AND OLD.type=NEW.type AND OLD.assigned_to=NEW.assigned_to
          AND OLD.customer_id=NEW.customer_id AND OLD.accepted_at IS NOT DISTINCT FROM NEW.accepted_at
          AND OLD.accepted_by IS NOT DISTINCT FROM NEW.accepted_by
          AND ((OLD.type='PRODUCT_DELIVERY' AND OLD.status='NEW' AND NEW.status='WAITING_APPROVAL')
            OR (OLD.type='SALES_MEETING' AND OLD.status IN ('ACCEPTED','NEW') AND NEW.status='IN_PROGRESS'))) IS NOT TRUE
      THEN RAISE EXCEPTION 'OUTCOME_EDGE' USING ERRCODE='23514'; END IF;
    ELSIF OLD.outcome_origin_id IS NOT NULL AND
      (OLD.organization_id,OLD.id,OLD.type,OLD.assigned_to,OLD.customer_id,OLD.accepted_at,OLD.accepted_by,OLD.delivery_source_sale_id)
      IS DISTINCT FROM (NEW.organization_id,NEW.id,NEW.type,NEW.assigned_to,NEW.customer_id,NEW.accepted_at,NEW.accepted_by,NEW.delivery_source_sale_id)
    THEN RAISE EXCEPTION 'OUTCOME_IDENTITY' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='job_outcome_reviews' AND TG_OP='UPDATE' THEN
    IF OLD.closed_at IS NOT NULL OR NEW.version<>OLD.version+1
      OR (to_jsonb(OLD)-ARRAY['phase','version','closed_at'])<>(to_jsonb(NEW)-ARRAY['phase','version','closed_at'])
    THEN RAISE EXCEPTION 'OUTCOME_PHASE' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='job_outcome_plans' AND TG_OP='UPDATE' THEN
    IF OLD.state<>'HELD' OR NEW.state='HELD' OR NEW.version<>OLD.version+1
      OR (to_jsonb(OLD)-ARRAY['state','version','target_job_id','approval_intent_id','release_reason'])<>(to_jsonb(NEW)-ARRAY['state','version','target_job_id','approval_intent_id','release_reason'])
    THEN RAISE EXCEPTION 'OUTCOME_PLAN' USING ERRCODE='23514'; END IF;
  ELSE
    RAISE EXCEPTION 'OUTCOME_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $guard$;

CREATE FUNCTION %1$I.outcome_commit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $guard$
DECLARE
  org uuid;
  jid uuid;
BEGIN
  IF TG_OP='DELETE' THEN
    org:=OLD.organization_id;
    jid:=OLD.job_card_id;
  ELSE
    org:=NEW.organization_id;
    IF TG_TABLE_NAME='job_cards' THEN jid:=NEW.id; ELSE jid:=NEW.job_card_id; END IF;
  END IF;
  IF EXISTS (SELECT FROM %2$I.job_card_assignment_offers x WHERE x.organization_id=org AND x.job_card_id=jid
       AND x.close_reason='OUTCOME_REVIEW' AND NOT EXISTS (SELECT FROM %2$I.job_outcome_reviews r
         WHERE r.organization_id=org AND r.job_card_id=jid AND r.offer_id=x.id
           AND (r.source='EARLY_REPORT' OR (r.kind='PRIOR_CYCLE' AND r.phase='APPLIED'))))
     OR EXISTS (SELECT FROM %2$I.job_card_change_requests q WHERE q.organization_id=org AND q.job_card_id=jid
       AND q.resolution='PREVIOUS_MEETING_RECORDED' AND NOT EXISTS (SELECT FROM %2$I.job_outcome_reviews r
         WHERE r.organization_id=org AND r.job_card_id=jid AND r.request_id=q.id AND r.phase='APPLIED'))
  THEN RAISE EXCEPTION 'OUTCOME_ORPHAN' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='job_outcome_plans' THEN
    IF NOT EXISTS (
      SELECT FROM %2$I.job_outcome_reviews r
      JOIN %2$I.job_outcome_events d ON (d.organization_id,d.job_card_id,d.review_id,d.event_no)
        =(org,jid,r.review_id,NEW.decision_no)
      JOIN %2$I.job_card_schedule_revisions s ON (s.organization_id,s.job_card_id,s.revision_no)=(org,jid,r.revision_no)
      JOIN %2$I.job_cards j ON (j.organization_id,j.id)=(org,jid)
      LEFT JOIN %2$I.job_cards t ON (t.organization_id,t.id)=(org,NEW.target_job_id)
      WHERE (r.organization_id,r.job_card_id,r.review_id)=(org,jid,NEW.review_id)
        AND r.kind='PRIOR_CYCLE' AND r.phase='APPLIED' AND NEW.generation=1 AND NEW.staff_id=r.staff_id
        AND NEW.starts_at=s.scheduled_at AND NEW.ends_at=s.scheduled_ends_at
        AND d.event_no=r.version-1 AND d.action='CONFIRM' AND d.payload->>'plan'=NEW.kind
        AND (NEW.state<>'LINKED' OR (t.type='SALES_MEETING' AND t.assigned_to=r.staff_id AND t.customer_id=j.customer_id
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
         OR (r.phase='AWAITING_MANAGER' AND e.action IN ('RESULT_REPORTED','DECLARE'))
         OR (r.phase='WITHDRAWN' AND e.action='WITHDRAW') OR (r.phase='RETURNED' AND e.action='RETURN')
         OR (r.phase='SUPERSEDED' AND e.action='SUPERSEDE') OR r.phase='APPLIED')
       AND NOT EXISTS (SELECT FROM %2$I.job_outcome_events z JOIN %2$I.processed_actions p2 ON p2.id=z.receipt_id
         WHERE z.organization_id=org AND z.job_card_id=jid AND z.review_id=r.review_id AND
          (z.event_no<=r.version AND p2.organization_id=org AND p2.user_id=z.actor_id AND p2.request_hash=z.request_hash
            AND p2.writer_generation_id=z.writer_generation_id AND p2.status='completed'
            AND p2.operation_key='JOB_OUTCOME_REVIEW'
            AND (z.action IN ('APPLY','DIRECT_REPORT','WITHDRAW','DECLARE','RESULT_REPORTED'))=(z.actor_id=r.staff_id)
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
             (t.delivery_purpose='SALE' AND t.quantity=d.quantity AND t.product_id=d.product_id AND t.delivered_at=d.delivered_at
              AND d.delivered_at BETWEEN o.lower_at AND o.upper_at) IS NOT TRUE))
         OR (r.kind<>'DELIVERY' AND j.type='SALES_MEETING' AND (r.kind='CURRENT_CYCLE')=(j.accepted_at IS NOT NULL)
           AND EXISTS (SELECT FROM %2$I.job_card_meeting_details m WHERE m.organization_id=org AND m.job_card_id=jid
             AND m.meeting_at=e.actual_at AND m.meeting_at BETWEEN o.lower_at AND o.upper_at)))
       ))) IS NOT TRUE
    )
  ) THEN RAISE EXCEPTION 'OUTCOME_PROOF' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $guard$;

$ddl$,guard_ns,ns);
  FOREACH t IN ARRAY ARRAY['outcome_write_guard','outcome_commit_guard'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I() FROM PUBLIC',guard_ns,t);
  END LOOP;
  EXECUTE format('CREATE TRIGGER outcome_write BEFORE INSERT OR UPDATE ON %I.job_cards FOR EACH ROW EXECUTE FUNCTION %I.outcome_write_guard()',ns,guard_ns);
  FOREACH t IN ARRAY ARRAY['job_outcome_reviews','job_outcome_events','job_outcome_origins','job_outcome_delivery_lines','job_outcome_plans'] LOOP
    EXECUTE format('CREATE TRIGGER outcome_write BEFORE UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION %I.outcome_write_guard()',ns,t,guard_ns);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['job_cards','job_outcome_reviews','job_outcome_events','job_outcome_origins','job_outcome_delivery_lines','job_outcome_plans','job_card_delivery_items','job_card_meeting_details','job_card_accountability_facts','job_card_lifecycle_intents','job_card_assignment_offers','job_card_change_requests','job_card_activity_logs'] LOOP
    EXECUTE format('CREATE CONSTRAINT TRIGGER outcome_commit AFTER INSERT OR UPDATE%s ON %I.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION %I.outcome_commit_guard()',CASE WHEN t='job_cards' THEN '' ELSE ' OR DELETE' END,ns,t,guard_ns);
  END LOOP;
END $install$;
