-- PEOPLE-001 slice B: one profile photo per user, stored in PostgreSQL.
--
--   DECISIONS.md "PEOPLE-001 — User profile photos (narrow upload exception)"
--   docs/features/staff-avatar.md §4 "Storage — migration 081_user_avatars"
--
-- Forward-only. Additive: one new table and a widened audit vocabulary. No DML,
-- no backfill, no triggers. The photo is owned by the user row (any role), so
-- ADMIN and MANAGER accounts can have one too; initials stay the fallback.
--
-- The table carries no `updated_at` trigger: slice B's PUT replaces the row in
-- the same transaction that writes its audit event, and an unchanged sha256 is
-- a no-op (content-addressed idempotency). The CHECK constraints are the last
-- line of defence for the 200 KiB / 256 × 256 / sha256 invariants; the pure
-- TypeScript validator in server/src/modules/people/avatar-image.ts rejects
-- metadata-bearing images before any write.
--
-- Historical migrations are NOT edited. The audit_events_event_type_check
-- definition below copies 061_weekly_report_removal.sql verbatim and appends
-- USER_AVATAR_SET / USER_AVATAR_REMOVED.

CREATE TABLE user_avatars (
  organization_id UUID NOT NULL,
  user_id UUID PRIMARY KEY,
  content_type VARCHAR(16) NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg')),
  image BYTEA NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 204800 AND byte_size = octet_length(image)),
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (organization_id, user_id) REFERENCES users (organization_id, id) ON DELETE CASCADE
);

ALTER TABLE audit_events DROP CONSTRAINT audit_events_event_type_check, ADD CONSTRAINT audit_events_event_type_check
    CHECK (event_type IN (
      'WEEKLY_REPORT_REMOVED',
      'USER_CREATED', 'USER_DELETED', 'USER_ROLE_CHANGED',
      'USER_ACTIVATED', 'USER_DEACTIVATED', 'USER_PASSWORD_RESET',
      'USER_OFFBOARDED', 'STAFF_PROFILE_UPDATED', 'STAFF_MANAGER_CHANGED',
      'CUSTOMER_CREATED', 'CUSTOMER_FIELDS_UPDATED',
      'CUSTOMER_ASSIGNEE_CHANGED', 'CUSTOMER_ACTIVATED',
      'CUSTOMER_DEACTIVATED', 'CONTACT_CREATED',
      'CONTACT_FIELDS_UPDATED', 'CONTACT_MADE_PRIMARY',
      'CONTACT_ACTIVATED', 'CONTACT_DEACTIVATED', 'CONTACT_DELETED',
      'PRODUCT_CREATED', 'PRODUCT_FIELDS_UPDATED',
      'PRODUCT_ACTIVATED', 'PRODUCT_DEACTIVATED',
      'CUSTOMER_DELETED', 'PRODUCT_DELETED',
      'STAFF_CONFIDENTIAL_NOTE_CREATED',
      'BACKUP_REQUESTED', 'BACKUP_POLICY_UPDATED',
      'BACKUP_STARTED', 'BACKUP_VERIFIED',
      'BACKUP_COMPLETED', 'BACKUP_FAILED',
      'JOB_CARD_INVALIDATED', 'DEMO_DATASET_CREATED',
      'DEMO_DATASET_PURGED',
      'CUSTOMER_DUPLICATE_REVIEW_DECIDED',
      'CUSTOMER_DUPLICATE_REVIEW_REOPENED',
      'USER_AVATAR_SET', 'USER_AVATAR_REMOVED'
    ));
