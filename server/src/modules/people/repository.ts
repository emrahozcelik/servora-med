import { addressDigest, lockCreationAddresses, matchesAddress } from './address-reservation.js';
import type { Pool, PoolClient } from 'pg';

import type {
  CredentialAdministrationPort,
  SessionRevocationPort,
} from '../auth/admin-ports.js';
import type { UserRole } from '../auth/types.js';
import type {
  AppendAuditInput,
  CreateStaffProfileRecord,
  CreateUserRecord,
  ManagedUserRecord,
  UserAvatarImage,
  UserAvatarRecord,
  UserDeletionFacts,
  UserDeletionTarget,
  SafeManagedUser,
  StaffProfileDetails,
  StaffProfileRecord,
  StaffStatusFilter,
  UpdateStaffProfileRecord,
  UpsertUserAvatarRecord,
} from './types.js';
import type { AvatarImageContentType } from './avatar-image.js';
import type { ClearCustomerAssignmentsInput, CustomerAssignmentCleanupPort } from './customer-assignment-port.js';

type UserRow = {
  id: string; organization_id: string; name: string; email: string; password_hash: string;
  role: UserRole; must_change_password: boolean; is_active: boolean; version: number;
  avatar_version: string | null;
  last_login_at: Date | null; created_at: Date; updated_at: Date;
};

type UserDeletionFactsRow = {
  has_business_history: boolean;
  has_active_responsibilities: boolean;
};

type UserAvatarRow = {
  organization_id: string; user_id: string; content_type: AvatarImageContentType;
  image: Buffer; byte_size: number; sha256: string;
};

const USER_AVATAR_COLUMNS = 'organization_id, user_id, content_type, byte_size, sha256';

type StaffProfileRow = {
  id: string; organization_id: string; user_id: string; title: string | null;
  phone: string | null; region: string | null; manager_user_id: string | null;
  version: number; created_at: Date; updated_at: Date;
};

type StaffProfileDetailsRow = UserRow & StaffProfileRow & {
  profile_id: string; profile_version: number; profile_created_at: Date; profile_updated_at: Date;
  manager_name: string | null;
};

const USER_COLUMNS = `id, organization_id, name, email, password_hash, role,
  must_change_password, is_active, version, last_login_at, created_at, updated_at`;

// PEOPLE-001 slice C: the photo version is a scalar subquery, not a LEFT JOIN,
// because `lockUser`/`lockUserForDeletion` use FOR UPDATE and PostgreSQL
// forbids locking the nullable side of an outer join. It cannot appear in a
// RETURNING clause, so the mutating commands read it back through a CTE.
const AVATAR_VERSION_COLUMN = `(SELECT a.sha256 FROM user_avatars a
  WHERE a.organization_id = users.organization_id AND a.user_id = users.id) AS avatar_version`;
const USER_SELECT_COLUMNS = `${USER_COLUMNS}, ${AVATAR_VERSION_COLUMN}`;

function mapUser(row: UserRow): ManagedUserRecord {
  return {
    id: row.id, organizationId: row.organization_id, name: row.name, email: row.email,
    passwordHash: row.password_hash, role: row.role, mustChangePassword: row.must_change_password,
    isActive: row.is_active, version: row.version, avatarVersion: row.avatar_version,
    lastLoginAt: row.last_login_at, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function safeUser(row: UserRow): SafeManagedUser {
  const { passwordHash: _passwordHash, ...safe } = mapUser(row);
  return safe;
}

function mapProfile(row: StaffProfileRow): StaffProfileRecord {
  return {
    id: row.id, organizationId: row.organization_id, userId: row.user_id,
    title: row.title, phone: row.phone, region: row.region, managerUserId: row.manager_user_id,
    version: row.version, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function mapProfileDetails(row: StaffProfileDetailsRow): StaffProfileDetails {
  return {
    id: row.profile_id,
    user: safeUser(row),
    title: row.title,
    phone: row.phone,
    region: row.region,
    managerUserId: row.manager_user_id,
    managerName: row.manager_name,
    version: row.profile_version,
  };
}

function mapAvatar(row: UserAvatarRow): UserAvatarRecord {
  return {
    organizationId: row.organization_id, userId: row.user_id, contentType: row.content_type,
    byteSize: row.byte_size, sha256: row.sha256,
  };
}

export interface PeopleTransaction {
  lockUser(organizationId: string, userId: string): Promise<ManagedUserRecord | null>;
  lockActiveAdmins(organizationId: string): Promise<void>;
  lockUserForDeletion(organizationId: string, userId: string): Promise<UserDeletionTarget | null>;
  inspectUserDeletion(organizationId: string, userId: string): Promise<Omit<UserDeletionFacts, 'activeAdminCount'> | null>;
  findUserByEmail(normalizedEmail: string): Promise<ManagedUserRecord | null>;
  consumeDepartedEmail(organizationId: string, sourceId: string, normalizedEmail: string): Promise<boolean>;
  lockStaffProfile(organizationId: string, userId: string): Promise<StaffProfileRecord | null>;
  createUser(input: CreateUserRecord): Promise<ManagedUserRecord>;
  createStaffProfile(input: CreateStaffProfileRecord): Promise<StaffProfileRecord>;
  updateUserName(userId: string, expectedVersion: number, name: string): Promise<ManagedUserRecord | null>;
  changeRole(userId: string, expectedVersion: number, role: 'ADMIN' | 'MANAGER'): Promise<ManagedUserRecord | null>;
  setActive(userId: string, expectedVersion: number, active: boolean): Promise<ManagedUserRecord | null>;
  updateStaffProfile(input: UpdateStaffProfileRecord): Promise<StaffProfileRecord | null>;
  countActiveAdmins(organizationId: string): Promise<number>;
  hasActiveJobCards(userId: string): Promise<boolean>;
  hasAssignedActiveStaff(managerUserId: string): Promise<boolean>;
  resetTemporaryPassword(userId: string, expectedVersion: number, temporaryPassword: string, revokedAt: Date): Promise<ManagedUserRecord | null>;
  revokeAllSessions(userId: string, revokedAt: Date): Promise<void>;
  clearCustomerAssignments(input: ClearCustomerAssignmentsInput): Promise<Array<{ customerId: string; nextVersion: number }>>;
  detachTechnicalAuditActors(organizationId: string, userId: string): Promise<void>;
  deleteTechnicalUserDependencies(organizationId: string, userId: string): Promise<void>;
  deleteStaffProfile(organizationId: string, userId: string): Promise<void>;
  deleteUser(organizationId: string, userId: string): Promise<boolean>;
  lockUserAvatar(organizationId: string, userId: string): Promise<UserAvatarRecord | null>;
  upsertUserAvatar(input: UpsertUserAvatarRecord): Promise<void>;
  deleteUserAvatar(organizationId: string, userId: string): Promise<boolean>;
  appendAudit(input: AppendAuditInput): Promise<void>;
}

export interface PeopleRepository {
  execute<T>(work: (tx: PeopleTransaction) => Promise<T>): Promise<T>;
  listUsers(organizationId: string): Promise<SafeManagedUser[]>;
  getUser(organizationId: string, userId: string): Promise<SafeManagedUser | null>;
  getUserDeletionFacts(organizationId: string, userId: string): Promise<UserDeletionFacts | null>;
  getStaffProfile(organizationId: string, userId: string): Promise<StaffProfileDetails | null>;
  listStaffProfiles(organizationId: string, status: StaffStatusFilter): Promise<StaffProfileDetails[]>;
  getUserAvatar(organizationId: string, userId: string): Promise<UserAvatarImage | null>;
}

class PostgresPeopleTransaction implements PeopleTransaction {
  constructor(
    private readonly client: PoolClient,
    private readonly credentials: CredentialAdministrationPort,
    private readonly sessions: SessionRevocationPort,
    private readonly customerAssignments: CustomerAssignmentCleanupPort,
  ) {}

  async lockUser(organizationId: string, userId: string) {
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [organizationId, userId],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async lockActiveAdmins(organizationId: string) {
    await this.client.query(
      `SELECT id FROM users
       WHERE organization_id = $1 AND role = 'ADMIN' AND is_active = TRUE
       ORDER BY id FOR UPDATE`,
      [organizationId],
    );
  }

  async lockUserForDeletion(organizationId: string, userId: string) {
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS}
       FROM users WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [organizationId, userId],
    );
    const row = result.rows[0];
    return row ? mapUser(row) : null;
  }

  async inspectUserDeletion(organizationId: string, userId: string) {
    const result = await this.client.query<UserDeletionFactsRow>(
      `SELECT
        (
          EXISTS (
            SELECT 1 FROM job_cards j
            WHERE j.organization_id = u.organization_id
              AND (
                j.assigned_to = u.id OR j.created_by = u.id OR j.accepted_by = u.id
                OR j.staff_completed_by = u.id OR j.manager_approved_by = u.id
                OR j.revision_requested_by = u.id OR j.cancelled_by = u.id
                OR j.follow_up_proposed_assignee = u.id OR j.follow_up_proposed_by = u.id
                OR j.invalidated_by = u.id
              )
          )
          OR EXISTS (
            SELECT 1 FROM job_card_schedule_revisions revision
            WHERE revision.organization_id = u.organization_id
              AND revision.created_by = u.id
          )
          OR EXISTS (
            SELECT 1 FROM job_card_assignment_history assignment
            WHERE assignment.organization_id = u.organization_id
              AND (
                assignment.from_user_id = u.id OR assignment.to_user_id = u.id
                OR assignment.changed_by = u.id
              )
          )
          OR EXISTS (
            SELECT 1 FROM job_card_activity_logs activity
            WHERE activity.organization_id = u.organization_id AND activity.actor_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM job_card_accountability_facts fact
            WHERE fact.organization_id = u.organization_id
              AND (fact.responsible_user_id = u.id OR fact.actor_user_id = u.id)
          )
          OR EXISTS (
            SELECT 1 FROM job_action_locations location
            WHERE location.organization_id = u.organization_id AND location.actor_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM job_card_notes note
            WHERE note.organization_id = u.organization_id AND note.author_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM staff_confidential_notes confidential_note
            WHERE confidential_note.organization_id = u.organization_id
              AND (confidential_note.staff_user_id = u.id OR confidential_note.author_user_id = u.id)
          )
          OR EXISTS (
            SELECT 1 FROM calendar_events calendar_event
            WHERE calendar_event.organization_id = u.organization_id
              AND (
                calendar_event.assigned_user_id = u.id OR calendar_event.created_by = u.id
                OR calendar_event.updated_by = u.id OR calendar_event.cancelled_by = u.id
              )
          )
          OR EXISTS (
            SELECT 1 FROM calendar_event_activity_logs calendar_activity
            WHERE calendar_activity.organization_id = u.organization_id
              AND calendar_activity.actor_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM messages message
            WHERE message.organization_id = u.organization_id AND message.sender_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM conversation_participants participant
            WHERE participant.organization_id = u.organization_id AND participant.user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM conversation_user_states user_state
            WHERE user_state.organization_id = u.organization_id AND user_state.user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM messaging_activity_logs messaging_activity
            WHERE messaging_activity.organization_id = u.organization_id
              AND messaging_activity.actor_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM realtime_events realtime_event
            WHERE realtime_event.organization_id = u.organization_id
              AND realtime_event.actor_user_id = u.id
          )
          OR EXISTS (SELECT 1 FROM backup_runs backup_run WHERE backup_run.created_by = u.id)
          OR EXISTS (SELECT 1 FROM backup_policy backup_policy WHERE backup_policy.updated_by = u.id)
          OR EXISTS (
            -- A recurrence requester is an accountability identity, exactly
            -- like a JobCard creator: the rule keeps working under that durable
            -- authorization, so the authorizing manager retains history.
            SELECT 1 FROM weekly_report_recurrences recurrence
            WHERE recurrence.organization_id = u.organization_id
              AND recurrence.requested_by_user_id = u.id
          )
          OR EXISTS (
            -- Never let a pristine replacement release the address via hard delete.
            SELECT 1 FROM audit_events allocation
            WHERE allocation.organization_id = u.organization_id
              AND allocation.subject_type = 'USER' AND allocation.subject_id = u.id
              AND allocation.event_type = 'USER_CREATED'
              AND allocation.metadata ? 'reassignEmailFromUserId'
          )
          OR EXISTS (
            SELECT 1 FROM audit_events audit_event
            WHERE audit_event.organization_id = u.organization_id
              AND audit_event.actor_user_id = u.id
              AND audit_event.event_type NOT IN (
                'USER_CREATED', 'USER_ROLE_CHANGED', 'USER_ACTIVATED',
                'USER_DEACTIVATED', 'USER_PASSWORD_RESET',
                'STAFF_PROFILE_UPDATED', 'STAFF_MANAGER_CHANGED',
                -- PEOPLE-001 D5: a profile photo is not business history.
                'USER_AVATAR_SET', 'USER_AVATAR_REMOVED'
              )
          )
        ) AS has_business_history,
        (
          EXISTS (
            SELECT 1 FROM customers customer
            WHERE customer.organization_id = u.organization_id
              AND customer.assigned_staff_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM job_cards active_job
            WHERE active_job.organization_id = u.organization_id
              AND active_job.assigned_to = u.id
              AND active_job.status IN (
                'NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'
              )
          )
          OR EXISTS (
            SELECT 1 FROM staff_profiles report
            WHERE report.organization_id = u.organization_id AND report.manager_user_id = u.id
          )
          OR EXISTS (
            SELECT 1 FROM calendar_events active_calendar
            WHERE active_calendar.organization_id = u.organization_id
              AND active_calendar.assigned_user_id = u.id AND active_calendar.status = 'ACTIVE'
          )
          OR EXISTS (
            SELECT 1 FROM calendar_reminders reminder
            WHERE reminder.organization_id = u.organization_id
              AND reminder.recipient_user_id = u.id
              AND reminder.state IN ('PENDING', 'CLAIMED')
          )
          OR EXISTS (
            -- An ENABLED recurrence will generate work for this staff member,
            -- exactly like an assigned NEW job or a PENDING reminder. Pause the
            -- rule first; paused rules are cleaned below once the target is gone.
            SELECT 1 FROM weekly_report_recurrences recurrence
            WHERE recurrence.organization_id = u.organization_id
              AND recurrence.staff_user_id = u.id
              AND recurrence.enabled
          )
        ) AS has_active_responsibilities
       FROM users u
       WHERE u.organization_id = $1 AND u.id = $2`,
      [organizationId, userId],
    );
    const row = result.rows[0];
    return row ? {
      hasBusinessHistory: row.has_business_history,
      hasActiveResponsibilities: row.has_active_responsibilities,
    } : null;
  }

  // The UPDATE and the replacement INSERT share the caller's transaction.
  // A concurrent UPDATE rechecks the predicates after the winning commit.
  async consumeDepartedEmail(organizationId: string, sourceId: string, normalizedEmail: string) {
    const result = await this.client.query(
      `UPDATE users u
          SET version = version + 1, updated_at = NOW()
        WHERE u.organization_id = $1 AND u.id = $2
          AND u.role = 'STAFF' AND NOT u.is_active
          AND EXISTS (
            SELECT 1 FROM audit_events departure
             WHERE departure.organization_id = u.organization_id
               AND departure.subject_type = 'USER' AND departure.subject_id = u.id
               AND departure.event_type = 'USER_OFFBOARDED'
               AND departure.metadata->>'addressReservationVersion' = u.version::text
               AND departure.metadata->>'addressDigest' = ${addressDigest('u', '$3')}
          )`,
      [organizationId, sourceId, normalizedEmail],
    );
    return result.rowCount === 1;
  }

  async findUserByEmail(normalizedEmail: string) {
    await lockCreationAddresses(this.client, [normalizedEmail]);
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS} FROM users
        WHERE id IN (SELECT u.id FROM users u CROSS JOIN (VALUES ($1::text)) candidate(email)
                      WHERE ${matchesAddress}) LIMIT 1`,
      [normalizedEmail],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async lockStaffProfile(organizationId: string, userId: string) {
    const result = await this.client.query<StaffProfileRow>(
      `SELECT id, organization_id, user_id, title, phone, region, manager_user_id,
              version, created_at, updated_at
       FROM staff_profiles WHERE organization_id = $1 AND user_id = $2 FOR UPDATE`,
      [organizationId, userId],
    );
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
  }

  async createUser(input: CreateUserRecord) {
    const result = await this.client.query<UserRow>(
      `WITH created AS (
         INSERT INTO users (organization_id, name, email, password_hash, role, must_change_password)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *
       )
       SELECT ${USER_SELECT_COLUMNS} FROM created users`,
      [input.organizationId, input.name, input.email, input.passwordHash, input.role, input.mustChangePassword],
    );
    return mapUser(result.rows[0]!);
  }

  async createStaffProfile(input: CreateStaffProfileRecord) {
    const result = await this.client.query<StaffProfileRow>(
      `INSERT INTO staff_profiles (organization_id, user_id, title, phone, region, manager_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, organization_id, user_id, title, phone, region, manager_user_id,
                 version, created_at, updated_at`,
      [input.organizationId, input.userId, input.title, input.phone, input.region, input.managerUserId],
    );
    return mapProfile(result.rows[0]!);
  }

  async updateUserName(userId: string, expectedVersion: number, name: string) {
    return this.updateUser(
      `WITH updated AS (
         UPDATE users SET name = $3, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND version = $2
         RETURNING *
       )
       SELECT ${USER_SELECT_COLUMNS} FROM updated users`,
      [userId, expectedVersion, name],
    );
  }

  async changeRole(userId: string, expectedVersion: number, role: 'ADMIN' | 'MANAGER') {
    return this.updateUser(
      `WITH updated AS (
         UPDATE users SET role = $3, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND version = $2
         RETURNING *
       )
       SELECT ${USER_SELECT_COLUMNS} FROM updated users`,
      [userId, expectedVersion, role],
    );
  }

  async setActive(userId: string, expectedVersion: number, active: boolean) {
    return this.updateUser(
      `WITH updated AS (
         UPDATE users SET is_active = $3, version = version + 1, updated_at = NOW()
         WHERE id = $1 AND version = $2
         RETURNING *
       )
       SELECT ${USER_SELECT_COLUMNS} FROM updated users`,
      [userId, expectedVersion, active],
    );
  }

  private async updateUser(text: string, values: unknown[]) {
    const result = await this.client.query<UserRow>(text, values);
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async updateStaffProfile(input: UpdateStaffProfileRecord) {
    const result = await this.client.query<StaffProfileRow>(
      `UPDATE staff_profiles
       SET title = $4, phone = $5, region = $6, manager_user_id = $7,
           version = version + 1, updated_at = NOW()
       WHERE organization_id = $1 AND user_id = $2 AND version = $3
       RETURNING id, organization_id, user_id, title, phone, region, manager_user_id,
                 version, created_at, updated_at`,
      [input.organizationId, input.userId, input.expectedVersion, input.title, input.phone, input.region, input.managerUserId],
    );
    return result.rows[0] ? mapProfile(result.rows[0]) : null;
  }

  async countActiveAdmins(organizationId: string) {
    const result = await this.client.query<{ id: string }>(
      `SELECT id FROM users
       WHERE organization_id = $1 AND role = 'ADMIN' AND is_active = TRUE FOR SHARE`,
      [organizationId],
    );
    return result.rows.length;
  }

  async hasActiveJobCards(userId: string) {
    const result = await this.client.query(
      `SELECT 1 FROM job_cards WHERE assigned_to = $1
       AND status IN ('NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED') LIMIT 1`,
      [userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async hasAssignedActiveStaff(managerUserId: string) {
    const result = await this.client.query(
      `SELECT 1 FROM staff_profiles sp JOIN users u ON u.id = sp.user_id
       WHERE sp.manager_user_id = $1 AND u.is_active = TRUE LIMIT 1`,
      [managerUserId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async detachTechnicalAuditActors(organizationId: string, userId: string) {
    await this.client.query(
      `UPDATE audit_events
       SET actor_user_id = NULL, actor_user_id_snapshot = $2
       WHERE organization_id = $1 AND actor_user_id = $2
         AND event_type IN (
           'USER_CREATED', 'USER_ROLE_CHANGED', 'USER_ACTIVATED',
           'USER_DEACTIVATED', 'USER_PASSWORD_RESET',
           'STAFF_PROFILE_UPDATED', 'STAFF_MANAGER_CHANGED',
           'USER_AVATAR_SET', 'USER_AVATAR_REMOVED'
         )`,
      [organizationId, userId],
    );
  }

  async deleteTechnicalUserDependencies(organizationId: string, userId: string) {
    await this.client.query(
      `DELETE FROM web_push_deliveries delivery
       WHERE delivery.organization_id = $1
         AND (
           EXISTS (
             SELECT 1 FROM in_app_notifications notification
             WHERE notification.organization_id = delivery.organization_id
               AND notification.id = delivery.notification_id
               AND notification.recipient_user_id = $2
           )
           OR EXISTS (
             SELECT 1 FROM web_push_subscriptions subscription
             WHERE subscription.organization_id = delivery.organization_id
               AND subscription.id = delivery.subscription_id
               AND subscription.recipient_user_id = $2
           )
         )`,
      [organizationId, userId],
    );
    await this.client.query(
      `DELETE FROM in_app_notifications
       WHERE organization_id = $1 AND recipient_user_id = $2`,
      [organizationId, userId],
    );
    await this.client.query(
      `DELETE FROM web_push_subscriptions
       WHERE organization_id = $1 AND recipient_user_id = $2`,
      [organizationId, userId],
    );
    await this.client.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
    await this.client.query(
      `DELETE FROM processed_actions WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
    // Reminder rows are derived delivery state. Active reminders would have
    // blocked eligibility above; retained terminal rows can be removed without
    // touching their JobCard or calendar source.
    await this.client.query(
      `DELETE FROM calendar_reminders
       WHERE organization_id = $1 AND recipient_user_id = $2`,
      [organizationId, userId],
    );
    // Disabled recurrence rules for the deleted staff member are configuration
    // whose target no longer exists. Enabled rules block deletion above, so
    // only paused or auto-paused rules can reach here; their generated reports
    // (ordinary WeeklyReport rows) are history and are NOT touched.
    await this.client.query(
      `DELETE FROM weekly_report_recurrences
        WHERE organization_id = $1 AND staff_user_id = $2`,
      [organizationId, userId],
    );

    await this.client.query(
      `DELETE FROM web_push_deliveries delivery
       WHERE delivery.organization_id = $1
         AND delivery.notification_id IN (
           SELECT notification.id
           FROM in_app_notifications notification
           JOIN realtime_events realtime_event
             ON realtime_event.organization_id = notification.organization_id
            AND realtime_event.id = notification.source_realtime_event_id
           WHERE notification.organization_id = $1
             AND cardinality(realtime_event.audience_roles) = 0
             AND realtime_event.audience_user_ids @> ARRAY[$2::uuid]
             AND cardinality(array_remove(realtime_event.audience_user_ids, $2::uuid)) = 0
         )`,
      [organizationId, userId],
    );
    await this.client.query(
      `DELETE FROM in_app_notifications notification
       USING realtime_events realtime_event
       WHERE notification.organization_id = $1
         AND realtime_event.organization_id = notification.organization_id
         AND realtime_event.id = notification.source_realtime_event_id
         AND cardinality(realtime_event.audience_roles) = 0
         AND realtime_event.audience_user_ids @> ARRAY[$2::uuid]
         AND cardinality(array_remove(realtime_event.audience_user_ids, $2::uuid)) = 0`,
      [organizationId, userId],
    );
    await this.client.query(
      `DELETE FROM realtime_events realtime_event
       WHERE realtime_event.organization_id = $1
         AND cardinality(realtime_event.audience_roles) = 0
         AND realtime_event.audience_user_ids @> ARRAY[$2::uuid]
         AND cardinality(array_remove(realtime_event.audience_user_ids, $2::uuid)) = 0`,
      [organizationId, userId],
    );
    await this.client.query(
      `UPDATE realtime_events
       SET audience_user_ids = array_remove(audience_user_ids, $2::uuid)
       WHERE organization_id = $1 AND audience_user_ids @> ARRAY[$2::uuid]
         AND (
           cardinality(audience_roles) > 0
           OR cardinality(array_remove(audience_user_ids, $2::uuid)) > 0
         )`,
      [organizationId, userId],
    );
  }

  async deleteStaffProfile(organizationId: string, userId: string) {
    await this.client.query(
      `DELETE FROM staff_profiles WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
  }

  async deleteUser(organizationId: string, userId: string) {
    const result = await this.client.query(
      `DELETE FROM users WHERE organization_id = $1 AND id = $2 RETURNING id`,
      [organizationId, userId],
    );
    return result.rows.length === 1;
  }

  async lockUserAvatar(organizationId: string, userId: string) {
    const result = await this.client.query<UserAvatarRow>(
      `SELECT ${USER_AVATAR_COLUMNS} FROM user_avatars
       WHERE organization_id = $1 AND user_id = $2 FOR UPDATE`,
      [organizationId, userId],
    );
    return result.rows[0] ? mapAvatar(result.rows[0]) : null;
  }

  async upsertUserAvatar(input: UpsertUserAvatarRecord) {
    await this.client.query(
      `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id) DO UPDATE
       SET content_type = EXCLUDED.content_type,
           image = EXCLUDED.image,
           byte_size = EXCLUDED.byte_size,
           sha256 = EXCLUDED.sha256,
           updated_at = NOW()`,
      [input.organizationId, input.userId, input.contentType, input.image, input.byteSize, input.sha256],
    );
  }

  async deleteUserAvatar(organizationId: string, userId: string) {
    const result = await this.client.query(
      `DELETE FROM user_avatars WHERE organization_id = $1 AND user_id = $2 RETURNING user_id`,
      [organizationId, userId],
    );
    return result.rows.length === 1;
  }

  async resetTemporaryPassword(userId: string, expectedVersion: number, temporaryPassword: string, revokedAt: Date) {
    const nextVersion = await this.credentials.resetTemporaryPassword(
      this.client, userId, expectedVersion, temporaryPassword,
    );
    if (nextVersion === null) return null;
    await this.sessions.revokeAllSessions(this.client, userId, revokedAt);
    const result = await this.client.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE id = $1 AND version = $2`,
      [userId, nextVersion],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async revokeAllSessions(userId: string, revokedAt: Date) {
    await this.sessions.revokeAllSessions(this.client, userId, revokedAt);
  }

  clearCustomerAssignments(input: ClearCustomerAssignmentsInput) {
    return this.customerAssignments.clearAssignmentsForDeactivatedStaff(this.client, input);
  }

  async appendAudit(input: AppendAuditInput) {
    await this.client.query(
      `INSERT INTO audit_events
         (organization_id, actor_user_id, subject_type, subject_id, event_type, old_value, new_value, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [input.organizationId, input.actorUserId, input.subjectType, input.subjectId,
        input.eventType, input.oldValue, input.newValue, input.metadata],
    );
  }
}

const STAFF_PROFILE_SELECT = `
  SELECT u.id, u.organization_id, u.name, u.email, u.password_hash, u.role,
    u.must_change_password, u.is_active, u.version, u.last_login_at, u.created_at, u.updated_at,
    (SELECT a.sha256 FROM user_avatars a
      WHERE a.organization_id = u.organization_id AND a.user_id = u.id) AS avatar_version,
    sp.id AS profile_id, sp.title, sp.phone, sp.region, sp.manager_user_id,
    sp.version AS profile_version, sp.created_at AS profile_created_at,
    sp.updated_at AS profile_updated_at, manager.name AS manager_name
  FROM staff_profiles sp
  JOIN users u ON u.id = sp.user_id AND u.organization_id = sp.organization_id
  LEFT JOIN users manager ON manager.id = sp.manager_user_id`;

export class PostgresPeopleRepository implements PeopleRepository {
  constructor(
    private readonly pool: Pool,
    private readonly credentials: CredentialAdministrationPort,
    private readonly sessions: SessionRevocationPort,
    private readonly customerAssignments: CustomerAssignmentCleanupPort = {
      clearAssignmentsForDeactivatedStaff: async () => {
        throw new Error('Customer assignment cleanup port is required');
      },
    },
  ) {}

  async execute<T>(work: (tx: PeopleTransaction) => Promise<T>) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(new PostgresPeopleTransaction(
        client, this.credentials, this.sessions, this.customerAssignments,
      ));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async listUsers(organizationId: string) {
    const result = await this.pool.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE organization_id = $1 ORDER BY name, id`,
      [organizationId],
    );
    return result.rows.map(safeUser);
  }

  async getUser(organizationId: string, userId: string) {
    const result = await this.pool.query<UserRow>(
      `SELECT ${USER_SELECT_COLUMNS} FROM users WHERE organization_id = $1 AND id = $2 LIMIT 1`,
      [organizationId, userId],
    );
    return result.rows[0] ? safeUser(result.rows[0]) : null;
  }

  async getUserDeletionFacts(organizationId: string, userId: string) {
    return this.execute(async (tx) => {
      await tx.lockActiveAdmins(organizationId);
      const target = await tx.lockUserForDeletion(organizationId, userId);
      if (!target) return null;
      const inspected = await tx.inspectUserDeletion(organizationId, userId);
      if (!inspected) return null;
      return { ...inspected, activeAdminCount: await tx.countActiveAdmins(organizationId) };
    });
  }

  async getStaffProfile(organizationId: string, userId: string) {
    const result = await this.pool.query<StaffProfileDetailsRow>(
      `${STAFF_PROFILE_SELECT}
       WHERE sp.organization_id = $1 AND sp.user_id = $2 AND u.role = 'STAFF'`,
      [organizationId, userId],
    );
    return result.rows[0] ? mapProfileDetails(result.rows[0]) : null;
  }

  async listStaffProfiles(organizationId: string, status: StaffStatusFilter) {
    const activeFilter = status === 'all' ? '' : ` AND u.is_active = ${status === 'active' ? 'TRUE' : 'FALSE'}`;
    const result = await this.pool.query<StaffProfileDetailsRow>(
      `${STAFF_PROFILE_SELECT}
       WHERE sp.organization_id = $1 AND u.role = 'STAFF'${activeFilter}
       ORDER BY u.name, u.id`,
      [organizationId],
    );
    return result.rows.map(mapProfileDetails);
  }

  async getUserAvatar(organizationId: string, userId: string) {
    const result = await this.pool.query<UserAvatarRow>(
      `SELECT ${USER_AVATAR_COLUMNS}, image FROM user_avatars
       WHERE organization_id = $1 AND user_id = $2`,
      [organizationId, userId],
    );
    const row = result.rows[0];
    return row ? { ...mapAvatar(row), image: row.image } : null;
  }
}
