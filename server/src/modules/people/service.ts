import { createHash } from 'node:crypto';

import { AppError } from '../../errors/index.js';
import type { CredentialAdministrationPort } from '../auth/admin-ports.js';
import type { SafeUser } from '../auth/types.js';
import type { StaffOperationalSummaryPort } from '../reports/ports.js';
import type { StaffOperationalSummary } from '../reports/types.js';
import { validateAvatarImage } from './avatar-image.js';
import type {
  JobHistoryReadPort,
  PaginatedJobHistory,
  StaffJobHistoryQuery,
} from '../job-cards/history-port.js';
import type {
  PaginatedWeeklyReportHistory,
  StaffWeeklyReportHistoryQuery,
  WeeklyReportHistoryReadPort,
} from '../weekly-reports/history-port.js';
import type { PeopleRepository, PeopleTransaction } from './repository.js';
import type {
  AppendAuditInput,
  CreateUserInput,
  ManagedUserRecord,
  ManagedUserDetails,
  PermanentDeleteBlocker,
  SafeManagedUser,
  StaffProfileInput,
  StaffProfileDetails,
  StaffProfileRecord,
  StaffProfileSummary,
  StaffStatusFilter,
  UserDeletionFacts,
  UserDeletionTarget,
  UpdateStaffProfileInput,
  UserAvatarImage,
} from './types.js';

export type StaffJobHistoryInput = Pick<
  StaffJobHistoryQuery,
  'status' | 'type' | 'limit' | 'offset' | 'includeSaleCapability'
>;

export type StaffWeeklyReportHistoryInput = Pick<
  StaffWeeklyReportHistoryQuery,
  'limit' | 'offset'
>;

const forbidden = () => new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
const userNotFound = () => new AppError('USER_NOT_FOUND', 404, 'Kullanıcı bulunamadı.');
const profileNotFound = () => new AppError('STAFF_PROFILE_NOT_FOUND', 404, 'Personel profili bulunamadı.');
const userVersionConflict = () => new AppError('USER_VERSION_CONFLICT', 409, 'Kullanıcı başka bir işlem tarafından güncellendi.');
const profileVersionConflict = () => new AppError('STAFF_PROFILE_VERSION_CONFLICT', 409, 'Personel profili başka bir işlem tarafından güncellendi.');
const avatarNotFound = () => new AppError('AVATAR_NOT_FOUND', 404, 'Profil fotoğrafı bulunamadı.');
function rejectDepartedStaff(user: Pick<SafeUser, 'role' | 'isActive'>) {
  if (user.role === 'STAFF' && !user.isActive) {
    throw new AppError('USER_INACTIVE', 409, 'Ayrılan personelin hesap bilgileri değiştirilemez.');
  }
}

const userInactive = () => new AppError('USER_INACTIVE', 409, 'Pasif kullanıcının profil fotoğrafı değiştirilemez.');

type CredentialPreparation = Pick<CredentialAdministrationPort, 'validateNewPassword' | 'hashPassword'>;

function safe(user: ManagedUserRecord): SafeManagedUser {
  const { passwordHash: _passwordHash, ...result } = user;
  return result;
}

function requireAdmin(actor: SafeUser) {
  if (actor.role !== 'ADMIN') throw forbidden();
}

function requireAdminOrManager(actor: SafeUser) {
  if (actor.role !== 'ADMIN' && actor.role !== 'MANAGER') throw forbidden();
}

function permanentDeleteBlockers(
  actor: SafeUser,
  target: Pick<UserDeletionTarget, 'id' | 'role' | 'isActive'>,
  facts: UserDeletionFacts,
): PermanentDeleteBlocker[] {
  const blockers: PermanentDeleteBlocker[] = [];
  if (actor.id === target.id) blockers.push('SELF');
  if (target.role === 'ADMIN' && target.isActive && facts.activeAdminCount <= 1) blockers.push('LAST_ADMIN');
  // U3-A: departure itself is operational history, even for legacy rows
  // without an audit event. Deletion must never substitute for address release.
  const departedStaff = target.role === 'STAFF' && !target.isActive;
  if (departedStaff || facts.hasBusinessHistory) blockers.push('HAS_BUSINESS_HISTORY');
  if (facts.hasActiveResponsibilities) blockers.push('HAS_ACTIVE_RESPONSIBILITIES');
  return blockers;
}

function withPermanentDeleteEligibility(
  user: SafeManagedUser,
  actor: SafeUser,
  facts: UserDeletionFacts,
): ManagedUserDetails {
  const blockers = permanentDeleteBlockers(actor, user, facts);
  return {
    ...user,
    canPermanentlyDelete: blockers.length === 0,
    permanentDeleteBlockers: blockers,
  };
}

function cleanRequired(value: string, field: string) {
  const cleaned = value.trim();
  if (!cleaned) throw new AppError('VALIDATION_ERROR', 400, `${field} alanı zorunludur.`);
  return cleaned;
}

function audit(
  actor: SafeUser,
  subjectType: 'USER' | 'STAFF_PROFILE',
  subjectId: string,
  eventType: AppendAuditInput['eventType'],
  oldValue: Record<string, unknown> | null,
  newValue: Record<string, unknown> | null,
): AppendAuditInput {
  return {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    subjectType,
    subjectId,
    eventType,
    oldValue,
    newValue,
    metadata: {},
  };
}

function withCounters(
  profile: StaffProfileDetails,
  summary: StaffOperationalSummary,
): StaffProfileSummary {
  return {
    ...profile,
    counters: {
      open: summary.counters.openJobCards,
      waitingApproval: summary.counters.waitingApproval,
      revisionRequested: summary.counters.revisionRequested,
      completedThisMonth: summary.counters.completedInPeriod,
      overdue: summary.counters.overdueJobCards,
    },
  };
}

export class PeopleService {
  private readonly jobHistoryReadPort?: JobHistoryReadPort;
  private readonly weeklyReportHistoryReadPort?: WeeklyReportHistoryReadPort;
  private readonly now: () => Date;

  constructor(
    private readonly repository: PeopleRepository,
    private readonly credentials: CredentialPreparation,
    private readonly staffSummaries: StaffOperationalSummaryPort,
    historyOrNow?: JobHistoryReadPort | (() => Date),
    weeklyReportHistoryReadPort?: WeeklyReportHistoryReadPort,
    now?: () => Date,
  ) {
    if (typeof historyOrNow === 'function') {
      this.now = historyOrNow;
      this.jobHistoryReadPort = undefined;
    } else {
      this.jobHistoryReadPort = historyOrNow;
      this.now = now ?? (() => new Date());
    }
    this.weeklyReportHistoryReadPort = weeklyReportHistoryReadPort;
  }

  async listUsers(actor: SafeUser) {
    requireAdmin(actor);
    return this.repository.listUsers(actor.organizationId);
  }

  async getUser(actor: SafeUser, userId: string) {
    requireAdmin(actor);
    const user = await this.repository.getUser(actor.organizationId, userId);
    if (!user) throw userNotFound();
    const facts = await this.repository.getUserDeletionFacts(actor.organizationId, userId);
    if (!facts) throw userNotFound();
    return withPermanentDeleteEligibility(user, actor, facts);
  }

  async createUser(actor: SafeUser, input: CreateUserInput) {
    requireAdmin(actor);
    if (input.role === 'STAFF' && !input.staffProfile) {
      throw new AppError('STAFF_PROFILE_REQUIRED', 400, 'Personel profili zorunludur.');
    }
    if (input.role !== 'STAFF' && input.staffProfile) {
      throw new AppError('STAFF_PROFILE_NOT_ALLOWED', 400, 'Bu rol için personel profili oluşturulamaz.');
    }
    this.credentials.validateNewPassword(input.temporaryPassword);
    const passwordHash = await this.credentials.hashPassword(input.temporaryPassword);
    const normalizedEmail = cleanRequired(input.email, 'email').toLowerCase();
    const name = cleanRequired(input.name, 'name');

    try {
      return await this.repository.execute(async (tx) => {
        const sourceId = input.reassignEmailFromUserId;
        if (sourceId !== undefined) {
          const currentActor = await tx.lockUser(actor.organizationId, actor.id);
          if (!currentActor?.isActive || currentActor.role !== 'ADMIN') throw forbidden();
          if (!await tx.consumeDepartedEmail(actor.organizationId, sourceId, normalizedEmail)) {
            throw new AppError('EMAIL_REALLOCATION_UNAVAILABLE', 409, 'Bu e-posta adresi yeniden tahsis edilemiyor.');
          }
        } else if (await tx.findUserByEmail(normalizedEmail)) {
          throw new AppError('EMAIL_ALREADY_EXISTS', 409, 'Bu e-posta adresi zaten kullanılıyor.');
        }
        if (input.staffProfile?.managerUserId) {
          await this.requireEligibleManager(tx, actor.organizationId, input.staffProfile.managerUserId);
        }
        const created = await tx.createUser({
          organizationId: actor.organizationId, name, email: normalizedEmail, passwordHash,
          role: input.role, mustChangePassword: true,
        });
        if (input.role === 'STAFF') {
          await tx.createStaffProfile({ organizationId: actor.organizationId, userId: created.id,
            ...this.cleanProfile(input.staffProfile!) });
        }
        const creation = audit(actor, 'USER', created.id, 'USER_CREATED', null,
          { name: created.name, email: created.email, role: created.role, isActive: created.isActive });
        if (sourceId !== undefined) creation.metadata.reassignEmailFromUserId = sourceId;
        await tx.appendAudit(creation);
        return safe(created);
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new AppError('EMAIL_ALREADY_EXISTS', 409, 'Bu e-posta adresi zaten kullanılıyor.');
      }
      throw error;
    }
  }

  async updateUser(actor: SafeUser, userId: string, input: { expectedVersion: number; name: string }) {
    requireAdmin(actor);
    return this.repository.execute(async (tx) => {
      const target = await this.requireUser(tx, actor, userId);
      rejectDepartedStaff(target);
      const updated = await tx.updateUserName(target.id, input.expectedVersion, cleanRequired(input.name, 'name'));
      if (!updated) throw userVersionConflict();
      return safe(updated);
    });
  }

  async changeRole(actor: SafeUser, userId: string, input: { expectedVersion: number; role: 'ADMIN' | 'MANAGER' }) {
    requireAdmin(actor);
    if (actor.id === userId) throw new AppError('SELF_ROLE_CHANGE_FORBIDDEN', 409, 'Kendi rolünüzü değiştiremezsiniz.');
    return this.repository.execute(async (tx) => {
      await tx.lockActiveAdmins(actor.organizationId);
      const target = await this.requireUser(tx, actor, userId);
      if (target.version !== input.expectedVersion) throw userVersionConflict();
      if (target.role === 'STAFF') throw new AppError('STAFF_ROLE_CHANGE_NOT_SUPPORTED', 409, 'Personel rolü dönüşümü bu sürümde desteklenmiyor.');
      if (target.role === input.role) return safe(target);
      if (target.role === 'ADMIN' && target.isActive && await tx.countActiveAdmins(actor.organizationId) <= 1) {
        throw new AppError('LAST_ACTIVE_ADMIN_REQUIRED', 409, 'En az bir aktif sistem yöneticisi bulunmalıdır.');
      }
      if (target.role === 'MANAGER' && await tx.hasAssignedActiveStaff(target.id)) {
        throw new AppError('MANAGER_HAS_ASSIGNED_STAFF', 409, 'Yöneticiye bağlı aktif personel bulunuyor.');
      }
      const updated = await tx.changeRole(target.id, input.expectedVersion, input.role);
      if (!updated) throw userVersionConflict();
      await tx.appendAudit(audit(actor, 'USER', target.id, 'USER_ROLE_CHANGED', { role: target.role }, { role: updated.role }));
      return safe(updated);
    });
  }

  activate(actor: SafeUser, userId: string, expectedVersion: number) {
    requireAdmin(actor);
    return this.setActive(actor, userId, expectedVersion, true);
  }

  deactivate(actor: SafeUser, userId: string, expectedVersion: number) {
    requireAdmin(actor);
    if (actor.id === userId) throw new AppError('SELF_DEACTIVATION_FORBIDDEN', 409, 'Kendi hesabınızı pasifleştiremezsiniz.');
    return this.setActive(actor, userId, expectedVersion, false);
  }

  private async setActive(actor: SafeUser, userId: string, expectedVersion: number, active: boolean) {
    return this.repository.execute(async (tx) => {
      await tx.lockActiveAdmins(actor.organizationId);
      const target = await this.requireUser(tx, actor, userId);
      if (target.version !== expectedVersion) throw userVersionConflict();
      if (target.isActive === active) return safe(target);
      if (active && target.role === 'STAFF') {
        throw new AppError('OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN', 409, 'Ayrılan personel yeniden etkinleştirilemez.');
      }
      if (!active) {
        if (target.role === 'STAFF') {
          throw new AppError('OFFBOARDING_REQUIRED', 409, 'Personel pasifleştirme işlemi offboarding akışıyla yapılmalıdır.');
        }
        if (target.role === 'ADMIN' && await tx.countActiveAdmins(actor.organizationId) <= 1) {
          throw new AppError('LAST_ACTIVE_ADMIN_REQUIRED', 409, 'En az bir aktif sistem yöneticisi bulunmalıdır.');
        }
        if (target.role === 'MANAGER' && await tx.hasAssignedActiveStaff(target.id)) {
          throw new AppError('MANAGER_HAS_ASSIGNED_STAFF', 409, 'Yöneticiye bağlı aktif personel bulunuyor.');
        }
      }
      const updated = await tx.setActive(target.id, expectedVersion, active);
      if (!updated) throw userVersionConflict();
      if (!active) await tx.revokeAllSessions(target.id, this.now());
      await tx.appendAudit(audit(actor, 'USER', target.id, active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        { isActive: target.isActive }, { isActive: updated.isActive }));
      return safe(updated);
    });
  }

  async deleteUser(actor: SafeUser, userId: string, expectedVersion?: number): Promise<void> {
    requireAdmin(actor);
    await this.repository.execute(async (tx) => {
      // Every operation that can remove the last active Admin takes the same
      // ordered lock as role changes and deactivation.
      await tx.lockActiveAdmins(actor.organizationId);
      const target = await tx.lockUserForDeletion(actor.organizationId, userId);
      if (!target) throw userNotFound();
      if (expectedVersion !== undefined && target.version !== expectedVersion) throw userVersionConflict();

      const inspected = await tx.inspectUserDeletion(actor.organizationId, userId);
      if (!inspected) throw userNotFound();
      const facts: UserDeletionFacts = {
        ...inspected,
        activeAdminCount: await tx.countActiveAdmins(actor.organizationId),
      };
      const blockers = permanentDeleteBlockers(actor, target, facts);
      if (blockers.includes('SELF')) {
        throw new AppError('SELF_DELETE_FORBIDDEN', 409, 'Kendi hesabınızı kalıcı olarak silemezsiniz.', { blockers });
      }
      if (blockers.includes('LAST_ADMIN')) {
        throw new AppError('LAST_ACTIVE_ADMIN_REQUIRED', 409, 'En az bir aktif sistem yöneticisi bulunmalıdır.', { blockers });
      }
      const businessBlockers = blockers.filter((blocker) =>
        blocker === 'HAS_BUSINESS_HISTORY' || blocker === 'HAS_ACTIVE_RESPONSIBILITIES');
      if (businessBlockers.length > 0) {
        throw new AppError(
          'USER_PERMANENT_DELETE_BLOCKED',
          409,
          'Bu kullanıcıya ait operasyon geçmişi veya aktif sorumluluklar bulunduğu için kalıcı silme yapılamaz.',
          { blockers: businessBlockers },
        );
      }

      await tx.detachTechnicalAuditActors(actor.organizationId, target.id);
      await tx.deleteTechnicalUserDependencies(actor.organizationId, target.id);
      await tx.appendAudit({
        organizationId: actor.organizationId,
        actorUserId: actor.id,
        subjectType: 'USER',
        subjectId: target.id,
        eventType: 'USER_DELETED',
        oldValue: {
          id: target.id,
          name: target.name,
          email: target.email,
          role: target.role,
          isActive: target.isActive,
          version: target.version,
        },
        newValue: null,
        metadata: { deletionMode: 'PERMANENT' },
      });
      await tx.deleteStaffProfile(actor.organizationId, target.id);
      if (!await tx.deleteUser(actor.organizationId, target.id)) throw userVersionConflict();
    });
  }

  async resetPassword(actor: SafeUser, userId: string, input: { expectedVersion: number; temporaryPassword: string }) {
    requireAdmin(actor);
    this.credentials.validateNewPassword(input.temporaryPassword);
    return this.repository.execute(async (tx) => {
      const target = await this.requireUser(tx, actor, userId);
      rejectDepartedStaff(target);
      if (target.version !== input.expectedVersion) throw userVersionConflict();
      const updated = await tx.resetTemporaryPassword(target.id, input.expectedVersion, input.temporaryPassword, this.now());
      if (!updated) throw userVersionConflict();
      await tx.appendAudit(audit(actor, 'USER', target.id, 'USER_PASSWORD_RESET', null,
        { mustChangePassword: true }));
      return safe(updated);
    });
  }

  /**
   * PL-03B: self or organization ADMIN may replace an active user’s photo. Content-addressed
   * idempotency (same bytes → same sha256 → same state) replaces
   * `clientActionId`, and the user row lock serializes concurrent uploads
   * (and offboarding) so the last committed photo wins with its own audit
   * row; an inactive user is rejected after the lock. Only sha256,
   * contentType and byteSize are audited — never the image bytes.
   */
  async putUserAvatar(
    actor: SafeUser,
    userId: string,
    input: { contentType: string; bytes: Buffer },
  ): Promise<{ avatarVersion: string }> {
    if (actor.id !== userId && actor.role !== 'ADMIN') throw forbidden();
    const validated = validateAvatarImage(input.contentType, input.bytes);
    const sha256 = createHash('sha256').update(input.bytes).digest('hex');
    const byteSize = input.bytes.length;

    return this.repository.execute(async (tx) => {
      // The user row lock (FOR UPDATE) is the one offboarding takes before it
      // deactivates the user and deletes the photo. Re-checking `isActive`
      // after that lock means a PUT that waited behind a committed
      // offboarding cannot recreate the photo (PR #643 review P2-1).
      const target = await this.requireUser(tx, actor, userId);
      if (!target.isActive) throw userInactive();
      const current = await tx.lockUserAvatar(actor.organizationId, userId);
      if (current?.sha256 === sha256) return { avatarVersion: sha256 };

      await tx.upsertUserAvatar({
        organizationId: actor.organizationId,
        userId,
        contentType: validated.contentType,
        image: input.bytes,
        byteSize,
        sha256,
      });
      await tx.appendAudit(audit(actor, 'USER', userId, 'USER_AVATAR_SET',
        current ? { sha256: current.sha256, contentType: current.contentType, byteSize: current.byteSize } : null,
        { sha256, contentType: validated.contentType, byteSize }));
      return { avatarVersion: sha256 };
    });
  }

  /**
   * The user themself, or an ADMIN of the same organization. Deleting a
   * missing photo is a no-op with no audit row, so a replay cannot create a
   * duplicate side effect.
   */
  async deleteUserAvatar(actor: SafeUser, userId: string): Promise<void> {
    if (actor.id !== userId && actor.role !== 'ADMIN') throw forbidden();
    await this.repository.execute(async (tx) => {
      await this.requireUser(tx, actor, userId);
      const current = await tx.lockUserAvatar(actor.organizationId, userId);
      if (!current) return;

      await tx.deleteUserAvatar(actor.organizationId, userId);
      await tx.appendAudit(audit(actor, 'USER', userId, 'USER_AVATAR_REMOVED',
        { sha256: current.sha256, contentType: current.contentType, byteSize: current.byteSize }, null));
    });
  }

  /**
   * Any authenticated user of the same organization may read a photo (D3).
   * Another organization's user and a user without a photo are the same
   * not-found answer, so the endpoint reveals no cross-tenant existence.
   */
  async getUserAvatar(actor: SafeUser, userId: string): Promise<UserAvatarImage> {
    const avatar = await this.repository.getUserAvatar(actor.organizationId, userId);
    if (!avatar) throw avatarNotFound();
    return avatar;
  }

  async listStaff(actor: SafeUser, status: StaffStatusFilter) {
    requireAdminOrManager(actor);
    if (actor.role === 'MANAGER' && status !== 'active') throw forbidden();
    const requestTime = this.now();
    const profiles = await this.repository.listStaffProfiles(actor.organizationId, status);
    const summaries = await this.staffSummaries.getMany({
      organizationId: actor.organizationId,
      staffUserIds: profiles.map((profile) => profile.user.id),
      requestedRange: null,
      requestTime,
    });
    return profiles.map((profile) => {
      const summary = summaries.get(profile.user.id);
      if (!summary) throw new Error(`Missing Staff summary for ${profile.user.id}`);
      return withCounters(profile, summary);
    });
  }

  async getOwnStaffProfile(actor: SafeUser) {
    if (actor.role !== 'STAFF') throw forbidden();
    return this.loadStaffProfile(actor.organizationId, actor.id, this.now());
  }

  async getStaffProfile(actor: SafeUser, userId: string) {
    requireAdminOrManager(actor);
    return this.loadStaffProfile(actor.organizationId, userId, this.now());
  }

  async listOwnStaffJobHistory(
    actor: SafeUser,
    input: StaffJobHistoryInput,
  ): Promise<PaginatedJobHistory> {
    if (!this.jobHistoryReadPort) {
      throw new AppError('HISTORY_UNAVAILABLE', 404, 'İş geçmişi kullanılamıyor.');
    }
    return this.jobHistoryReadPort.listStaffJobHistory({
      organizationId: actor.organizationId,
      targetUserId: actor.id,
      actor: { id: actor.id, organizationId: actor.organizationId, role: actor.role },
      ...input,
    });
  }

  async listStaffJobHistory(
    actor: SafeUser,
    userId: string,
    input: StaffJobHistoryInput,
  ): Promise<PaginatedJobHistory> {
    if (actor.role === 'STAFF') throw profileNotFound();
    requireAdminOrManager(actor);
    if (!this.jobHistoryReadPort) {
      throw new AppError('HISTORY_UNAVAILABLE', 404, 'İş geçmişi kullanılamıyor.');
    }
    if (!await this.repository.getStaffProfile(actor.organizationId, userId)) throw profileNotFound();
    return this.jobHistoryReadPort.listStaffJobHistory({
      organizationId: actor.organizationId,
      targetUserId: userId,
      actor: { id: actor.id, organizationId: actor.organizationId, role: actor.role },
      ...input,
    });
  }

  /**
   * Own Weekly Report history. Only a STAFF user owns weekly reports, so the
   * self endpoint is STAFF-scoped (mirrors `getOwnStaffProfile`). The actor id
   * is the target; no client-supplied id is ever trusted here.
   */
  async listOwnStaffWeeklyReports(
    actor: SafeUser,
    input: StaffWeeklyReportHistoryInput,
  ): Promise<PaginatedWeeklyReportHistory> {
    if (actor.role !== 'STAFF') throw forbidden();
    if (!this.weeklyReportHistoryReadPort) {
      throw new AppError('WEEKLY_REPORT_HISTORY_UNAVAILABLE', 404, 'Haftalık rapor geçmişi kullanılamıyor.');
    }
    return this.weeklyReportHistoryReadPort.listForStaff({
      organizationId: actor.organizationId,
      targetUserId: actor.id,
      actor: { id: actor.id, organizationId: actor.organizationId, role: actor.role },
      ...input,
    });
  }

  /**
   * Another staff member's Weekly Report history for ADMIN/MANAGER. A STAFF
   * caller is concealed as not-found (same rule as the job history read), and
   * the target must be a real staff profile in the actor's organization.
   */
  async listStaffWeeklyReports(
    actor: SafeUser,
    userId: string,
    input: StaffWeeklyReportHistoryInput,
  ): Promise<PaginatedWeeklyReportHistory> {
    if (actor.role === 'STAFF') throw profileNotFound();
    requireAdminOrManager(actor);
    if (!this.weeklyReportHistoryReadPort) {
      throw new AppError('WEEKLY_REPORT_HISTORY_UNAVAILABLE', 404, 'Haftalık rapor geçmişi kullanılamıyor.');
    }
    if (!await this.repository.getStaffProfile(actor.organizationId, userId)) throw profileNotFound();
    return this.weeklyReportHistoryReadPort.listForStaff({
      organizationId: actor.organizationId,
      targetUserId: userId,
      actor: { id: actor.id, organizationId: actor.organizationId, role: actor.role },
      ...input,
    });
  }

  async updateStaffProfile(actor: SafeUser, userId: string, input: UpdateStaffProfileInput) {
    requireAdminOrManager(actor);
    await this.repository.execute(async (tx) => {
      const targetUser = await this.requireUser(tx, actor, userId);
      rejectDepartedStaff(targetUser);
      if (targetUser.role !== 'STAFF') throw profileNotFound();
      const current = await tx.lockStaffProfile(actor.organizationId, userId);
      if (!current) throw profileNotFound();
      if (current.version !== input.expectedVersion) throw profileVersionConflict();
      const cleaned = this.cleanProfile(input);
      if (cleaned.managerUserId) await this.requireEligibleManager(tx, actor.organizationId, cleaned.managerUserId);
      const updated = await tx.updateStaffProfile({ organizationId: actor.organizationId, userId,
        expectedVersion: input.expectedVersion, ...cleaned });
      if (!updated) throw profileVersionConflict();
      const fieldsChanged = current.title !== updated.title || current.phone !== updated.phone || current.region !== updated.region;
      if (fieldsChanged) await tx.appendAudit(audit(actor, 'STAFF_PROFILE', current.id, 'STAFF_PROFILE_UPDATED',
        { title: current.title, phone: current.phone, region: current.region },
        { title: updated.title, phone: updated.phone, region: updated.region }));
      if (current.managerUserId !== updated.managerUserId) await tx.appendAudit(audit(actor, 'STAFF_PROFILE', current.id, 'STAFF_MANAGER_CHANGED',
        { managerUserId: current.managerUserId }, { managerUserId: updated.managerUserId }));
    });
    return this.loadStaffProfile(actor.organizationId, userId, this.now());
  }

  private async loadStaffProfile(organizationId: string, userId: string, requestTime: Date) {
    const profile = await this.repository.getStaffProfile(organizationId, userId);
    if (!profile) throw profileNotFound();
    const summary = await this.staffSummaries.getOne({
      organizationId,
      staffUserId: userId,
      requestedRange: null,
      requestTime,
    });
    if (!summary) throw profileNotFound();
    return withCounters(profile, summary);
  }

  private async requireUser(tx: PeopleTransaction, actor: SafeUser, userId: string) {
    return (await tx.lockUser(actor.organizationId, userId)) ?? Promise.reject(userNotFound());
  }

  private async requireEligibleManager(tx: PeopleTransaction, organizationId: string, managerUserId: string) {
    const manager = await tx.lockUser(organizationId, managerUserId);
    if (!manager || manager.role !== 'MANAGER' || !manager.isActive) {
      throw new AppError('MANAGER_NOT_ELIGIBLE', 400, 'Seçilen yönetici uygun değil.');
    }
  }

  private cleanProfile(input: StaffProfileInput) {
    const clean = (value: string | null) => value?.trim() || null;
    return { title: clean(input.title), phone: clean(input.phone), region: clean(input.region), managerUserId: input.managerUserId };
  }
}
