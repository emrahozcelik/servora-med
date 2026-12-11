-- PM past-meeting recovery (PR-1, schema-first):
-- docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §3.
--
-- Additive only: no DML, no backfill, no triggers. Every existing row
-- satisfies both the widened CHECKs and the new NULL-safe CHECKs.
-- Prior-definition guards fail closed if any pre-existing table, column, or
-- constraint definition differs from the reviewed 065/071/072/077 baseline.

DO $$
BEGIN
  IF to_regclass('job_cards') IS NULL
     OR to_regclass('job_card_change_requests') IS NULL
     OR to_regclass('job_card_activity_logs') IS NULL
     OR to_regclass('job_card_lifecycle_intents') IS NULL THEN
    RAISE EXCEPTION 'Required job_cards, job_card_change_requests, job_card_activity_logs, and job_card_lifecycle_intents tables must exist before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_cards'
       AND column_name = 'started_at'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_cards'
       AND column_name = 'type'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_cards'
       AND column_name = 'status'
  ) THEN
    RAISE EXCEPTION 'job_cards must carry type, status, and started_at columns before 082';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_cards'
       AND column_name = 'retrospective_recorded_at'
  ) THEN
    RAISE EXCEPTION 'job_cards.retrospective_recorded_at must not already exist before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_card_change_requests'
       AND column_name = 'resolution'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_card_change_requests'
       AND column_name = 'resolved_at'
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests must carry resolution and resolved_at columns before 082';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_card_change_requests'
       AND column_name = 'reported_meeting_at'
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests.reported_meeting_at must not already exist before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_cards'::regclass
       AND conname = 'job_cards_started_status_timestamp_check'
       AND pg_get_constraintdef(oid) = $def_started$CHECK ((((status)::text <> ALL ((ARRAY['IN_PROGRESS'::character varying, 'WAITING_APPROVAL'::character varying, 'REVISION_REQUESTED'::character varying, 'COMPLETED'::character varying])::text[])) OR (started_at IS NOT NULL) OR ((type)::text = 'SALE'::text)))$def_started$
  ) THEN
    RAISE EXCEPTION 'job_cards_started_status_timestamp_check must match the exact 072 definition before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_change_requests'::regclass
       AND conname = 'job_card_change_requests_resolution_check'
       AND pg_get_constraintdef(oid) = $def_resolution$CHECK (((resolution IS NULL) OR ((resolution)::text = ANY ((ARRAY['CANCELLED'::character varying, 'CORRECTED'::character varying, 'RESCHEDULED'::character varying, 'LINKED_JOB_CREATED'::character varying, 'REJECTED'::character varying, 'SUPERSEDED'::character varying, 'ACKNOWLEDGED_ONLY'::character varying])::text[]))))$def_resolution$
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests_resolution_check must match the exact 077 definition before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_change_requests'::regclass
       AND conname = 'job_card_change_requests_closure_check'
       AND pg_get_constraintdef(oid) = $def_closure$CHECK (((((state)::text = 'OPEN'::text) AND (resolution IS NULL) AND (resolved_at IS NULL) AND (resolved_by IS NULL) AND (resolution_note IS NULL) AND (linked_job_card_id IS NULL)) OR (((state)::text = 'CLOSED'::text) AND (resolution IS NOT NULL) AND (resolved_at IS NOT NULL) AND (((resolution)::text <> ALL ((ARRAY['REJECTED'::character varying, 'ACKNOWLEDGED_ONLY'::character varying])::text[])) OR (resolution_note IS NOT NULL)) AND ((linked_job_card_id IS NULL) OR (((resolution)::text = 'LINKED_JOB_CREATED'::text) AND (linked_job_card_id <> job_card_id))))))$def_closure$
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests_closure_check must match the exact 077 definition before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_activity_logs'::regclass
       AND conname = 'job_card_activity_logs_event_type_check'
       AND pg_get_constraintdef(oid) = $def_activity$CHECK (((event_type)::text = ANY ((ARRAY['WEEKLY_REPORT_REMOVED'::character varying, 'JOB_CREATED'::character varying, 'JOB_ASSIGNED'::character varying, 'JOB_PLANNED'::character varying, 'JOB_ACCEPTED'::character varying, 'JOB_STARTED'::character varying, 'JOB_SUBMITTED_FOR_APPROVAL'::character varying, 'JOB_APPROVED'::character varying, 'JOB_REVISION_REQUESTED'::character varying, 'JOB_RESUMED'::character varying, 'JOB_CANCELLED'::character varying, 'JOB_INVALIDATED'::character varying, 'JOB_FIELDS_UPDATED'::character varying, 'DELIVERY_ITEM_ADDED'::character varying, 'DELIVERY_ITEM_UPDATED'::character varying, 'DELIVERY_ITEM_REMOVED'::character varying, 'NOTE_ADDED'::character varying, 'MEETING_DETAILS_UPDATED'::character varying, 'JOB_APPROVAL_WITHDRAWN'::character varying, 'JOB_SUBMISSION_REMINDER_SENT'::character varying, 'JOB_SUBMISSION_AUTO_REMINDER_SENT'::character varying, 'JOB_SUBMISSION_AUTO_ESCALATION_SENT'::character varying, 'SALE_FROM_VISIT_CREATED'::character varying, 'SALE_DETAILS_UPDATED'::character varying, 'SALE_ITEM_ADDED'::character varying, 'SALE_ITEM_UPDATED'::character varying, 'SALE_ITEM_REMOVED'::character varying, 'JOB_EARLY_START_AUTHORIZED'::character varying, 'JOB_CHANGE_REQUESTED'::character varying, 'JOB_CHANGE_REQUEST_RESOLVED'::character varying, 'JOB_ASSIGNMENT_OFFER_OPENED'::character varying, 'JOB_ASSIGNMENT_REMINDER_SENT'::character varying, 'JOB_ASSIGNMENT_DECLINED'::character varying, 'JOB_ASSIGNMENT_RELEASED'::character varying, 'JOB_ASSIGNMENT_OFFER_EXPIRED'::character varying, 'JOB_ASSIGNMENT_OFFER_WITHDRAWN'::character varying, 'JOB_OVERDUE_ENDED_BY_EXTENSION'::character varying, 'JOB_START_REMINDER_SENT'::character varying, 'JOB_APPROVAL_WAIT_ALERT_SENT'::character varying, 'JOB_PENDING_ACCEPTANCE_ALERT_SENT'::character varying, 'SALE_DELIVERY_CREATED'::character varying])::text[])))$def_activity$
  ) THEN
    RAISE EXCEPTION 'job_card_activity_logs_event_type_check must match the exact 071 definition before 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_lifecycle_intents'::regclass
       AND conname = 'job_card_lifecycle_intents_command_check'
       AND pg_get_constraintdef(oid) = $def_intent$CHECK (((command)::text = ANY ((ARRAY['ACCEPT_ASSIGNMENT'::character varying, 'START'::character varying, 'SUBMIT_FOR_APPROVAL'::character varying, 'APPROVE'::character varying, 'REQUEST_REVISION'::character varying, 'WITHDRAW_FROM_APPROVAL'::character varying, 'RESUME'::character varying, 'CANCEL'::character varying, 'DECLINE_ASSIGNMENT'::character varying, 'RELEASE_ASSIGNMENT'::character varying])::text[])))$def_intent$
  ) THEN
    RAISE EXCEPTION 'job_card_lifecycle_intents_command_check must match the exact 065 definition before 082';
  END IF;
END
$$;

ALTER TABLE job_cards
  ADD COLUMN retrospective_recorded_at TIMESTAMPTZ,
  DROP CONSTRAINT job_cards_started_status_timestamp_check,
  ADD CONSTRAINT job_cards_started_status_timestamp_check CHECK (
    status NOT IN ('IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED')
    OR started_at IS NOT NULL
    OR type = 'SALE'
    OR retrospective_recorded_at IS NOT NULL
  ),
  ADD CONSTRAINT job_cards_retrospective_record_check CHECK (
    retrospective_recorded_at IS NULL
    OR (type = 'SALES_MEETING' AND started_at IS NULL)
  );

ALTER TABLE job_card_change_requests
  ADD COLUMN reported_meeting_at TIMESTAMPTZ,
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
      'MEETING_HELD'
    )
  ),
  ADD CONSTRAINT job_card_change_requests_meeting_held_check CHECK (
    (resolution IS DISTINCT FROM 'MEETING_HELD' AND reported_meeting_at IS NULL)
    OR (
      resolution = 'MEETING_HELD'
      AND reported_meeting_at IS NOT NULL
      AND resolved_at IS NOT NULL
      AND reported_meeting_at <= resolved_at
    )
  );

ALTER TABLE job_card_activity_logs
  DROP CONSTRAINT job_card_activity_logs_event_type_check,
  ADD CONSTRAINT job_card_activity_logs_event_type_check CHECK (event_type IN (
    'WEEKLY_REPORT_REMOVED',
    'JOB_CREATED',
    'JOB_ASSIGNED',
    'JOB_PLANNED',
    'JOB_ACCEPTED',
    'JOB_STARTED',
    'JOB_SUBMITTED_FOR_APPROVAL',
    'JOB_APPROVED',
    'JOB_REVISION_REQUESTED',
    'JOB_RESUMED',
    'JOB_CANCELLED',
    'JOB_INVALIDATED',
    'JOB_FIELDS_UPDATED',
    'DELIVERY_ITEM_ADDED',
    'DELIVERY_ITEM_UPDATED',
    'DELIVERY_ITEM_REMOVED',
    'NOTE_ADDED',
    'MEETING_DETAILS_UPDATED',
    'JOB_APPROVAL_WITHDRAWN',
    'JOB_SUBMISSION_REMINDER_SENT',
    'JOB_SUBMISSION_AUTO_REMINDER_SENT',
    'JOB_SUBMISSION_AUTO_ESCALATION_SENT',
    'SALE_FROM_VISIT_CREATED',
    'SALE_DETAILS_UPDATED',
    'SALE_ITEM_ADDED',
    'SALE_ITEM_UPDATED',
    'SALE_ITEM_REMOVED',
    'JOB_EARLY_START_AUTHORIZED',
    'JOB_CHANGE_REQUESTED',
    'JOB_CHANGE_REQUEST_RESOLVED',
    'JOB_ASSIGNMENT_OFFER_OPENED',
    'JOB_ASSIGNMENT_REMINDER_SENT',
    'JOB_ASSIGNMENT_DECLINED',
    'JOB_ASSIGNMENT_RELEASED',
    'JOB_ASSIGNMENT_OFFER_EXPIRED',
    'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
    'JOB_OVERDUE_ENDED_BY_EXTENSION',
    'JOB_START_REMINDER_SENT',
    'JOB_APPROVAL_WAIT_ALERT_SENT',
    'JOB_PENDING_ACCEPTANCE_ALERT_SENT',
    'SALE_DELIVERY_CREATED',
    'JOB_PAST_MEETING_RECORDED'
  ));

ALTER TABLE job_card_lifecycle_intents
  DROP CONSTRAINT job_card_lifecycle_intents_command_check,
  ADD CONSTRAINT job_card_lifecycle_intents_command_check CHECK (command IN (
    'ACCEPT_ASSIGNMENT',
    'START',
    'SUBMIT_FOR_APPROVAL',
    'APPROVE',
    'REQUEST_REVISION',
    'WITHDRAW_FROM_APPROVAL',
    'RESUME',
    'CANCEL',
    'DECLINE_ASSIGNMENT',
    'RELEASE_ASSIGNMENT',
    'RECORD_PAST_MEETING'
  ));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_cards'
       AND column_name = 'retrospective_recorded_at'
       AND data_type = 'timestamp with time zone'
       AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'job_cards.retrospective_recorded_at must exist as nullable timestamptz after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'job_card_change_requests'
       AND column_name = 'reported_meeting_at'
       AND data_type = 'timestamp with time zone'
       AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests.reported_meeting_at must exist as nullable timestamptz after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_cards'::regclass
       AND conname = 'job_cards_started_status_timestamp_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%SALE%'
       AND pg_get_constraintdef(oid) LIKE '%retrospective_recorded_at IS NOT NULL%'
  ) THEN
    RAISE EXCEPTION 'job_cards_started_status_timestamp_check must allow SALE and retrospective_recorded_at after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_cards'::regclass
       AND conname = 'job_cards_retrospective_record_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%retrospective_recorded_at IS NULL%'
       AND pg_get_constraintdef(oid) LIKE '%SALES_MEETING%'
       AND pg_get_constraintdef(oid) LIKE '%started_at IS NULL%'
  ) THEN
    RAISE EXCEPTION 'job_cards_retrospective_record_check must exist with SALES_MEETING and started_at IS NULL guard after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_change_requests'::regclass
       AND conname = 'job_card_change_requests_resolution_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%MEETING_HELD%'
       AND pg_get_constraintdef(oid) LIKE '%ACKNOWLEDGED_ONLY%'
       AND pg_get_constraintdef(oid) LIKE '%CANCELLED%'
       AND pg_get_constraintdef(oid) LIKE '%SUPERSEDED%'
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests_resolution_check must accept MEETING_HELD and keep the 077 vocabulary after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_change_requests'::regclass
       AND conname = 'job_card_change_requests_meeting_held_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%IS DISTINCT FROM ''MEETING_HELD''%'
       AND pg_get_constraintdef(oid) LIKE '%reported_meeting_at IS NULL%'
       AND pg_get_constraintdef(oid) LIKE '%reported_meeting_at IS NOT NULL%'
       AND pg_get_constraintdef(oid) LIKE '%resolved_at IS NOT NULL%'
       AND pg_get_constraintdef(oid) LIKE '%reported_meeting_at <= resolved_at%'
  ) THEN
    RAISE EXCEPTION 'job_card_change_requests_meeting_held_check must enforce MEETING_HELD <=> reported_meeting_at <= resolved_at after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_activity_logs'::regclass
       AND conname = 'job_card_activity_logs_event_type_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%JOB_PAST_MEETING_RECORDED%'
       AND pg_get_constraintdef(oid) LIKE '%SALE_DELIVERY_CREATED%'
       AND pg_get_constraintdef(oid) LIKE '%JOB_CHANGE_REQUEST_RESOLVED%'
  ) THEN
    RAISE EXCEPTION 'job_card_activity_logs_event_type_check must accept JOB_PAST_MEETING_RECORDED and keep the 071 vocabulary after 082';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'job_card_lifecycle_intents'::regclass
       AND conname = 'job_card_lifecycle_intents_command_check'
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%RECORD_PAST_MEETING%'
       AND pg_get_constraintdef(oid) LIKE '%DECLINE_ASSIGNMENT%'
       AND pg_get_constraintdef(oid) LIKE '%RELEASE_ASSIGNMENT%'
  ) THEN
    RAISE EXCEPTION 'job_card_lifecycle_intents_command_check must accept RECORD_PAST_MEETING and keep the 065 vocabulary after 082';
  END IF;
END
$$;
