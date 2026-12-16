-- V10. ENG meeting history physical schema (ENG-1).
-- Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md
-- Additive only: no backfill, no role names, no grants, no CREATE SCHEMA.
DO $$
BEGIN
  IF (SELECT max(version) FROM schema_migrations) IS DISTINCT FROM '086_outcome_followup_withdrawal'
    OR (current_schema()='public' AND NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='servora_guard'))
    OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
          WHERE NOT t.tgisinternal AND c.relnamespace=current_schema()::regnamespace) <> 23
    OR EXISTS (
      SELECT FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE NOT t.tgisinternal AND c.relnamespace=current_schema()::regnamespace
        AND NOT (
          (t.tgname='outcome_write' AND t.tgenabled='O' AND NOT t.tgdeferrable AND NOT t.tginitdeferred AND (
             (c.relname='job_cards' AND t.tgtype=23)
             OR (c.relname IN ('job_outcome_reviews','job_outcome_events','job_outcome_origins','job_outcome_delivery_lines','job_outcome_corrections','job_outcome_plans','job_field_verifications') AND t.tgtype=27)))
          OR (t.tgname='outcome_commit' AND t.tgenabled='O' AND t.tgdeferrable AND t.tginitdeferred AND (
             (c.relname='job_cards' AND t.tgtype=21)
             OR (c.relname IN ('job_outcome_reviews','job_outcome_events','job_outcome_origins','job_outcome_delivery_lines','job_outcome_corrections','job_outcome_plans','job_field_verifications','job_card_delivery_items','job_card_meeting_details','job_card_accountability_facts','job_card_lifecycle_intents','job_card_assignment_offers','job_card_change_requests','job_card_activity_logs') AND t.tgtype=29)))
        )
    )
  THEN RAISE EXCEPTION 'Unexpected pre-ENG catalog'; END IF;
END $$;

ALTER TABLE job_card_meeting_details
  ADD COLUMN detail_format smallint,
  ADD COLUMN occurrence text,
  ADD COLUMN typed_outcome text,
  ADD COLUMN not_held_reason text,
  ADD COLUMN other_explanation text,
  ADD COLUMN follow_up_intent text,
  ADD COLUMN requested_channel text,
  ADD COLUMN end_request_reason text,
  ADD COLUMN preferred_at timestamptz,
  ADD COLUMN customer_confirmed_at timestamptz,
  ADD COLUMN declaration_actor_id uuid,
  ADD COLUMN declaration_customer_id uuid,
  ADD COLUMN declaration_contact_id uuid,
  ADD COLUMN declaration_engagement_kind varchar(40),
  ADD COLUMN declaration_at timestamptz,
  ADD COLUMN confirmed_effect_version integer,
  ADD COLUMN confirmed_effect_policy_version smallint,
  ADD COLUMN confirmed_effect_signature text,
  ADD COLUMN open_submission_id uuid,
  ADD COLUMN current_proposal_activity_id uuid;

ALTER TABLE job_card_activity_logs
  ADD COLUMN meeting_proposal_submission_id uuid,
  ADD COLUMN meeting_proposal_previous_activity_id uuid,
  ADD COLUMN meeting_proposal_receipt_id uuid;

CREATE TABLE job_card_meeting_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  job_card_id uuid NOT NULL,
  submitted_by uuid NOT NULL,
  assigned_to_at_submit uuid NOT NULL,
  previous_version integer NOT NULL,
  submitted_version integer NOT NULL,
  submitted_at timestamptz NOT NULL,
  submit_actor_role text NOT NULL,
  submit_activity_id uuid NOT NULL,
  submit_intent_id uuid NOT NULL,
  submit_receipt_id uuid NOT NULL,
  snapshot_version smallint NOT NULL,
  source text NOT NULL,
  validation_policy_version smallint NOT NULL,
  validation_branch text NOT NULL,
  customer_id uuid NOT NULL,
  engagement_kind varchar(40) NOT NULL,
  planned_contact_id uuid,
  meeting_at timestamptz,
  legacy_next_follow_up_at timestamptz,
  legacy_outcome varchar(40),
  legacy_unsuccessful_reason_code text,
  meeting_summary text,
  met_contact_id uuid,
  met_contact_name text,
  met_contact_title text,
  occurrence text,
  typed_outcome text,
  not_held_reason text,
  other_explanation text,
  follow_up_intent text,
  requested_channel text,
  end_request_reason text,
  preferred_at timestamptz,
  customer_confirmed_at timestamptz,
  declaration_at timestamptz,
  declaration_actor_id uuid,
  declaration_customer_id uuid,
  declaration_contact_id uuid,
  declaration_engagement_kind varchar(40),
  confirmed_effect_version integer,
  confirmed_effect_policy_version smallint,
  confirmed_effect_signature text,
  confirmed_effect_canonical_input text,
  a_proposed_at timestamptz,
  a_proposed_type varchar(40),
  a_proposed_assignee_id uuid,
  a_instructions text,
  a_origin varchar(20),
  a_proposed_by uuid,
  sale_job_card_id uuid,
  sale_previous_version integer,
  sale_submitted_version integer,
  sale_submit_intent_id uuid,
  CONSTRAINT job_card_meeting_submissions_org_job_id_key UNIQUE (organization_id, job_card_id, id),
  CONSTRAINT job_card_meeting_submissions_org_job_version_key UNIQUE (organization_id, job_card_id, submitted_version),
  CONSTRAINT job_card_meeting_submissions_submit_activity_key UNIQUE (submit_activity_id),
  CONSTRAINT job_card_meeting_submissions_submit_intent_key UNIQUE (submit_intent_id),
  CONSTRAINT job_card_meeting_submissions_submit_receipt_key UNIQUE (submit_receipt_id),
  CONSTRAINT job_card_meeting_submissions_sale_submit_intent_key UNIQUE (sale_submit_intent_id),
  CONSTRAINT job_card_meeting_submissions_snapshot_version_check CHECK (snapshot_version = 1),
  CONSTRAINT job_card_meeting_submissions_version_check CHECK (previous_version >= 1 AND submitted_version = previous_version + 1),
  CONSTRAINT job_card_meeting_submissions_policy_version_check CHECK (validation_policy_version >= 1),
  CONSTRAINT job_card_meeting_submissions_actor_role_check CHECK (submit_actor_role IN ('ADMIN', 'MANAGER', 'STAFF')),
  CONSTRAINT job_card_meeting_submissions_source_check CHECK (source IN ('LEGACY', 'TYPED')),
  CONSTRAINT job_card_meeting_submissions_validation_branch_check CHECK (validation_branch IN ('LEGACY_WITH_TIME', 'LEGACY_JOB010_2A', 'TYPED_HELD', 'TYPED_NOT_HELD')),
  CONSTRAINT job_card_meeting_submissions_branch_source_check CHECK (
    (source = 'LEGACY' AND validation_branch IN ('LEGACY_WITH_TIME', 'LEGACY_JOB010_2A'))
    OR (source = 'TYPED' AND validation_branch IN ('TYPED_HELD', 'TYPED_NOT_HELD'))
  ),
  CONSTRAINT job_card_meeting_submissions_occurrence_check CHECK (occurrence IS NULL OR occurrence IN ('HELD', 'NOT_HELD')),
  CONSTRAINT job_card_meeting_submissions_typed_outcome_check CHECK (typed_outcome IS NULL OR typed_outcome IN ('INTERESTED', 'DECISION_PENDING', 'NOT_INTERESTED', 'NONCOMMERCIAL_COMPLETED', 'OTHER')),
  CONSTRAINT job_card_meeting_submissions_not_held_reason_check CHECK (not_held_reason IS NULL OR not_held_reason IN ('CONTACT_NOT_AVAILABLE', 'CONTACT_BUSY', 'CUSTOMER_UNREACHABLE', 'REQUESTED_LATER', 'OTHER')),
  CONSTRAINT job_card_meeting_submissions_legacy_outcome_check CHECK (legacy_outcome IS NULL OR legacy_outcome IN ('POSITIVE', 'FOLLOW_UP_REQUIRED', 'NO_DECISION', 'NOT_INTERESTED')),
  CONSTRAINT job_card_meeting_submissions_legacy_reason_check CHECK (legacy_unsuccessful_reason_code IS NULL OR legacy_unsuccessful_reason_code IN ('CONTACT_NOT_AVAILABLE', 'CONTACT_BUSY', 'CUSTOMER_UNREACHABLE', 'REQUESTED_LATER', 'OTHER')),
  CONSTRAINT job_card_meeting_submissions_follow_up_intent_check CHECK (follow_up_intent IS NULL OR follow_up_intent IN ('NO_ADDITIONAL_FOLLOW_UP', 'REQUEST_FOLLOW_UP', 'CONFIRM_ROUTINE_PLAN', 'REQUEST_ROUTINE_END')),
  CONSTRAINT job_card_meeting_submissions_requested_channel_check CHECK (requested_channel IS NULL OR requested_channel IN ('ON_SITE', 'PHONE')),
  CONSTRAINT job_card_meeting_submissions_engagement_kind_check CHECK (engagement_kind IN ('SALES_MEETING', 'CUSTOMER_VISIT', 'PRODUCT_DEMO', 'TRAINING', 'FOLLOW_UP', 'OTHER')),
  CONSTRAINT job_card_meeting_submissions_declaration_engagement_kind_check CHECK (declaration_engagement_kind IS NULL OR declaration_engagement_kind IN ('SALES_MEETING', 'CUSTOMER_VISIT', 'PRODUCT_DEMO', 'TRAINING', 'FOLLOW_UP', 'OTHER')),
  CONSTRAINT job_card_meeting_submissions_a_type_check CHECK (a_proposed_type IS NULL OR a_proposed_type IN ('PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING')),
  CONSTRAINT job_card_meeting_submissions_a_origin_check CHECK (a_origin IS NULL OR a_origin IN ('SYSTEM', 'STAFF_ADJUSTED')),
  CONSTRAINT job_card_meeting_submissions_typed_held_check CHECK ((validation_branch <> 'TYPED_HELD' OR (
    occurrence = 'HELD' AND meeting_at IS NOT NULL AND meeting_summary IS NOT NULL
    AND typed_outcome IS NOT NULL AND not_held_reason IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_typed_not_held_check CHECK ((validation_branch <> 'TYPED_NOT_HELD' OR (
    occurrence = 'NOT_HELD' AND not_held_reason IS NOT NULL AND meeting_summary IS NOT NULL
    AND meeting_at IS NULL AND met_contact_id IS NULL AND typed_outcome IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_typed_declaration_check CHECK ((source <> 'TYPED' OR (
    declaration_actor_id IS NOT NULL AND declaration_customer_id IS NOT NULL
    AND declaration_engagement_kind IS NOT NULL AND declaration_at IS NOT NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_other_explanation_check CHECK (
    CASE WHEN typed_outcome = 'OTHER' OR not_held_reason = 'OTHER' THEN other_explanation IS NOT NULL
         ELSE other_explanation IS NULL END),
  CONSTRAINT job_card_meeting_submissions_end_request_reason_check CHECK (
    CASE WHEN follow_up_intent = 'REQUEST_ROUTINE_END' THEN end_request_reason IS NOT NULL
         ELSE end_request_reason IS NULL END),
  CONSTRAINT job_card_meeting_submissions_legacy_with_time_check CHECK ((validation_branch <> 'LEGACY_WITH_TIME' OR (
    meeting_at IS NOT NULL AND legacy_outcome IS NOT NULL AND meeting_summary IS NOT NULL
    AND (legacy_outcome <> 'FOLLOW_UP_REQUIRED' OR legacy_unsuccessful_reason_code IS NOT NULL))) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_legacy_job010_check CHECK ((validation_branch <> 'LEGACY_JOB010_2A' OR (
    meeting_at IS NULL AND legacy_next_follow_up_at IS NULL AND legacy_outcome = 'FOLLOW_UP_REQUIRED'
    AND legacy_unsuccessful_reason_code IS NOT NULL AND meeting_summary IS NOT NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_legacy_null_check CHECK ((source <> 'LEGACY' OR (
    occurrence IS NULL AND typed_outcome IS NULL AND not_held_reason IS NULL AND other_explanation IS NULL
    AND follow_up_intent IS NULL AND requested_channel IS NULL AND end_request_reason IS NULL
    AND preferred_at IS NULL AND customer_confirmed_at IS NULL
    AND declaration_actor_id IS NULL AND declaration_customer_id IS NULL AND declaration_contact_id IS NULL
    AND declaration_engagement_kind IS NULL AND declaration_at IS NULL
    AND confirmed_effect_version IS NULL AND confirmed_effect_policy_version IS NULL
    AND confirmed_effect_signature IS NULL AND confirmed_effect_canonical_input IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submissions_legacy_follow_up_order_check CHECK (
    legacy_next_follow_up_at IS NULL OR (meeting_at IS NOT NULL AND legacy_next_follow_up_at > meeting_at)),
  CONSTRAINT job_card_meeting_submissions_met_contact_check CHECK (
    (met_contact_id IS NULL AND met_contact_name IS NULL AND met_contact_title IS NULL)
    OR (met_contact_id IS NOT NULL AND met_contact_name IS NOT NULL)),
  CONSTRAINT job_card_meeting_submissions_a_group_check CHECK (
    (a_proposed_at IS NULL AND a_proposed_type IS NULL AND a_proposed_assignee_id IS NULL
      AND a_instructions IS NULL AND a_origin IS NULL AND a_proposed_by IS NULL)
    OR (a_proposed_at IS NOT NULL AND a_proposed_type IS NOT NULL AND a_proposed_assignee_id IS NOT NULL
      AND a_instructions IS NOT NULL AND a_origin IS NOT NULL AND a_proposed_by IS NOT NULL)),
  CONSTRAINT job_card_meeting_submissions_confirmed_effect_check CHECK (
    (confirmed_effect_version IS NULL AND confirmed_effect_policy_version IS NULL
      AND confirmed_effect_signature IS NULL AND confirmed_effect_canonical_input IS NULL)
    OR (confirmed_effect_version IS NOT NULL AND confirmed_effect_policy_version IS NOT NULL
      AND confirmed_effect_signature IS NOT NULL AND confirmed_effect_canonical_input IS NOT NULL
      AND confirmed_effect_version >= 1 AND confirmed_effect_policy_version >= 1
      AND confirmed_effect_signature ~ '^[0-9a-f]{64}$'
      AND encode(sha256(convert_to(confirmed_effect_canonical_input, 'UTF8')), 'hex') = confirmed_effect_signature)),
  CONSTRAINT job_card_meeting_submissions_sale_group_check CHECK (
    (sale_job_card_id IS NULL AND sale_previous_version IS NULL AND sale_submitted_version IS NULL AND sale_submit_intent_id IS NULL)
    OR (sale_job_card_id IS NOT NULL AND sale_previous_version IS NOT NULL AND sale_submitted_version IS NOT NULL AND sale_submit_intent_id IS NOT NULL
      AND sale_previous_version >= 1 AND sale_submitted_version - sale_previous_version IN (0, 1)
      AND sale_job_card_id <> job_card_id)),
  CONSTRAINT job_card_meeting_submissions_meeting_summary_check CHECK (
    meeting_summary IS NULL OR (char_length(meeting_summary) BETWEEN 1 AND 4000 AND meeting_summary ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_other_explanation_text_check CHECK (
    other_explanation IS NULL OR (char_length(other_explanation) BETWEEN 1 AND 4000 AND other_explanation ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_end_request_reason_text_check CHECK (
    end_request_reason IS NULL OR (char_length(end_request_reason) BETWEEN 1 AND 4000 AND end_request_reason ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_a_instructions_check CHECK (
    a_instructions IS NULL OR (char_length(a_instructions) BETWEEN 1 AND 4000 AND a_instructions ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_met_contact_name_check CHECK (
    met_contact_name IS NULL OR (char_length(met_contact_name) BETWEEN 1 AND 4000 AND met_contact_name ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_met_contact_title_check CHECK (
    met_contact_title IS NULL OR (char_length(met_contact_title) BETWEEN 1 AND 4000 AND met_contact_title ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submissions_org_job_fk FOREIGN KEY (organization_id, job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_detail_fk FOREIGN KEY (job_card_id) REFERENCES job_card_meeting_details (job_card_id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_submitted_by_fk FOREIGN KEY (organization_id, submitted_by) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_assigned_to_fk FOREIGN KEY (organization_id, assigned_to_at_submit) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_declaration_actor_fk FOREIGN KEY (organization_id, declaration_actor_id) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_a_assignee_fk FOREIGN KEY (organization_id, a_proposed_assignee_id) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_a_proposed_by_fk FOREIGN KEY (organization_id, a_proposed_by) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_customer_fk FOREIGN KEY (organization_id, customer_id) REFERENCES customers (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_declaration_customer_fk FOREIGN KEY (organization_id, declaration_customer_id) REFERENCES customers (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_planned_contact_fk FOREIGN KEY (organization_id, planned_contact_id) REFERENCES contacts (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_met_contact_fk FOREIGN KEY (organization_id, met_contact_id) REFERENCES contacts (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_declaration_contact_fk FOREIGN KEY (organization_id, declaration_contact_id) REFERENCES contacts (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_submit_activity_fk FOREIGN KEY (organization_id, job_card_id, submit_activity_id) REFERENCES job_card_activity_logs (organization_id, job_card_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_submit_intent_fk FOREIGN KEY (submit_intent_id) REFERENCES job_card_lifecycle_intents (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_sale_submit_intent_fk FOREIGN KEY (sale_submit_intent_id) REFERENCES job_card_lifecycle_intents (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_submit_receipt_fk FOREIGN KEY (submit_receipt_id) REFERENCES processed_actions (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submissions_sale_card_fk FOREIGN KEY (organization_id, sale_job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX job_card_meeting_submissions_sale_card_idx
  ON job_card_meeting_submissions (organization_id, sale_job_card_id)
  WHERE sale_job_card_id IS NOT NULL;

CREATE TABLE job_card_meeting_submission_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  job_card_id uuid NOT NULL,
  submission_id uuid NOT NULL,
  resolved_by uuid NOT NULL,
  resolution_version smallint NOT NULL,
  resolution_kind text NOT NULL,
  resolved_at timestamptz NOT NULL,
  resolver_role text NOT NULL,
  previous_version integer NOT NULL,
  resolved_version integer NOT NULL,
  proposal_tip_activity_id uuid NOT NULL,
  resolution_activity_id uuid NOT NULL,
  resolution_receipt_id uuid NOT NULL,
  resolution_intent_id uuid,
  reason text,
  invalidation_reason_code text,
  revision_correction_due_at timestamptz,
  decision_kind text,
  b_proposed_at timestamptz,
  b_proposed_type varchar(40),
  b_proposed_assignee_id uuid,
  b_instructions text,
  b_origin varchar(20),
  b_proposed_by uuid,
  proposal_change_evidence jsonb,
  proposal_preserved boolean,
  preapproval_operational_change boolean,
  manager_adjusted boolean,
  system_rescheduled boolean,
  c_scheduled_at timestamptz,
  c_scheduled_ends_at timestamptz,
  c_type varchar(40),
  c_assignee_id uuid,
  c_instructions text,
  c_priority varchar(20),
  c_due_date date,
  follow_up_job_card_id uuid,
  sale_job_card_id uuid,
  sale_previous_version integer,
  sale_resolved_version integer,
  sale_resolution_intent_id uuid,
  sale_delivery_job_card_id uuid,
  CONSTRAINT job_card_meeting_submission_resolutions_submission_key UNIQUE (submission_id),
  CONSTRAINT job_card_meeting_submission_resolutions_activity_key UNIQUE (resolution_activity_id),
  CONSTRAINT job_card_meeting_submission_resolutions_receipt_key UNIQUE (resolution_receipt_id),
  CONSTRAINT job_card_meeting_submission_resolutions_intent_key UNIQUE (resolution_intent_id),
  CONSTRAINT job_card_meeting_submission_resolutions_sale_intent_key UNIQUE (sale_resolution_intent_id),
  CONSTRAINT job_card_meeting_submission_resolutions_version_check CHECK (resolution_version = 1),
  CONSTRAINT job_card_meeting_submission_resolutions_visit_version_check CHECK (previous_version >= 1 AND resolved_version = previous_version + 1),
  CONSTRAINT job_card_meeting_submission_resolutions_role_check CHECK (resolver_role IN ('ADMIN', 'MANAGER', 'STAFF')),
  CONSTRAINT job_card_meeting_submission_resolutions_kind_check CHECK (resolution_kind IN ('APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL', 'INVALIDATE')),
  CONSTRAINT job_card_meeting_submission_resolutions_decision_check CHECK (decision_kind IS NULL OR decision_kind IN ('LEGACY_APPROVAL', 'ROUTINE_CONTINUE', 'ROUTINE_CONTINUE_RESCHEDULED', 'NON_ROUTINE_NO_FOLLOW_UP', 'ROUTINE_END_ACCEPTED', 'ROUTINE_END_REJECTED')),
  CONSTRAINT job_card_meeting_submission_resolutions_invalidation_check CHECK (invalidation_reason_code IS NULL OR invalidation_reason_code IN ('DUPLICATE', 'WRONG_CUSTOMER', 'CREATED_BY_MISTAKE', 'TRAINING_OR_TEST_RECORD', 'OTHER')),
  CONSTRAINT job_card_meeting_submission_resolutions_b_type_check CHECK (b_proposed_type IS NULL OR b_proposed_type IN ('PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING')),
  CONSTRAINT job_card_meeting_submission_resolutions_b_origin_check CHECK (b_origin IS NULL OR b_origin IN ('SYSTEM', 'STAFF_ADJUSTED')),
  CONSTRAINT job_card_meeting_submission_resolutions_c_type_check CHECK (c_type IS NULL OR c_type IN ('SALES_MEETING', 'GENERAL_TASK')),
  CONSTRAINT job_card_meeting_submission_resolutions_c_priority_check CHECK (c_priority IS NULL OR c_priority IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT job_card_meeting_submission_resolutions_approve_check CHECK ((resolution_kind <> 'APPROVE' OR (
    decision_kind IS NOT NULL AND proposal_change_evidence IS NOT NULL
    AND jsonb_typeof(proposal_change_evidence) = 'array'
    AND proposal_preserved IS NOT NULL AND preapproval_operational_change IS NOT NULL
    AND manager_adjusted IS NOT NULL AND system_rescheduled IS NOT NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_non_approve_check CHECK ((resolution_kind = 'APPROVE' OR (
    decision_kind IS NULL
    AND b_proposed_at IS NULL AND b_proposed_type IS NULL AND b_proposed_assignee_id IS NULL
    AND b_instructions IS NULL AND b_origin IS NULL AND b_proposed_by IS NULL
    AND c_scheduled_at IS NULL AND c_scheduled_ends_at IS NULL AND c_type IS NULL
    AND c_assignee_id IS NULL AND c_instructions IS NULL AND c_priority IS NULL
    AND c_due_date IS NULL AND follow_up_job_card_id IS NULL
    AND proposal_change_evidence IS NULL
    AND proposal_preserved IS NULL AND preapproval_operational_change IS NULL
    AND manager_adjusted IS NULL AND system_rescheduled IS NULL
    AND sale_delivery_job_card_id IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_correction_due_check CHECK ((revision_correction_due_at IS NULL OR resolution_kind = 'REQUEST_REVISION') IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_reason_required_check CHECK ((resolution_kind NOT IN ('REQUEST_REVISION', 'CANCEL') OR reason IS NOT NULL) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_invalidation_coupling_check CHECK ((resolution_kind = 'INVALIDATE') = (invalidation_reason_code IS NOT NULL)),
  CONSTRAINT job_card_meeting_submission_resolutions_invalidate_check CHECK ((resolution_kind <> 'INVALIDATE' OR (
    resolver_role = 'ADMIN' AND resolution_intent_id IS NULL
    AND sale_job_card_id IS NULL AND sale_previous_version IS NULL
    AND sale_resolved_version IS NULL AND sale_resolution_intent_id IS NULL
    AND (invalidation_reason_code <> 'OTHER' OR reason IS NOT NULL))) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_intent_required_check CHECK ((resolution_kind = 'INVALIDATE' OR resolution_intent_id IS NOT NULL) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_cancel_sale_check CHECK ((resolution_kind <> 'CANCEL' OR (
    sale_job_card_id IS NULL AND sale_previous_version IS NULL
    AND sale_resolved_version IS NULL AND sale_resolution_intent_id IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_b_group_check CHECK (
    (b_proposed_at IS NULL AND b_proposed_type IS NULL AND b_proposed_assignee_id IS NULL
      AND b_instructions IS NULL AND b_origin IS NULL AND b_proposed_by IS NULL)
    OR (b_proposed_at IS NOT NULL AND b_proposed_type IS NOT NULL AND b_proposed_assignee_id IS NOT NULL
      AND b_instructions IS NOT NULL AND b_origin IS NOT NULL AND b_proposed_by IS NOT NULL)),
  CONSTRAINT job_card_meeting_submission_resolutions_c_group_check CHECK (
    (c_scheduled_at IS NULL AND c_scheduled_ends_at IS NULL AND c_type IS NULL
      AND c_assignee_id IS NULL AND c_instructions IS NULL AND c_priority IS NULL
      AND c_due_date IS NULL AND follow_up_job_card_id IS NULL)
    OR (c_scheduled_at IS NOT NULL AND c_type IS NOT NULL AND c_assignee_id IS NOT NULL
      AND c_instructions IS NOT NULL AND c_priority IS NOT NULL AND follow_up_job_card_id IS NOT NULL
      AND ((c_type = 'SALES_MEETING' AND c_scheduled_ends_at IS NOT NULL
            AND c_scheduled_ends_at > c_scheduled_at AND c_due_date IS NULL)
        OR (c_type = 'GENERAL_TASK' AND c_scheduled_ends_at IS NULL)))),
  CONSTRAINT job_card_meeting_submission_resolutions_decision_c_check CHECK (
    (decision_kind IS NULL OR decision_kind NOT IN ('ROUTINE_CONTINUE', 'ROUTINE_CONTINUE_RESCHEDULED', 'ROUTINE_END_REJECTED')
      OR (c_scheduled_at IS NOT NULL AND c_type IS NOT NULL AND c_assignee_id IS NOT NULL
        AND c_instructions IS NOT NULL AND c_priority IS NOT NULL AND follow_up_job_card_id IS NOT NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_decision_no_c_check CHECK (
    (decision_kind IS NULL OR decision_kind NOT IN ('NON_ROUTINE_NO_FOLLOW_UP', 'ROUTINE_END_ACCEPTED')
      OR (c_scheduled_at IS NULL AND c_scheduled_ends_at IS NULL AND c_type IS NULL
        AND c_assignee_id IS NULL AND c_instructions IS NULL AND c_priority IS NULL
        AND c_due_date IS NULL AND follow_up_job_card_id IS NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_distinct_children_check CHECK (
    follow_up_job_card_id IS NULL OR sale_delivery_job_card_id IS NULL
    OR follow_up_job_card_id <> sale_delivery_job_card_id),
  CONSTRAINT job_card_meeting_submission_resolutions_delivery_sale_check CHECK (
    (sale_delivery_job_card_id IS NULL OR (sale_job_card_id IS NOT NULL AND sale_previous_version IS NOT NULL
      AND sale_resolved_version IS NOT NULL AND sale_resolution_intent_id IS NOT NULL)) IS TRUE),
  CONSTRAINT job_card_meeting_submission_resolutions_sale_group_check CHECK (
    (sale_job_card_id IS NULL AND sale_previous_version IS NULL AND sale_resolved_version IS NULL AND sale_resolution_intent_id IS NULL)
    OR (sale_job_card_id IS NOT NULL AND sale_previous_version IS NOT NULL AND sale_resolved_version IS NOT NULL AND sale_resolution_intent_id IS NOT NULL
      AND sale_previous_version >= 1 AND sale_resolved_version - sale_previous_version IN (0, 1)
      AND sale_job_card_id <> job_card_id)),
  CONSTRAINT job_card_meeting_submission_resolutions_reason_check CHECK (
    reason IS NULL OR (char_length(reason) BETWEEN 1 AND 4000 AND reason ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submission_resolutions_b_instructions_check CHECK (
    b_instructions IS NULL OR (char_length(b_instructions) BETWEEN 1 AND 4000 AND b_instructions ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submission_resolutions_c_instructions_check CHECK (
    c_instructions IS NULL OR (char_length(c_instructions) BETWEEN 1 AND 4000 AND c_instructions ~ '[^[:space:]]')),
  CONSTRAINT job_card_meeting_submission_resolutions_submission_fk FOREIGN KEY (organization_id, job_card_id, submission_id) REFERENCES job_card_meeting_submissions (organization_id, job_card_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_org_job_fk FOREIGN KEY (organization_id, job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_resolved_by_fk FOREIGN KEY (organization_id, resolved_by) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_b_assignee_fk FOREIGN KEY (organization_id, b_proposed_assignee_id) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_b_proposed_by_fk FOREIGN KEY (organization_id, b_proposed_by) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_c_assignee_fk FOREIGN KEY (organization_id, c_assignee_id) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_proposal_tip_fk FOREIGN KEY (organization_id, job_card_id, proposal_tip_activity_id) REFERENCES job_card_activity_logs (organization_id, job_card_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_activity_fk FOREIGN KEY (organization_id, job_card_id, resolution_activity_id) REFERENCES job_card_activity_logs (organization_id, job_card_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_receipt_fk FOREIGN KEY (resolution_receipt_id) REFERENCES processed_actions (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_intent_fk FOREIGN KEY (resolution_intent_id) REFERENCES job_card_lifecycle_intents (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_sale_intent_fk FOREIGN KEY (sale_resolution_intent_id) REFERENCES job_card_lifecycle_intents (id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_sale_card_fk FOREIGN KEY (organization_id, sale_job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_follow_up_card_fk FOREIGN KEY (organization_id, follow_up_job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT job_card_meeting_submission_resolutions_delivery_card_fk FOREIGN KEY (organization_id, sale_delivery_job_card_id) REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX job_card_meeting_submission_resolutions_sale_card_idx
  ON job_card_meeting_submission_resolutions (organization_id, sale_job_card_id)
  WHERE sale_job_card_id IS NOT NULL;
CREATE INDEX job_card_meeting_submission_resolutions_follow_up_card_idx
  ON job_card_meeting_submission_resolutions (organization_id, follow_up_job_card_id)
  WHERE follow_up_job_card_id IS NOT NULL;
CREATE INDEX job_card_meeting_submission_resolutions_delivery_card_idx
  ON job_card_meeting_submission_resolutions (organization_id, sale_delivery_job_card_id)
  WHERE sale_delivery_job_card_id IS NOT NULL;
-- Frozen-tip lookup for the evidence write guard and the activity FK check.
CREATE INDEX job_card_meeting_submission_resolutions_tip_activity_idx
  ON job_card_meeting_submission_resolutions (organization_id, job_card_id, proposal_tip_activity_id);

ALTER TABLE job_card_activity_logs
  ADD CONSTRAINT job_card_activity_logs_eng_proposal_group_check CHECK (
    (meeting_proposal_submission_id IS NULL AND meeting_proposal_previous_activity_id IS NULL AND meeting_proposal_receipt_id IS NULL)
    OR (meeting_proposal_submission_id IS NOT NULL AND meeting_proposal_previous_activity_id IS NOT NULL AND meeting_proposal_receipt_id IS NOT NULL)),
  ADD CONSTRAINT job_card_activity_logs_eng_proposal_submission_fk FOREIGN KEY (organization_id, job_card_id, meeting_proposal_submission_id) REFERENCES job_card_meeting_submissions (organization_id, job_card_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_activity_logs_eng_proposal_previous_activity_fk FOREIGN KEY (organization_id, job_card_id, meeting_proposal_previous_activity_id) REFERENCES job_card_activity_logs (organization_id, job_card_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_activity_logs_eng_proposal_receipt_fk FOREIGN KEY (meeting_proposal_receipt_id) REFERENCES processed_actions (id) ON DELETE RESTRICT;

CREATE INDEX job_card_activity_logs_eng_proposal_submission_idx
  ON job_card_activity_logs (organization_id, job_card_id, meeting_proposal_submission_id)
  WHERE meeting_proposal_submission_id IS NOT NULL;
CREATE INDEX job_card_activity_logs_eng_proposal_previous_idx
  ON job_card_activity_logs (organization_id, job_card_id, meeting_proposal_previous_activity_id)
  WHERE meeting_proposal_previous_activity_id IS NOT NULL;
CREATE INDEX job_card_activity_logs_eng_proposal_receipt_idx
  ON job_card_activity_logs (meeting_proposal_receipt_id)
  WHERE meeting_proposal_receipt_id IS NOT NULL;

ALTER TABLE job_card_meeting_details
  ADD CONSTRAINT job_card_meeting_details_eng_format_check CHECK (detail_format IS NULL OR detail_format = 1),
  ADD CONSTRAINT job_card_meeting_details_eng_format_null_check CHECK ((detail_format IS NOT NULL OR (
    occurrence IS NULL AND typed_outcome IS NULL AND not_held_reason IS NULL AND other_explanation IS NULL
    AND follow_up_intent IS NULL AND requested_channel IS NULL AND end_request_reason IS NULL
    AND preferred_at IS NULL AND customer_confirmed_at IS NULL
    AND declaration_actor_id IS NULL AND declaration_customer_id IS NULL AND declaration_contact_id IS NULL
    AND declaration_engagement_kind IS NULL AND declaration_at IS NULL
    AND confirmed_effect_version IS NULL AND confirmed_effect_policy_version IS NULL
    AND confirmed_effect_signature IS NULL)) IS TRUE),
  ADD CONSTRAINT job_card_meeting_details_eng_format_declaration_check CHECK ((detail_format IS DISTINCT FROM 1 OR (
    declaration_actor_id IS NOT NULL AND declaration_customer_id IS NOT NULL
    AND declaration_engagement_kind IS NOT NULL AND declaration_at IS NOT NULL)) IS TRUE),
  ADD CONSTRAINT job_card_meeting_details_eng_occurrence_check CHECK (occurrence IS NULL OR occurrence IN ('HELD', 'NOT_HELD')),
  ADD CONSTRAINT job_card_meeting_details_eng_typed_outcome_check CHECK (typed_outcome IS NULL OR typed_outcome IN ('INTERESTED', 'DECISION_PENDING', 'NOT_INTERESTED', 'NONCOMMERCIAL_COMPLETED', 'OTHER')),
  ADD CONSTRAINT job_card_meeting_details_eng_not_held_reason_check CHECK (not_held_reason IS NULL OR not_held_reason IN ('CONTACT_NOT_AVAILABLE', 'CONTACT_BUSY', 'CUSTOMER_UNREACHABLE', 'REQUESTED_LATER', 'OTHER')),
  ADD CONSTRAINT job_card_meeting_details_eng_follow_up_intent_check CHECK (follow_up_intent IS NULL OR follow_up_intent IN ('NO_ADDITIONAL_FOLLOW_UP', 'REQUEST_FOLLOW_UP', 'CONFIRM_ROUTINE_PLAN', 'REQUEST_ROUTINE_END')),
  ADD CONSTRAINT job_card_meeting_details_eng_requested_channel_check CHECK (requested_channel IS NULL OR requested_channel IN ('ON_SITE', 'PHONE')),
  ADD CONSTRAINT job_card_meeting_details_eng_declaration_engagement_kind_check CHECK (declaration_engagement_kind IS NULL OR declaration_engagement_kind IN ('SALES_MEETING', 'CUSTOMER_VISIT', 'PRODUCT_DEMO', 'TRAINING', 'FOLLOW_UP', 'OTHER')),
  ADD CONSTRAINT job_card_meeting_details_eng_not_held_fields_check CHECK ((occurrence IS DISTINCT FROM 'NOT_HELD' OR (
    meeting_at IS NULL AND met_contact_id IS NULL AND typed_outcome IS NULL AND next_follow_up_at IS NULL)) IS TRUE),
  ADD CONSTRAINT job_card_meeting_details_eng_held_reason_check CHECK ((occurrence IS DISTINCT FROM 'HELD' OR not_held_reason IS NULL) IS TRUE),
  ADD CONSTRAINT job_card_meeting_details_eng_other_explanation_check CHECK ((other_explanation IS NULL OR typed_outcome = 'OTHER' OR not_held_reason = 'OTHER') IS TRUE),
  ADD CONSTRAINT job_card_meeting_details_eng_other_explanation_text_check CHECK (
    other_explanation IS NULL OR (char_length(other_explanation) BETWEEN 1 AND 4000 AND other_explanation ~ '[^[:space:]]')),
  ADD CONSTRAINT job_card_meeting_details_eng_end_request_reason_text_check CHECK (
    end_request_reason IS NULL OR (char_length(end_request_reason) BETWEEN 1 AND 4000 AND end_request_reason ~ '[^[:space:]]')),
  ADD CONSTRAINT job_card_meeting_details_eng_confirmed_effect_check CHECK (
    (confirmed_effect_version IS NULL AND confirmed_effect_policy_version IS NULL AND confirmed_effect_signature IS NULL)
    OR (confirmed_effect_version IS NOT NULL AND confirmed_effect_policy_version IS NOT NULL
      AND confirmed_effect_signature IS NOT NULL AND confirmed_effect_version >= 1
      AND confirmed_effect_policy_version >= 1 AND confirmed_effect_signature ~ '^[0-9a-f]{64}$')),
  ADD CONSTRAINT job_card_meeting_details_eng_declaration_actor_fk FOREIGN KEY (organization_id, declaration_actor_id) REFERENCES users (organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_meeting_details_eng_declaration_customer_fk FOREIGN KEY (organization_id, declaration_customer_id) REFERENCES customers (organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_meeting_details_eng_declaration_contact_fk FOREIGN KEY (organization_id, declaration_contact_id) REFERENCES contacts (organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_meeting_details_eng_current_proposal_activity_fk FOREIGN KEY (organization_id, job_card_id, current_proposal_activity_id) REFERENCES job_card_activity_logs (organization_id, job_card_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_card_meeting_details_eng_open_submission_fk FOREIGN KEY (organization_id, job_card_id, open_submission_id) REFERENCES job_card_meeting_submissions (organization_id, job_card_id, id) ON DELETE RESTRICT;

-- Bind routines to the installation schema, including isolated schema rehearsals.
DO $install$
DECLARE
  ns text := current_schema();
  guard_ns text := CASE WHEN current_schema()='public' THEN 'servora_guard' ELSE current_schema() END;
BEGIN
  EXECUTE format($ddl$
CREATE FUNCTION %1$I.eng_history_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  changed integer;
BEGIN
  IF TG_TABLE_NAME='job_card_meeting_submissions' AND TG_OP='INSERT' THEN
    UPDATE %2$I.job_card_meeting_details
      SET open_submission_id=NEW.id, current_proposal_activity_id=NEW.submit_activity_id
      WHERE organization_id=NEW.organization_id AND job_card_id=NEW.job_card_id
        AND open_submission_id IS NULL;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed=0 THEN RAISE EXCEPTION 'ENG_OPEN_SUBMISSION_CONFLICT' USING ERRCODE='23505'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='job_card_meeting_submissions' AND TG_OP='DELETE' THEN
    UPDATE %2$I.job_card_meeting_details
      SET open_submission_id=NULL, current_proposal_activity_id=NULL
      WHERE organization_id=OLD.organization_id AND job_card_id=OLD.job_card_id
        AND open_submission_id=OLD.id;
    RETURN OLD;
  ELSIF TG_TABLE_NAME='job_card_meeting_submission_resolutions' AND TG_OP='INSERT' THEN
    UPDATE %2$I.job_card_meeting_details
      SET open_submission_id=NULL, current_proposal_activity_id=NULL
      WHERE organization_id=NEW.organization_id AND job_card_id=NEW.job_card_id
        AND open_submission_id=NEW.submission_id
        AND current_proposal_activity_id=NEW.proposal_tip_activity_id;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed=0 THEN RAISE EXCEPTION 'ENG_RESOLUTION_TARGET_MISMATCH' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='job_card_activity_logs' AND TG_OP='INSERT' THEN
    UPDATE %2$I.job_card_meeting_details
      SET current_proposal_activity_id=NEW.id
      WHERE organization_id=NEW.organization_id AND job_card_id=NEW.job_card_id
        AND open_submission_id=NEW.meeting_proposal_submission_id
        AND current_proposal_activity_id=NEW.meeting_proposal_previous_activity_id;
    GET DIAGNOSTICS changed = ROW_COUNT;
    IF changed=0 THEN RAISE EXCEPTION 'ENG_PROPOSAL_TIP_MISMATCH' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='job_card_activity_logs' AND TG_OP='UPDATE' THEN
    IF NEW.meeting_proposal_submission_id IS DISTINCT FROM OLD.meeting_proposal_submission_id
      OR NEW.meeting_proposal_previous_activity_id IS DISTINCT FROM OLD.meeting_proposal_previous_activity_id
      OR NEW.meeting_proposal_receipt_id IS DISTINCT FROM OLD.meeting_proposal_receipt_id THEN
      RAISE EXCEPTION 'ENG_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    -- Every lookup uses a UNIQUE key or an (organization_id, job_card_id, ...) index.
    IF NEW IS DISTINCT FROM OLD AND (
      EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submissions s WHERE s.submit_activity_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submission_resolutions r WHERE r.resolution_activity_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submission_resolutions r
        WHERE r.organization_id=OLD.organization_id AND r.job_card_id=OLD.job_card_id
          AND r.proposal_tip_activity_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_meeting_details d
        WHERE d.organization_id=OLD.organization_id AND d.job_card_id=OLD.job_card_id
          AND d.current_proposal_activity_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_activity_logs a
        WHERE a.organization_id=OLD.organization_id AND a.job_card_id=OLD.job_card_id
          AND a.meeting_proposal_previous_activity_id=OLD.id)
    ) THEN RAISE EXCEPTION 'ENG_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='job_card_lifecycle_intents' AND TG_OP='UPDATE' THEN
    IF NEW IS DISTINCT FROM OLD AND (
      EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submissions s
        WHERE s.submit_intent_id=OLD.id OR s.sale_submit_intent_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submission_resolutions r
        WHERE r.resolution_intent_id=OLD.id OR r.sale_resolution_intent_id=OLD.id)
    ) THEN RAISE EXCEPTION 'ENG_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME='processed_actions' AND TG_OP='UPDATE' THEN
    IF NEW IS DISTINCT FROM OLD AND (
      EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submissions s WHERE s.submit_receipt_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submission_resolutions r WHERE r.resolution_receipt_id=OLD.id)
      OR EXISTS (SELECT 1 FROM %2$I.job_card_activity_logs a WHERE a.meeting_proposal_receipt_id=OLD.id)
    ) THEN RAISE EXCEPTION 'ENG_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  -- Fail closed: a BEFORE trigger returning NULL would silently skip the row.
  RAISE EXCEPTION 'ENG_UNEXPECTED_TRIGGER' USING ERRCODE='23514';
END $guard$;

CREATE FUNCTION %1$I.eng_history_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $guard$
DECLARE
  open_id uuid;
  tip_id uuid;
BEGIN
  IF TG_TABLE_NAME='job_card_meeting_submission_resolutions' AND TG_OP='DELETE' THEN
    IF EXISTS (SELECT 1 FROM %2$I.job_card_meeting_submissions s WHERE s.id=OLD.submission_id) THEN
      RAISE EXCEPTION 'ENG_RESOLUTION_DELETE_REQUIRES_SUBMISSION' USING ERRCODE='23514';
    END IF;
    RETURN NULL;
  ELSIF TG_TABLE_NAME='job_card_meeting_details' THEN
    SELECT d.open_submission_id, d.current_proposal_activity_id INTO open_id, tip_id
      FROM %2$I.job_card_meeting_details d
      WHERE d.organization_id=NEW.organization_id AND d.job_card_id=NEW.job_card_id;
    IF FOUND AND ((open_id IS NULL) <> (tip_id IS NULL)) THEN
      RAISE EXCEPTION 'ENG_SLOT_PAIR_INVALID' USING ERRCODE='23514';
    END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'ENG_UNEXPECTED_TRIGGER' USING ERRCODE='23514';
END $guard$;
$ddl$,guard_ns,ns);

  EXECUTE format('REVOKE ALL ON FUNCTION %I.eng_history_write() FROM PUBLIC',guard_ns);
  EXECUTE format('REVOKE ALL ON FUNCTION %I.eng_history_commit() FROM PUBLIC',guard_ns);

  EXECUTE format('CREATE TRIGGER eng_write_after AFTER INSERT ON %I.job_card_meeting_submissions FOR EACH ROW EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_before BEFORE DELETE ON %I.job_card_meeting_submissions FOR EACH ROW EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_after AFTER INSERT ON %I.job_card_meeting_submission_resolutions FOR EACH ROW EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE CONSTRAINT TRIGGER eng_commit AFTER DELETE ON %I.job_card_meeting_submission_resolutions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION %I.eng_history_commit()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_after AFTER INSERT ON %I.job_card_activity_logs FOR EACH ROW WHEN (NEW.meeting_proposal_submission_id IS NOT NULL) EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_before BEFORE UPDATE ON %I.job_card_activity_logs FOR EACH ROW EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_before BEFORE UPDATE ON %I.job_card_lifecycle_intents FOR EACH ROW WHEN (OLD.state <> ''PENDING'') EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE TRIGGER eng_write_before BEFORE UPDATE ON %I.processed_actions FOR EACH ROW WHEN (OLD.status <> ''processing'') EXECUTE FUNCTION %I.eng_history_write()',ns,guard_ns);
  EXECUTE format('CREATE CONSTRAINT TRIGGER eng_commit AFTER INSERT OR UPDATE ON %I.job_card_meeting_details DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION %I.eng_history_commit()',ns,guard_ns);
END $install$;
