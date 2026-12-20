import type { UserRole } from '../auth/types.js';
import type { AvatarImageContentType } from './avatar-image.js';

export type StaffStatusFilter = 'active' | 'inactive' | 'all';

export type StaffCounters = {
  open: number;
  waitingApproval: number;
  revisionRequested: number;
  completedThisMonth: number;
  overdue: number;
};

export type AuditEventType =
  | 'USER_CREATED'
  | 'USER_DELETED'
  | 'USER_ROLE_CHANGED'
  | 'USER_ACTIVATED'
  | 'USER_DEACTIVATED'
  | 'USER_OFFBOARDED'
  | 'USER_PASSWORD_RESET'
  | 'STAFF_PROFILE_UPDATED'
  | 'STAFF_MANAGER_CHANGED'
  | 'USER_AVATAR_SET'
  | 'USER_AVATAR_REMOVED';

export type AuditSubjectType = 'USER' | 'STAFF_PROFILE';

export type ManagedUserRecord = {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  mustChangePassword: boolean;
  isActive: boolean;
  version: number;
  /** PEOPLE-001 slice C: sha256 of the user's profile photo, or null. */
  avatarVersion: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type SafeManagedUser = Omit<ManagedUserRecord, 'passwordHash'>;

export type PermanentDeleteBlocker =
  | 'SELF'
  | 'LAST_ADMIN'
  | 'HAS_BUSINESS_HISTORY'
  | 'HAS_ACTIVE_RESPONSIBILITIES';

export type ManagedUserDetails = SafeManagedUser & {
  canPermanentlyDelete: boolean;
  permanentDeleteBlockers: PermanentDeleteBlocker[];
};

export type UserDeletionTarget = ManagedUserRecord;

export type UserDeletionFacts = {
  hasBusinessHistory: boolean;
  hasActiveResponsibilities: boolean;
  activeAdminCount: number;
};

export type StaffProfileRecord = {
  id: string;
  organizationId: string;
  userId: string;
  title: string | null;
  phone: string | null;
  region: string | null;
  managerUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type StaffProfileSummary = {
  id: string;
  user: SafeManagedUser;
  title: string | null;
  phone: string | null;
  region: string | null;
  managerUserId: string | null;
  managerName: string | null;
  version: number;
  counters: StaffCounters;
};

export type StaffProfileDetails = Omit<StaffProfileSummary, 'counters'>;

export type CreateUserRecord = {
  organizationId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  mustChangePassword: boolean;
};

export type CreateStaffProfileRecord = {
  organizationId: string;
  userId: string;
  title: string | null;
  phone: string | null;
  region: string | null;
  managerUserId: string | null;
};

export type UpdateStaffProfileRecord = CreateStaffProfileRecord & {
  expectedVersion: number;
};

export type StaffProfileInput = {
  title: string | null;
  phone: string | null;
  region: string | null;
  managerUserId: string | null;
};

export type CreateUserInput = {
  reassignEmailFromUserId?: string;
  name: string;
  email: string;
  role: UserRole;
  temporaryPassword: string;
  staffProfile?: StaffProfileInput;
};

export type UpdateStaffProfileInput = StaffProfileInput & {
  expectedVersion: number;
};

export type AppendAuditInput = {
  organizationId: string;
  actorUserId: string;
  subjectType: AuditSubjectType;
  subjectId: string;
  eventType: AuditEventType;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
};

/**
 * PEOPLE-001 slice B: one photo per user, owned by the user row. `image` is
 * intentionally absent from this record: PUT compares sha256 and writes an
 * audit payload without ever loading the stored bytes.
 */
export type UserAvatarRecord = {
  organizationId: string;
  userId: string;
  contentType: AvatarImageContentType;
  byteSize: number;
  sha256: string;
};

export type UserAvatarImage = UserAvatarRecord & { image: Buffer };

export type UpsertUserAvatarRecord = UserAvatarRecord & { image: Buffer };

