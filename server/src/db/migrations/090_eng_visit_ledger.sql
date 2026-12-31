-- ENG-B.1. Install only over the released schema. A staged ledger is not a migration.
DO $preflight$
BEGIN
  -- Same ordered JSON rows as the reviewed 089 catalog, including every identifier.
  IF (SELECT encode(sha256(convert_to(string_agg(json_build_array(version)::text,
          E'\n' ORDER BY version COLLATE "C"), 'UTF8')), 'hex') FROM schema_migrations)
       IS DISTINCT FROM '65b96436fca2b3dbabb2e9c0ab7b7fc7b65757eecac2b9cf2bf868cfe47d4bc7'
     OR to_regclass(format('%I.visit_cycles', current_schema())) IS NOT NULL
  THEN RAISE EXCEPTION 'Unexpected pre-ledger catalog'; END IF;
END $preflight$;

-- No legacy backfill. One-off approvals never create visit cycle membership.
ALTER TABLE job_card_meeting_submission_resolutions
  DROP CONSTRAINT job_card_meeting_submission_resolutions_decision_check,
  ADD CONSTRAINT job_card_meeting_submission_resolutions_decision_check CHECK (decision_kind IN (
    'LEGACY_APPROVAL','ROUTINE_CONTINUE','ROUTINE_CONTINUE_RESCHEDULED','NON_ROUTINE_NO_FOLLOW_UP',
    'NON_ROUTINE_FOLLOW_UP','ROUTINE_END_ACCEPTED','ROUTINE_END_REJECTED')),
  ADD CONSTRAINT eng_one_off_plan_check CHECK (decision_kind IS DISTINCT FROM 'NON_ROUTINE_FOLLOW_UP'
    OR (resolution_kind='APPROVE' AND b_proposed_at IS NOT NULL AND b_proposed_type='SALES_MEETING'
      AND c_type='SALES_MEETING' AND follow_up_job_card_id IS NOT NULL) IS TRUE);

CREATE TABLE visit_cycles (
  organization_id uuid NOT NULL,
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL,
  root_id uuid NOT NULL,
  founding_activity_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL CHECK (version > 0),
  state text NOT NULL CHECK (state IN ('ACTIVE','ENDED')),
  current_id uuid,
  end_activity_id uuid,
  UNIQUE (organization_id,root_id),
  UNIQUE (organization_id,id,customer_id),
  FOREIGN KEY (organization_id,root_id,founding_activity_id)
    REFERENCES job_card_activity_logs(organization_id,job_card_id,id),
  CHECK ((state='ACTIVE' AND current_id IS NOT NULL AND end_activity_id IS NULL)
      OR (state='ENDED' AND current_id IS NULL AND end_activity_id IS NOT NULL)),
  CONSTRAINT visit_cycles_review_end_unique UNIQUE (end_activity_id),
  FOREIGN KEY (end_activity_id) REFERENCES job_card_activity_logs(id)
);
CREATE INDEX visit_cycles_customer ON visit_cycles(organization_id,customer_id,state);

CREATE TABLE visit_cycle_members (
  organization_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  job_card_id uuid NOT NULL,
  required_type varchar(40) NOT NULL DEFAULT 'SALES_MEETING' CHECK (required_type='SALES_MEETING'),
  position integer NOT NULL CHECK (position >= 0),
  previous_id uuid,
  entry_kind text NOT NULL,
  creation_activity_id uuid NOT NULL,
  cancellation_activity_id uuid UNIQUE REFERENCES job_card_activity_logs(id),
  resolution_id uuid UNIQUE REFERENCES job_card_meeting_submission_resolutions(id),
  PRIMARY KEY (organization_id,job_card_id),
  UNIQUE (organization_id,cycle_id,job_card_id),
  UNIQUE (organization_id,cycle_id,position),
  UNIQUE (organization_id,cycle_id,previous_id),
  FOREIGN KEY (organization_id,cycle_id,customer_id) REFERENCES visit_cycles(organization_id,id,customer_id),
  FOREIGN KEY (organization_id,job_card_id,customer_id,required_type)
    REFERENCES job_cards(organization_id,id,customer_id,type),
  FOREIGN KEY (organization_id,job_card_id,creation_activity_id)
    REFERENCES job_card_activity_logs(organization_id,job_card_id,id),
  FOREIGN KEY (organization_id,cycle_id,previous_id)
    REFERENCES visit_cycle_members(organization_id,cycle_id,job_card_id) DEFERRABLE INITIALLY DEFERRED,
  CHECK ((entry_kind='ROUTINE_START' AND position=0 AND previous_id IS NULL AND resolution_id IS NULL AND cancellation_activity_id IS NULL)
      OR (entry_kind='APPROVAL_CHILD' AND position>0 AND previous_id IS NOT NULL AND resolution_id IS NOT NULL AND cancellation_activity_id IS NULL)
      OR (entry_kind='REPLACEMENT' AND position>0 AND previous_id IS NOT NULL AND resolution_id IS NULL AND cancellation_activity_id IS NOT NULL))
);
ALTER TABLE visit_cycles
  ADD FOREIGN KEY (organization_id,id,root_id)
    REFERENCES visit_cycle_members(organization_id,cycle_id,job_card_id) DEFERRABLE INITIALLY DEFERRED,
  ADD FOREIGN KEY (organization_id,id,current_id)
    REFERENCES visit_cycle_members(organization_id,cycle_id,job_card_id) DEFERRABLE INITIALLY DEFERRED;

-- Validate a single JOB-009 transition only when a chain uses one.
-- SECURITY INVOKER keeps the caller's ordinary table permissions. A fixed
-- search path also keeps this query out of the approval-only view plan.
CREATE FUNCTION valid_visit_cancellation(cancel_activity uuid, prior_card uuid,
  successor_card uuid, creation_activity uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path FROM CURRENT AS $$
  SELECT EXISTS (
  SELECT 1
  FROM job_card_activity_logs x
  JOIN job_cards old ON old.organization_id=x.organization_id AND old.id=x.job_card_id
  JOIN job_card_notes n ON n.related_activity_id=x.id AND n.job_card_id=old.id
    AND n.author_id=x.actor_id AND n.note=old.cancel_reason AND n.id::text=x.metadata->>'noteId'
  JOIN visit_cycle_members prior ON prior.organization_id=x.organization_id AND prior.job_card_id=x.job_card_id
  JOIN processed_actions pa ON pa.organization_id=x.organization_id AND pa.user_id=x.actor_id
    AND pa.client_action_id=x.client_action_id AND pa.operation_key='JOB_CANCEL:'||x.job_card_id::text
  JOIN job_card_lifecycle_intents intent ON intent.organization_id=x.organization_id
    AND intent.job_card_id=x.job_card_id AND intent.user_id=x.actor_id
    AND intent.client_action_id=x.client_action_id AND intent.operation_key=pa.operation_key
  WHERE x.id=cancel_activity AND x.job_card_id=prior_card
    AND x.event_type='JOB_CANCELLED' AND old.engagement_kind='FOLLOW_UP'
    AND old.status IN ('CANCELLED','INVALIDATED') AND old.cancelled_by=x.actor_id
    AND old.cancelled_at=intent.reserved_at AND length(btrim(old.cancel_reason))>0
    AND pa.status='completed' AND pa.status_code=200 AND intent.command='CANCEL'
    AND intent.state='COMPLETED' AND intent.request_hash=pa.request_hash
    AND x.old_value->'version'=to_jsonb(intent.expected_version)
    AND x.new_value=jsonb_build_object('version',intent.expected_version+1,'status','CANCELLED')
    AND x.metadata->'engCycle'=jsonb_build_object('id',prior.cycle_id,'from',prior.position,'to',prior.position+1)
    AND pa.response_body->>'jobCardId'=x.job_card_id::text
    AND pa.response_body->'visitCycle'=jsonb_build_object('id',prior.cycle_id,'version',prior.position+1)
    AND CASE WHEN x.old_value->>'status'='WAITING_APPROVAL' THEN EXISTS (
      SELECT 1 FROM job_card_meeting_submission_resolutions cr
      WHERE cr.resolution_activity_id=x.id AND cr.resolution_kind='CANCEL'
        AND cr.job_card_id=x.job_card_id AND cr.resolution_receipt_id=pa.id AND cr.resolution_intent_id=intent.id
        AND cr.submission_id::text=pa.response_body->>'meetingSubmissionId'
        AND cr.id::text=pa.response_body->>'meetingResolutionId')
      ELSE NOT (pa.response_body ?| ARRAY['meetingSubmissionId','meetingResolutionId']) END
    AND CASE WHEN successor_card IS NULL THEN
      creation_activity IS NULL AND old.follow_up_cycle_end_reason IS NOT NULL
      AND x.metadata->'followUpContinuity'=jsonb_build_object(
        'decision','END_CYCLE','endReason',old.follow_up_cycle_end_reason)
      AND NOT (pa.response_body ? 'followUpJobCardId')
    ELSE
      old.follow_up_cycle_end_reason IS NULL AND x.metadata#>>'{followUpContinuity,decision}'='RESCHEDULE'
      AND pa.response_body->>'followUpJobCardId'=successor_card::text
      AND EXISTS (
        SELECT 1 FROM job_cards child
        JOIN job_card_activity_logs created ON created.job_card_id=child.id AND created.id=creation_activity
        JOIN job_card_schedule_revisions initial ON initial.organization_id=child.organization_id
          AND initial.job_card_id=child.id AND initial.revision_no=1 AND initial.source='FOLLOW_UP_CREATE'
        WHERE child.organization_id=x.organization_id AND child.id=successor_card
          AND created.actor_id=x.actor_id AND created.client_action_id=x.client_action_id
          AND created.metadata->>'replacesJobCardId'=prior_card::text
          AND child.source_job_card_id IS NOT DISTINCT FROM old.source_job_card_id
          AND created.metadata->'sourceJobCardId'=coalesce(to_jsonb(old.source_job_card_id),'null'::jsonb)
          AND initial.scheduled_at=(x.metadata#>>'{followUpContinuity,scheduledAt}')::timestamptz)
    END
  )
$$;

REVOKE EXECUTE ON FUNCTION valid_visit_cancellation(uuid,uuid,uuid,uuid) FROM PUBLIC;

-- A later administrative invalidation may change status but cannot edit
-- the original cancellation. The initial transition still writes all facts.
CREATE FUNCTION protect_visit_cancellation() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT FROM job_card_activity_logs a WHERE a.organization_id=OLD.organization_id
    AND a.job_card_id=OLD.id AND a.event_type='JOB_CANCELLED' AND a.metadata ?| ARRAY['engCycle','engOneOff'])
  THEN RAISE EXCEPTION 'Immutable visit cancellation'
    USING ERRCODE='23514', CONSTRAINT='visit_cancellation_immutable'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER visit_cancellation_immutable BEFORE UPDATE ON job_cards FOR EACH ROW
  WHEN (OLD.cancelled_at IS NOT NULL AND
    (OLD.cancelled_at,OLD.cancelled_by,OLD.cancel_reason,OLD.follow_up_cycle_end_reason)
    IS DISTINCT FROM (NEW.cancelled_at,NEW.cancelled_by,NEW.cancel_reason,NEW.follow_up_cycle_end_reason))
  EXECUTE FUNCTION protect_visit_cancellation();

-- One verifier for deferred writes and restored data. Bind both sides to
-- the actual closure and JOB_CREATED, independently of mutable scheduling.
CREATE VIEW visit_cycle_evidence WITH (security_invoker=true) AS
SELECT m.*, c.root_id,c.current_id,c.version,c.founding_activity_id,c.state,c.end_activity_id,
  j.status,j.engagement_kind,j.source_job_card_id,coalesce(r.resolution_activity_id,m.cancellation_activity_id) AS resolution_activity_id,
  (a.event_type='JOB_CREATED' AND a.actor_id=j.created_by AND a.client_action_id IS NOT NULL
    AND a.metadata->'engSource'=jsonb_build_object('version',1,'kind',m.entry_kind,
      'customerId',j.customer_id,'engagementKind',j.engagement_kind)
    AND CASE WHEN m.position=0 THEN m.job_card_id=c.root_id AND j.source_job_card_id IS NULL
      AND j.engagement_kind IN ('CUSTOMER_VISIT','FOLLOW_UP')
    WHEN m.entry_kind='REPLACEMENT' THEN
      j.engagement_kind='FOLLOW_UP' AND p.position=m.position-1 AND p.cycle_id=m.cycle_id
      AND (m.position<>1 OR m.cancellation_activity_id=c.founding_activity_id)
      AND valid_visit_cancellation(m.cancellation_activity_id,m.previous_id,j.id,a.id)
    ELSE j.source_job_card_id=m.previous_id AND j.engagement_kind='FOLLOW_UP'
      AND p.position=m.position-1 AND r.organization_id=m.organization_id
      AND r.job_card_id=m.previous_id AND r.follow_up_job_card_id=m.job_card_id
      AND r.resolution_kind='APPROVE' AND r.resolver_role IN ('ADMIN','MANAGER')
      AND (source.follow_up_intent IS NULL OR source.follow_up_intent NOT IN ('REQUEST_ROUTINE_END','NO_ADDITIONAL_FOLLOW_UP')
        -- GY starts without a proposal to preserve or shift. An end rejection
        -- can use either the automatic plan or a manager-supplied time.
        OR (NOT r.proposal_preserved AND NOT r.system_rescheduled
          AND r.preapproval_operational_change=(jsonb_array_length(r.proposal_change_evidence)>0)
          AND EXISTS (SELECT 1 FROM job_card_schedule_revisions initial
            WHERE initial.organization_id=m.organization_id AND initial.job_card_id=m.job_card_id
              AND initial.revision_no=1 AND initial.source='FOLLOW_UP_CREATE'
              AND initial.scheduled_at=r.c_scheduled_at AND initial.scheduled_ends_at=r.c_scheduled_ends_at)))
      AND CASE WHEN source.follow_up_intent='REQUEST_ROUTINE_END' THEN
        r.decision_kind='ROUTINE_END_REJECTED' AND length(btrim(source.end_request_reason))>0
        AND r.b_proposed_at IS NULL AND source.a_proposed_at IS NULL
      WHEN source.follow_up_intent='NO_ADDITIONAL_FOLLOW_UP' THEN
        r.decision_kind IN ('ROUTINE_CONTINUE','ROUTINE_CONTINUE_RESCHEDULED')
        AND r.manager_adjusted=(r.decision_kind='ROUTINE_CONTINUE_RESCHEDULED')
        AND r.b_proposed_at IS NULL AND source.a_proposed_at IS NULL
      ELSE r.decision_kind NOT IN ('ROUTINE_END_ACCEPTED','ROUTINE_END_REJECTED') END
      AND r.resolved_by=a.actor_id AND (m.position<>1 OR r.resolution_activity_id=c.founding_activity_id)
      AND receipt.response_body->'visitCycle'=jsonb_build_object('id',c.id,'version',m.position)
      AND receipt.response_body->>'followUpJobCardId'=m.job_card_id::text
      AND receipt.response_body->>'meetingResolutionId'=r.id::text
      AND b.metadata->'engCycle'=jsonb_build_object('id',c.id,'from',m.position-1,'to',m.position)
    END AND CASE
    WHEN m.position=c.version AND c.state='ACTIVE' THEN j.id=c.current_id
      AND j.status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED')
    WHEN m.position=c.version-1 AND c.state='ENDED' THEN
      CASE WHEN closure.event_type='JOB_CANCELLED' THEN
        valid_visit_cancellation(c.end_activity_id,j.id,NULL,NULL)
        AND (m.position<>0 OR c.founding_activity_id=c.end_activity_id)
      ELSE j.status IN ('COMPLETED','INVALIDATED') AND
        terminal.organization_id=c.organization_id AND terminal.job_card_id=m.job_card_id
        AND terminal.resolution_kind='APPROVE' AND terminal.decision_kind='ROUTINE_END_ACCEPTED'
        AND terminal.resolver_role IN ('MANAGER','ADMIN') AND terminal.follow_up_job_card_id IS NULL
        AND NOT terminal.proposal_preserved AND NOT terminal.system_rescheduled AND NOT terminal.manager_adjusted
        AND terminal.preapproval_operational_change=(jsonb_array_length(terminal.proposal_change_evidence)>0)
        AND terminal.b_proposed_at IS NULL AND (m.position<>0 OR c.founding_activity_id=c.end_activity_id)
        AND declaration.source='TYPED' AND declaration.follow_up_intent='REQUEST_ROUTINE_END'
        AND length(btrim(declaration.end_request_reason))>0 AND declaration.a_proposed_at IS NULL
        AND closure.organization_id=c.organization_id AND closure.job_card_id=m.job_card_id
        AND closure.event_type='JOB_APPROVED' AND closure.actor_id=terminal.resolved_by
        AND closure.metadata->'engCycle'=jsonb_build_object('id',c.id,'from',m.position,'to',c.version)
        AND final_receipt.response_body->'visitCycle'=jsonb_build_object('id',c.id,'version',c.version)
        AND final_receipt.response_body->>'meetingResolutionId'=terminal.id::text
        AND final_receipt.response_body->>'meetingSubmissionId'=declaration.id::text
        AND final_receipt.response_body->>'followUpJobCardId' IS NULL
      END
    ELSE m.position<c.version AND j.id IS DISTINCT FROM c.current_id AND EXISTS (
      SELECT 1 FROM visit_cycle_members successor WHERE successor.cycle_id=m.cycle_id
        AND successor.previous_id=j.id AND successor.position=m.position+1
        AND CASE WHEN successor.entry_kind='REPLACEMENT' THEN j.status IN ('CANCELLED','INVALIDATED')
                 ELSE j.status IN ('COMPLETED','INVALIDATED') END)
    END
  ) IS TRUE AS valid
FROM visit_cycle_members m
JOIN visit_cycles c ON c.id=m.cycle_id AND c.organization_id=m.organization_id
JOIN job_cards j ON j.id=m.job_card_id AND j.organization_id=m.organization_id
JOIN job_card_activity_logs a ON a.id=m.creation_activity_id
LEFT JOIN visit_cycle_members p ON p.organization_id=m.organization_id AND p.job_card_id=m.previous_id
LEFT JOIN job_card_meeting_submission_resolutions r ON r.id=m.resolution_id
LEFT JOIN job_card_meeting_submissions source ON source.id=r.submission_id
LEFT JOIN processed_actions receipt ON receipt.id=r.resolution_receipt_id
LEFT JOIN job_card_activity_logs b ON b.id=r.resolution_activity_id
LEFT JOIN job_card_activity_logs closure ON closure.id=c.end_activity_id
LEFT JOIN job_card_meeting_submission_resolutions terminal ON terminal.resolution_activity_id=c.end_activity_id
LEFT JOIN job_card_meeting_submissions declaration ON declaration.id=terminal.submission_id
LEFT JOIN processed_actions final_receipt ON final_receipt.id=terminal.resolution_receipt_id;

CREATE FUNCTION check_visit_cycle() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE target uuid;
BEGIN
  IF TG_TABLE_NAME='visit_cycles' THEN
    target:=NEW.id;
    IF TG_OP='UPDATE' AND (OLD.state<>'ACTIVE' OR NEW.version<>OLD.version+1) THEN
      RAISE EXCEPTION 'Invalid cycle version' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='visit_cycle_members' THEN
    target:=NEW.cycle_id;
  ELSE
    SELECT cycle_id INTO target FROM visit_cycle_members
      WHERE organization_id=NEW.organization_id AND job_card_id=NEW.id;
    IF NOT FOUND THEN
      IF NEW.status='CANCELLED' AND NEW.engagement_kind='FOLLOW_UP' AND EXISTS (
        SELECT 1 FROM job_card_activity_logs a WHERE a.organization_id=NEW.organization_id
          AND a.job_card_id=NEW.id AND a.event_type='JOB_CREATED' AND a.metadata ? 'engSource'
          AND NOT (a.metadata#>>'{engSource,kind}'='NON_ROUTINE' AND EXISTS (
            SELECT FROM visit_origin_evidence e WHERE e.id=a.id AND e.valid)))
      THEN RAISE EXCEPTION 'Missing cancellation membership' USING ERRCODE='23514'; END IF;
      RETURN NULL;
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM visit_cycle_evidence WHERE cycle_id=target AND NOT valid)
    OR NOT EXISTS (SELECT 1 FROM visit_cycle_evidence WHERE cycle_id=target AND position=version-(state='ENDED')::int)
  THEN RAISE EXCEPTION 'Invalid visit cycle' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER visit_cycle_commit AFTER INSERT OR UPDATE ON visit_cycles
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_visit_cycle();
CREATE CONSTRAINT TRIGGER visit_member_commit AFTER INSERT ON visit_cycle_members
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_visit_cycle();
CREATE CONSTRAINT TRIGGER visit_tip_commit AFTER UPDATE OF status,source_job_card_id,engagement_kind,created_by ON job_cards
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_visit_cycle();

-- Even a writer without the ledger reader can PATCH a root before its
-- first approval. Guard the original identity independently of membership.
CREATE FUNCTION protect_independent_routine_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM job_card_activity_logs a WHERE a.organization_id=OLD.organization_id
      AND a.job_card_id=OLD.id AND a.event_type='JOB_CREATED' AND a.metadata ? 'independentRoutine')
  THEN RAISE EXCEPTION 'Immutable independent routine identity'
    USING ERRCODE='23514', CONSTRAINT='independent_routine_identity';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER independent_routine_identity BEFORE UPDATE ON job_cards
  FOR EACH ROW WHEN (
    (OLD.organization_id,OLD.id,OLD.customer_id,OLD.type,OLD.engagement_kind,OLD.source_job_card_id,OLD.created_by)
    IS DISTINCT FROM
    (NEW.organization_id,NEW.id,NEW.customer_id,NEW.type,NEW.engagement_kind,NEW.source_job_card_id,NEW.created_by))
  EXECUTE FUNCTION protect_independent_routine_identity();

-- Runtime may append activities, but cannot erase/replace continuity or
-- retroactively mark an existing creation. Keep unmarked history untouched.
CREATE FUNCTION protect_visit_origin() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF OLD.metadata ?| ARRAY['engSource','engCycle','engOneOff','manualFollowUp']
    OR (TG_OP='UPDATE' AND NEW.metadata ?| ARRAY['engSource','engCycle','engOneOff','manualFollowUp'])
  THEN RAISE EXCEPTION 'Immutable visit evidence' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER visit_origin_guard BEFORE UPDATE OR DELETE ON job_card_activity_logs
  FOR EACH ROW EXECUTE FUNCTION protect_visit_origin();

-- Include unjoined and malformed markers so restore cannot silently skip them.
CREATE VIEW visit_origin_evidence WITH (security_invoker=true) AS
WITH cancellations AS NOT MATERIALIZED (
  SELECT x.job_card_id, x.actor_id, x.client_action_id, child.job_card_id AS replacement
  FROM job_card_activity_logs x
  JOIN job_cards old ON old.organization_id=x.organization_id AND old.id=x.job_card_id
  JOIN job_card_lifecycle_intents i ON i.organization_id=x.organization_id AND i.user_id=x.actor_id
    AND i.job_card_id=x.job_card_id AND i.client_action_id=x.client_action_id
    AND i.operation_key='JOB_CANCEL:'||x.job_card_id::text AND i.command='CANCEL' AND i.state='COMPLETED'
  JOIN processed_actions p ON p.organization_id=i.organization_id AND p.user_id=i.user_id
    AND p.operation_key=i.operation_key AND p.client_action_id=i.client_action_id AND p.request_hash=i.request_hash
  JOIN job_card_notes n ON n.related_activity_id=x.id AND n.job_card_id=old.id
    AND n.author_id=x.actor_id AND n.note=old.cancel_reason AND n.id::text=x.metadata->>'noteId'
  LEFT JOIN job_card_activity_logs child ON child.organization_id=x.organization_id AND child.event_type='JOB_CREATED'
    AND child.actor_id=x.actor_id AND child.client_action_id=x.client_action_id
    AND child.metadata->>'replacesJobCardId'=old.id::text
  LEFT JOIN job_card_schedule_revisions initial ON initial.organization_id=x.organization_id
    AND initial.job_card_id=child.job_card_id AND initial.revision_no=1
  WHERE x.event_type='JOB_CANCELLED' AND x.metadata->'engOneOff'='true'::jsonb AND NOT (x.metadata ? 'engCycle')
    AND old.status IN ('CANCELLED','INVALIDATED') AND old.cancelled_by=x.actor_id AND old.cancelled_at=i.reserved_at
    AND old.follow_up_cycle_end_reason IS NULL AND old.engagement_kind='FOLLOW_UP'
    AND x.old_value->'version'=to_jsonb(i.expected_version)
    AND x.new_value=jsonb_build_object('status','CANCELLED','version',i.expected_version+1)
    AND p.status='completed' AND p.status_code=200 AND p.response_body->>'jobCardId'=old.id::text
    AND NOT (p.response_body ? 'visitCycle')
    AND CASE x.metadata#>>'{followUpContinuity,decision}'
      WHEN 'CANCEL_ONCE' THEN child.id IS NULL AND NOT (p.response_body ? 'followUpJobCardId')
      WHEN 'RESCHEDULE' THEN child.metadata#>>'{engSource,kind}'='NON_ROUTINE'
        AND child.job_card_id::text=p.response_body->>'followUpJobCardId'
        AND initial.source='FOLLOW_UP_CREATE'
        AND initial.scheduled_at=(x.metadata#>>'{followUpContinuity,scheduledAt}')::timestamptz
      ELSE false END
)
SELECT a.id, (
  a.event_type='JOB_CREATED' AND a.actor_id=j.created_by AND a.client_action_id IS NOT NULL
  AND j.type='SALES_MEETING' AND j.customer_id IS NOT NULL AND j.engagement_kind IS NOT NULL
  AND (NOT (a.metadata ? 'manualFollowUp') OR
    (a.metadata#>>'{engSource,kind}'='NON_ROUTINE' AND j.engagement_kind='FOLLOW_UP'))
  AND a.metadata->'engSource'=jsonb_build_object('version',1,'kind',a.metadata#>>'{engSource,kind}',
    'customerId',j.customer_id,'engagementKind',j.engagement_kind)
  AND NOT EXISTS (SELECT 1 FROM job_card_activity_logs other
    WHERE other.organization_id=a.organization_id AND other.job_card_id=a.job_card_id
      AND other.event_type='JOB_CREATED' AND other.id<>a.id)
  AND CASE
    WHEN a.metadata#>>'{engSource,kind}'='ROUTINE_START' THEN j.source_job_card_id IS NULL
      AND j.engagement_kind IN ('CUSTOMER_VISIT','FOLLOW_UP')
      AND (j.engagement_kind<>'FOLLOW_UP' OR j.cancelled_at IS NULL OR EXISTS (
        SELECT 1 FROM visit_cycle_members root WHERE root.creation_activity_id=a.id AND root.position=0))
    WHEN a.metadata#>>'{engSource,kind}'='NON_ROUTINE' THEN
      NOT EXISTS (SELECT FROM visit_cycle_members m WHERE m.job_card_id=j.id)
      AND (j.engagement_kind<>'FOLLOW_UP' OR (
        j.source_job_card_id IS NOT NULL AND a.metadata->>'sourceJobCardId'=j.source_job_card_id::text
        AND CASE
          WHEN a.metadata ? 'manualFollowUp' THEN a.metadata->'manualFollowUp'='true'::jsonb
            AND NOT (a.metadata ? 'replacesJobCardId') AND EXISTS (
              SELECT FROM processed_actions p WHERE p.organization_id=j.organization_id AND p.user_id=a.actor_id
                AND p.client_action_id=a.client_action_id AND p.operation_key='JOB_FOLLOW_UP_CREATE:'||j.source_job_card_id::text
                AND p.status='completed' AND p.status_code=200 AND p.response_body=jsonb_build_object('jobCardId',j.id))
          WHEN a.metadata ? 'replacesJobCardId' THEN EXISTS (
            SELECT FROM cancellations x JOIN job_cards prior ON prior.id=x.job_card_id
            WHERE x.replacement=j.id AND x.actor_id=a.actor_id AND x.client_action_id=a.client_action_id
              AND prior.id::text=a.metadata->>'replacesJobCardId' AND prior.organization_id=j.organization_id
              AND prior.customer_id=j.customer_id AND prior.source_job_card_id=j.source_job_card_id)
          ELSE EXISTS (SELECT FROM job_card_meeting_submission_resolutions r
            JOIN job_card_meeting_submissions s ON s.id=r.submission_id
            JOIN job_card_activity_logs x ON x.id=r.resolution_activity_id
            WHERE r.organization_id=j.organization_id AND r.job_card_id=j.source_job_card_id
              AND r.follow_up_job_card_id=j.id AND r.decision_kind='NON_ROUTINE_FOLLOW_UP'
              AND x.actor_id=a.actor_id AND x.client_action_id=a.client_action_id
              AND s.engagement_kind IN ('TRAINING','PRODUCT_DEMO') AND s.source='TYPED'
              AND s.follow_up_intent='REQUEST_FOLLOW_UP' AND s.requested_channel='ON_SITE'
              AND s.confirmed_effect_signature IS NOT NULL)
        END
        AND ((j.cancelled_at IS NULL AND j.status<>'CANCELLED') OR EXISTS (
          SELECT FROM cancellations x WHERE x.job_card_id=j.id))))
    WHEN a.metadata#>>'{engSource,kind}' IN ('APPROVAL_CHILD','REPLACEMENT') THEN EXISTS (
      SELECT 1 FROM visit_cycle_evidence WHERE creation_activity_id=a.id AND valid)
    ELSE false END
) IS TRUE AS valid
FROM job_card_activity_logs a
LEFT JOIN job_cards j ON j.id=a.job_card_id AND j.organization_id=a.organization_id
WHERE a.metadata ?| ARRAY['engSource','manualFollowUp'];

CREATE FUNCTION verify_visit_activity() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW.metadata ? 'engOneOff' AND NOT EXISTS (
    SELECT FROM job_card_activity_logs a JOIN visit_origin_evidence e ON e.id=a.id
    WHERE a.job_card_id=NEW.job_card_id AND a.metadata#>>'{engSource,kind}'='NON_ROUTINE'
      AND NEW.event_type='JOB_CANCELLED' AND e.valid
  ) THEN RAISE EXCEPTION 'Invalid one-off cancellation' USING ERRCODE='23514'; END IF;
  IF NEW.metadata ? 'engCycle' AND NOT EXISTS (
    SELECT 1 FROM visit_cycle_evidence WHERE (resolution_activity_id=NEW.id OR end_activity_id=NEW.id) AND valid
  ) THEN RAISE EXCEPTION 'Missing cycle transition' USING ERRCODE='23514'; END IF;
  IF NEW.metadata ?| ARRAY['engSource','manualFollowUp'] AND NOT EXISTS (
    SELECT 1 FROM visit_origin_evidence WHERE id=NEW.id AND valid
  ) THEN RAISE EXCEPTION 'Invalid visit origin' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER visit_activity_commit AFTER INSERT ON job_card_activity_logs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.metadata ?| ARRAY['engSource','engCycle','engOneOff','manualFollowUp']) EXECUTE FUNCTION verify_visit_activity();

-- D03-6 draft history. A later evaluation never updates a recorded choice.
CREATE TABLE draft_time_preferences (
  organization_id uuid NOT NULL,
  job_card_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  saved_version integer NOT NULL CHECK (saved_version > 1),
  activity_id uuid NOT NULL UNIQUE,
  suggestion jsonb NOT NULL,
  selected_at timestamptz NOT NULL,
  reason text CHECK (reason IN ('CUSTOMER_REQUEST','CUSTOMER_UNAVAILABLE','AWAITING_EVALUATION',
    'STAFF_AVAILABILITY','ROUTE_PLAN','EARLIER_ATTENTION','OTHER')),
  explanation text CHECK (length(btrim(explanation)) BETWEEN 1 AND 240),
  PRIMARY KEY (organization_id,job_card_id,saved_version),
  FOREIGN KEY (organization_id,job_card_id,activity_id)
    REFERENCES job_card_activity_logs(organization_id,job_card_id,id),
  FOREIGN KEY (organization_id,staff_id) REFERENCES users(organization_id,id),
  CHECK ((suggestion->>'jobCardId' = job_card_id::text
    AND suggestion->>'assignedTo' = staff_id::text
    AND (suggestion->>'jobCardVersion')::integer = saved_version - 1
    AND suggestion->>'contextId' ~ '^[0-9a-f]{64}$'
    AND (selected_at <> (suggestion->>'scheduledAt')::timestamptz) = (reason IS NOT NULL)) IS TRUE),
  CHECK ((reason IS NOT DISTINCT FROM 'OTHER') = (explanation IS NOT NULL))
);

-- D03-6 extension of the immutable 087 snapshot. Never backfill old submissions.
ALTER TABLE job_card_meeting_submissions
  ADD COLUMN time_preference jsonb,
  ADD COLUMN preference_saved_version integer GENERATED ALWAYS AS
    ((time_preference->>'savedVersion')::integer) STORED,
  ADD FOREIGN KEY (organization_id,job_card_id,preference_saved_version)
    REFERENCES draft_time_preferences(organization_id,job_card_id,saved_version),
  ADD CHECK (time_preference IS NULL OR (
    time_preference->>'version' = '1' AND source='TYPED' AND customer_confirmed_at IS NULL
    AND confirmed_effect_signature IS NOT NULL AND preference_saved_version <= previous_version
    AND time_preference#>>'{suggestion,jobCardId}' = job_card_id::text
    AND time_preference#>>'{suggestion,assignedTo}' = assigned_to_at_submit::text
    AND (time_preference#>>'{suggestion,jobCardVersion}')::integer = preference_saved_version - 1
    AND (time_preference->>'selectedAt')::timestamptz = a_proposed_at
    AND a_proposed_assignee_id = assigned_to_at_submit
    AND a_origin = CASE WHEN time_preference->>'reason' IS NULL THEN 'SYSTEM' ELSE 'STAFF_ADJUSTED' END
  ) IS TRUE);

-- Independent presence and content evidence survives a missing nullable
-- extension in a restored row. No reason text in this append-only index.
CREATE TABLE submission_preference_manifest (
  organization_id uuid NOT NULL,
  job_card_id uuid NOT NULL,
  submission_id uuid PRIMARY KEY,
  saved_version integer NOT NULL,
  snapshot_digest bytea NOT NULL CHECK (octet_length(snapshot_digest)=32),
  FOREIGN KEY (organization_id,job_card_id,submission_id)
    REFERENCES job_card_meeting_submissions(organization_id,job_card_id,id),
  FOREIGN KEY (organization_id,job_card_id,saved_version)
    REFERENCES draft_time_preferences(organization_id,job_card_id,saved_version)
);

-- One permit per 049 anchor, including a paired submission. Never renew
-- reserved_at or expires_at. This table is independent of preference payloads.
CREATE TABLE submission_schema_retries (
  intent_id uuid PRIMARY KEY REFERENCES job_card_lifecycle_intents(id) ON DELETE CASCADE
);

-- Bind invoker routines to this installation, including isolated test schemas.
-- No implicit temp schema lookup, public EXECUTE or product activation.
DO $bind$
DECLARE
  ns text := current_schema();
  routine text;
BEGIN
  FOREACH routine IN ARRAY ARRAY[
    'valid_visit_cancellation(uuid,uuid,uuid,uuid)', 'protect_visit_cancellation()',
    'check_visit_cycle()', 'protect_independent_routine_identity()',
    'protect_visit_origin()', 'verify_visit_activity()'
  ] LOOP
    EXECUTE format('ALTER FUNCTION %I.%s SET search_path=pg_catalog,%I,pg_temp', ns, routine, ns);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %I.%s FROM PUBLIC', ns, routine);
  END LOOP;
END $bind$;
