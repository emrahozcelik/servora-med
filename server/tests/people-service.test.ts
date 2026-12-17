import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { PeopleService } from '../src/modules/people/service.js';
import type { PeopleRepository, PeopleTransaction } from '../src/modules/people/repository.js';
import type {
  AppendAuditInput,
  ManagedUserRecord,
  StaffProfileRecord,
  StaffProfileDetails,
  StaffProfileSummary,
  UserAvatarImage,
} from '../src/modules/people/types.js';
import { jpegAvatarBytes, webpAvatarBytes } from './avatar-fixtures.js';

const now = new Date('2026-07-12T08:00:00.000Z');
const user = (overrides: Partial<ManagedUserRecord> = {}): ManagedUserRecord => ({
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'staff@example.com',
  passwordHash: 'hash', role: 'STAFF', mustChangePassword: true, isActive: true,
  version: 1, avatarVersion: null, lastLoginAt: null, createdAt: now, updatedAt: now, ...overrides,
});
const profile = (overrides: Partial<StaffProfileRecord> = {}): StaffProfileRecord => ({
  id: 'profile-1', organizationId: 'org-1', userId: 'staff-1', title: null,
  phone: null, region: null, managerUserId: null, version: 1,
  createdAt: now, updatedAt: now, ...overrides,
});
const summary = (record = user(), staff = profile()): StaffProfileSummary => {
  const { passwordHash: _passwordHash, ...safe } = record;
  return { id: staff.id, user: safe, title: staff.title, phone: staff.phone, region: staff.region,
    managerUserId: staff.managerUserId, managerName: null, version: staff.version,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 } };
};

const details = (record = user(), staff = profile()): StaffProfileDetails => {
  const { counters: _counters, ...result } = summary(record, staff);
  return result;
};

class MemoryPeopleRepository implements PeopleRepository {
  users = [
    user({ id: 'admin-1', name: 'Admin', email: 'admin@example.com', role: 'ADMIN', mustChangePassword: false }),
    user({ id: 'manager-1', name: 'Manager', email: 'manager@example.com', role: 'MANAGER', mustChangePassword: false }),
    user(),
  ];
  profiles = [profile()];
  audits: AppendAuditInput[] = [];
  avatars = new Map<string, UserAvatarImage>();
  activeJobCards = false;
  assignedStaff = false;
  activeAdminCount = 1;
  revoked: string[] = [];
  customerAssignments = [{ customerId: 'customer-active', staffUserId: 'staff-1' }, { customerId: 'customer-inactive', staffUserId: 'staff-1' }];
  cleanupCalls: string[] = [];
  failAudit = false;
  deletionHistory = new Set<string>();
  deletionResponsibilities = new Set<string>();

  async execute<T>(work: (tx: PeopleTransaction) => Promise<T>) {
    const usersBefore = structuredClone(this.users); const profilesBefore = structuredClone(this.profiles);
    const assignmentsBefore = structuredClone(this.customerAssignments);
    const avatarsBefore = structuredClone(this.avatars);
    const auditCount = this.audits.length; const revokedCount = this.revoked.length;
    const tx = this.transaction();
    try { return await work(tx); } catch (error) {
      this.users = usersBefore; this.profiles = profilesBefore;
      this.customerAssignments = assignmentsBefore; this.avatars = avatarsBefore;
      this.audits.splice(auditCount); this.revoked.splice(revokedCount); throw error;
    }
  }
  async listUsers(org: string) { return this.users.filter((item) => item.organizationId === org).map(({ passwordHash: _, ...safe }) => safe); }
  async getUser(org: string, id: string) { const found = this.users.find((item) => item.organizationId === org && item.id === id); if (!found) return null; const { passwordHash: _, ...safe } = found; return safe; }
  async getUserDeletionFacts(org: string, id: string) {
    return this.execute(async (tx) => {
      await tx.lockActiveAdmins(org);
      const target = await tx.lockUserForDeletion(org, id);
      if (!target) return null;
      const inspected = await tx.inspectUserDeletion(org, id);
      return inspected ? { ...inspected, activeAdminCount: await tx.countActiveAdmins(org) } : null;
    });
  }
  async getStaffProfile(org: string, id: string) {
    const foundUser = this.users.find((item) => item.organizationId === org && item.id === id);
    const foundProfile = this.profiles.find((item) => item.organizationId === org && item.userId === id);
    return foundUser && foundProfile ? details(foundUser, foundProfile) : null;
  }
  async listStaffProfiles(org: string, status: 'active' | 'inactive' | 'all') {
    return this.profiles.flatMap((item) => {
      const found = this.users.find((entry) => entry.id === item.userId && entry.organizationId === org);
      return found && (status === 'all' || found.isActive === (status === 'active')) ? [details(found, item)] : [];
    });
  }
  async getUserAvatar(org: string, id: string) {
    const found = this.avatars.get(id);
    return found && found.organizationId === org ? structuredClone(found) : null;
  }

  private transaction(): PeopleTransaction {
    return {
      lockUser: async (org, id) => this.users.find((item) => item.organizationId === org && item.id === id) ?? null,
      lockActiveAdmins: async () => undefined,
      lockUserForDeletion: async (org, id) => {
        const found = this.users.find((item) => item.organizationId === org && item.id === id);
        return found ? { ...found } : null;
      },
      inspectUserDeletion: async (org, id) => {
        const found = this.users.find((item) => item.organizationId === org && item.id === id);
        if (!found) return null;
        const assigned = this.customerAssignments.some((item) => item.staffUserId === id);
        return {
          hasBusinessHistory: this.deletionHistory.has(id) || this.activeJobCards,
          hasActiveResponsibilities: this.deletionResponsibilities.has(id) || assigned || this.activeJobCards || this.assignedStaff,
        };
      },
      consumeDepartedEmail: async () => false,
      findUserByEmail: async (email) => this.users.find((item) => item.email === email) ?? null,
      lockStaffProfile: async (org, id) => this.profiles.find((item) => item.organizationId === org && item.userId === id) ?? null,
      createUser: async (input) => { const created = user({ ...input, id: `user-${this.users.length + 1}`, version: 1 }); this.users.push(created); return created; },
      createStaffProfile: async (input) => { const created = profile({ ...input, id: `profile-${this.profiles.length + 1}` }); this.profiles.push(created); return created; },
      updateUserName: async (id, version, name) => this.updateUser(id, version, { name }),
      changeRole: async (id, version, role) => this.updateUser(id, version, { role }),
      setActive: async (id, version, isActive) => this.updateUser(id, version, { isActive }),
      updateStaffProfile: async (input) => {
        const index = this.profiles.findIndex((item) => item.organizationId === input.organizationId && item.userId === input.userId && item.version === input.expectedVersion);
        if (index < 0) return null;
        const updated = { ...this.profiles[index]!, ...input, version: input.expectedVersion + 1, updatedAt: now };
        this.profiles[index] = updated; return updated;
      },
      countActiveAdmins: async () => this.activeAdminCount,
      hasActiveJobCards: async () => this.activeJobCards,
      hasAssignedActiveStaff: async () => this.assignedStaff,
      resetTemporaryPassword: async (id, version) => this.updateUser(id, version, { mustChangePassword: true }),
      revokeAllSessions: async (id) => { this.revoked.push(id); },
      clearCustomerAssignments: async (input) => {
        this.cleanupCalls.push(input.staffUserId);
        this.customerAssignments = this.customerAssignments.filter((item) => item.staffUserId !== input.staffUserId);
        return [{ customerId: 'customer-active', nextVersion: 2 }, { customerId: 'customer-inactive', nextVersion: 2 }];
      },
      detachTechnicalAuditActors: async () => undefined,
      deleteTechnicalUserDependencies: async () => undefined,
      deleteStaffProfile: async (org, id) => {
        this.profiles = this.profiles.filter((item) => !(item.organizationId === org && item.userId === id));
      },
      deleteUser: async (org, id) => {
        const before = this.users.length;
        this.users = this.users.filter((item) => !(item.organizationId === org && item.id === id));
        this.avatars.delete(id);
        return this.users.length !== before;
      },
      lockUserAvatar: async (org, id) => {
        const found = this.avatars.get(id);
        return found && found.organizationId === org
          ? {
            organizationId: found.organizationId, userId: found.userId, contentType: found.contentType,
            byteSize: found.byteSize, sha256: found.sha256,
          }
          : null;
      },
      upsertUserAvatar: async (input) => { this.avatars.set(input.userId, structuredClone(input)); },
      deleteUserAvatar: async (org, id) => {
        const found = this.avatars.get(id);
        return found && found.organizationId === org ? this.avatars.delete(id) : false;
      },
      appendAudit: async (input) => { if (this.failAudit) throw new Error('audit failed'); this.audits.push(input); },
    };
  }

  private updateUser(id: string, version: number, fields: Partial<ManagedUserRecord>) {
    const index = this.users.findIndex((item) => item.id === id && item.version === version);
    if (index < 0) return null;
    this.users[index] = { ...this.users[index]!, ...fields, version: version + 1, updatedAt: now };
    return this.users[index]!;
  }
}

const admin = { id: 'admin-1', organizationId: 'org-1', name: 'Admin', email: 'admin@example.com', role: 'ADMIN' as const, mustChangePassword: false };
const manager = { ...admin, id: 'manager-1', role: 'MANAGER' as const };
const staff = { ...admin, id: 'staff-1', role: 'STAFF' as const };
const credentials = { validateNewPassword: () => undefined, hashPassword: async () => 'temporary-hash' };
const staffSummaries = {
  getOne: async ({ staffUserId }: { staffUserId: string }) => ({
    staffUserId,
    range: { from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Istanbul' },
    counters: { openJobCards: 0, waitingApproval: 0, revisionRequested: 0, overdueJobCards: 0, completedInPeriod: 0 },
  }),
  getMany: async ({ staffUserIds }: { staffUserIds: readonly string[] }) => new Map(staffUserIds.map((staffUserId) => [staffUserId, {
    staffUserId,
    range: { from: '2026-07-01', to: '2026-07-31', timezone: 'Europe/Istanbul' },
    counters: { openJobCards: 0, waitingApproval: 0, revisionRequested: 0, overdueJobCards: 0, completedInPeriod: 0 },
  }])),
};
const service = (repository = new MemoryPeopleRepository()) => ({
  repository,
  service: new PeopleService(repository, credentials, staffSummaries, () => now),
});

function pristineRepository() {
  const repository = new MemoryPeopleRepository();
  repository.customerAssignments = [];
  return repository;
}

describe('PeopleService policy', () => {
  it('allows only Admin to list and create users', async () => {
    const { service: people } = service();
    await expect(people.listUsers(manager)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(people.createUser(staff, { name: 'Yeni', email: 'new@example.com', role: 'MANAGER', temporaryPassword: 'temporary-password' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('exposes the profile photo version on list and detail user payloads', async () => {
    const { repository, service: people } = service();
    const avatarVersion = 'b'.repeat(64);
    repository.users.find((item) => item.id === 'staff-1')!.avatarVersion = avatarVersion;
    await expect(people.listUsers(admin)).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'staff-1', avatarVersion }),
      expect.objectContaining({ id: 'manager-1', avatarVersion: null }),
    ]));
    await expect(people.getUser(admin, 'staff-1')).resolves.toMatchObject({ avatarVersion });
  });

  it('requires a Staff profile and forbids one for other roles', async () => {
    const { service: people } = service();
    await expect(people.createUser(admin, { name: 'Yeni', email: 'new@example.com', role: 'STAFF', temporaryPassword: 'temporary-password' }))
      .rejects.toMatchObject({ code: 'STAFF_PROFILE_REQUIRED' });
    await expect(people.createUser(admin, { name: 'Yeni', email: 'new@example.com', role: 'MANAGER', temporaryPassword: 'temporary-password',
      staffProfile: { title: null, phone: null, region: null, managerUserId: null } }))
      .rejects.toMatchObject({ code: 'STAFF_PROFILE_NOT_ALLOWED' });
  });

  it('creates Staff and profile atomically with one safe audit event', async () => {
    const { repository, service: people } = service();
    const created = await people.createUser(admin, { name: ' Yeni Personel ', email: 'NEW@EXAMPLE.COM', role: 'STAFF', temporaryPassword: 'temporary-password',
      staffProfile: { title: 'Uzman', phone: null, region: 'Marmara', managerUserId: 'manager-1' } });
    expect(created).toMatchObject({ name: 'Yeni Personel', email: 'new@example.com', role: 'STAFF', version: 1 });
    expect(repository.profiles).toHaveLength(2);
    expect(repository.audits).toEqual([expect.objectContaining({ eventType: 'USER_CREATED', actorUserId: 'admin-1' })]);
    expect(JSON.stringify(repository.audits)).not.toContain('temporary-password');
  });

  it('rejects duplicate email and ineligible Manager assignment', async () => {
    const { repository, service: people } = service();
    await expect(people.createUser(admin, { name: 'Tekrar', email: 'STAFF@example.com', role: 'STAFF', temporaryPassword: 'temporary-password',
      staffProfile: { title: null, phone: null, region: null, managerUserId: null } }))
      .rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
    repository.users.find((item) => item.id === 'manager-1')!.isActive = false;
    await expect(people.createUser(admin, { name: 'Yeni', email: 'new@example.com', role: 'STAFF', temporaryPassword: 'temporary-password',
      staffProfile: { title: null, phone: null, region: null, managerUserId: 'manager-1' } }))
      .rejects.toMatchObject({ code: 'MANAGER_NOT_ELIGIBLE' });
  });

  it('allows only Admin and Manager role changes and protects self and last Admin', async () => {
    const { repository, service: people } = service();
    await expect(people.changeRole(admin, 'staff-1', { expectedVersion: 1, role: 'MANAGER' }))
      .rejects.toMatchObject({ code: 'STAFF_ROLE_CHANGE_NOT_SUPPORTED' });
    await expect(people.changeRole(admin, 'admin-1', { expectedVersion: 1, role: 'MANAGER' }))
      .rejects.toMatchObject({ code: 'SELF_ROLE_CHANGE_FORBIDDEN' });
    repository.users.push(user({ id: 'admin-2', email: 'admin2@example.com', role: 'ADMIN' }));
    repository.activeAdminCount = 2;
    await expect(people.changeRole(admin, 'admin-2', { expectedVersion: 1, role: 'MANAGER' })).resolves.toMatchObject({ role: 'MANAGER', version: 2 });
  });

  it('requires Staff offboarding instead of allowing the legacy deactivation bypass', async () => {
    const { repository, service: people } = service();
    repository.activeJobCards = true;
    await expect(people.deactivate(admin, 'staff-1', 1)).rejects.toMatchObject({ code: 'OFFBOARDING_REQUIRED' });
    repository.activeJobCards = false;
    await expect(people.deactivate(admin, 'staff-1', 1)).rejects.toMatchObject({ code: 'OFFBOARDING_REQUIRED' });
    expect(repository.revoked).toEqual([]);
    expect(repository.cleanupCalls).toEqual([]);
    expect(repository.customerAssignments).toHaveLength(2);
    expect(repository.audits).toEqual([]);
  });

  it('rejects reactivating an offboarded Staff user without state change or audit', async () => {
    const { repository, service: people } = service();
    repository.users.find((item) => item.id === 'staff-1')!.isActive = false;
    await expect(people.activate(admin, 'staff-1', 1))
      .rejects.toMatchObject({ code: 'OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN', statusCode: 409 });
    expect(repository.users.find((item) => item.id === 'staff-1')).toMatchObject({ isActive: false, version: 1 });
    expect(repository.audits).toEqual([]);
  });

  it('still reactivates an inactive Manager and keeps activation of an active Staff idempotent', async () => {
    const { repository, service: people } = service();
    repository.users.find((item) => item.id === 'manager-1')!.isActive = false;
    await expect(people.activate(admin, 'manager-1', 1)).resolves.toMatchObject({ isActive: true, version: 2 });
    expect(repository.audits).toEqual([expect.objectContaining({ eventType: 'USER_ACTIVATED' })]);
    await expect(people.activate(admin, 'staff-1', 1)).resolves.toMatchObject({ isActive: true, version: 1 });
  });

  it('rolls back non-Staff state and sessions when audit fails', async () => {
    const { repository, service: people } = service(); repository.failAudit = true;
    await expect(people.deactivate(admin, 'manager-1', 1)).rejects.toThrow('audit failed');
    expect(repository.users.find((item) => item.id === 'manager-1')).toMatchObject({ isActive: true, version: 1 });
    expect(repository.revoked).toEqual([]);
    expect(repository.customerAssignments).toHaveLength(2);
  });

  it('blocks a Manager with assigned active Staff from role change or deactivation', async () => {
    const { repository, service: people } = service(); repository.assignedStaff = true;
    await expect(people.changeRole(admin, 'manager-1', { expectedVersion: 1, role: 'ADMIN' }))
      .rejects.toMatchObject({ code: 'MANAGER_HAS_ASSIGNED_STAFF' });
    await expect(people.deactivate(admin, 'manager-1', 1))
      .rejects.toMatchObject({ code: 'MANAGER_HAS_ASSIGNED_STAFF' });
  });

  it('returns version conflicts without audit side effects', async () => {
    const { repository, service: people } = service();
    await expect(people.updateUser(admin, 'manager-1', { expectedVersion: 99, name: 'Stale' }))
      .rejects.toMatchObject({ code: 'USER_VERSION_CONFLICT' });
    expect(repository.audits).toHaveLength(0);
  });

  it('derives permanent-delete eligibility from lifecycle facts', async () => {
    const repository = pristineRepository();
    const { service: people } = service(repository);
    await expect(people.getUser(admin, 'staff-1')).resolves.toMatchObject({
      id: 'staff-1', canPermanentlyDelete: true, permanentDeleteBlockers: [],
    });
    repository.deletionHistory.add('staff-1');
    await expect(people.getUser(admin, 'staff-1')).resolves.toMatchObject({
      canPermanentlyDelete: false, permanentDeleteBlockers: ['HAS_BUSINESS_HISTORY'],
    });
  });

  it.each([
    ['Staff', 'staff-1'],
    ['Manager', 'manager-1'],
  ])('allows an Admin to permanently delete a pristine %s user', async (_label, targetId) => {
    const repository = pristineRepository();
    const { service: people } = service(repository);
    await expect(people.deleteUser(admin, targetId, 1)).resolves.toBeUndefined();
    expect(repository.users.some((item) => item.id === targetId)).toBe(false);
    expect(repository.profiles.some((item) => item.userId === targetId)).toBe(false);
    expect(repository.audits).toEqual([expect.objectContaining({
      eventType: 'USER_DELETED', subjectId: targetId, actorUserId: 'admin-1',
      oldValue: expect.objectContaining({ id: targetId }),
    })]);
    expect(repository.audits[0]!.oldValue).not.toHaveProperty('dataClass');
  });

  it('allows permanent deletion of a pristine non-final Admin', async () => {
    const repository = pristineRepository();
    repository.users.push(user({ id: 'admin-2', name: 'Admin 2', email: 'admin2@example.com', role: 'ADMIN', mustChangePassword: false }));
    repository.activeAdminCount = 2;
    const { service: people } = service(repository);
    await expect(people.deleteUser(admin, 'admin-2', 1)).resolves.toBeUndefined();
    expect(repository.users.some((item) => item.id === 'admin-2')).toBe(false);
  });

  it('blocks self, final Admin, history, and active-responsibility deletion', async () => {
    const selfRepository = pristineRepository();
    const { service: selfPeople } = service(selfRepository);
    await expect(selfPeople.deleteUser(admin, 'admin-1', 1)).rejects.toMatchObject({ code: 'SELF_DELETE_FORBIDDEN' });

    const finalAdminRepository = pristineRepository();
    finalAdminRepository.users.push(user({ id: 'admin-2', name: 'Admin 2', email: 'admin2@example.com', role: 'ADMIN', mustChangePassword: false }));
    finalAdminRepository.activeAdminCount = 1;
    const { service: finalAdminPeople } = service(finalAdminRepository);
    await expect(finalAdminPeople.deleteUser(admin, 'admin-2', 1)).rejects.toMatchObject({ code: 'LAST_ACTIVE_ADMIN_REQUIRED' });

    const historyRepository = pristineRepository();
    historyRepository.deletionHistory.add('staff-1');
    const { service: historyPeople } = service(historyRepository);
    await expect(historyPeople.deleteUser(admin, 'staff-1', 1)).rejects.toMatchObject({ code: 'USER_PERMANENT_DELETE_BLOCKED' });
    expect(historyRepository.users.some((item) => item.id === 'staff-1')).toBe(true);

    const responsibilityRepository = pristineRepository();
    responsibilityRepository.deletionResponsibilities.add('staff-1');
    const { service: responsibilityPeople } = service(responsibilityRepository);
    await expect(responsibilityPeople.deleteUser(admin, 'staff-1', 1)).rejects.toMatchObject({ code: 'USER_PERMANENT_DELETE_BLOCKED' });
  });

  it('keeps deletion atomic when the success audit cannot be written', async () => {
    const repository = pristineRepository();
    repository.failAudit = true;
    const { service: people } = service(repository);
    await expect(people.deleteUser(admin, 'staff-1', 1)).rejects.toThrow('audit failed');
    expect(repository.users.some((item) => item.id === 'staff-1')).toBe(true);
    expect(repository.profiles.some((item) => item.userId === 'staff-1')).toBe(true);
    expect(repository.audits).toEqual([]);
  });

  it('denies permanent deletion to non-Admin actors and isolates tenants', async () => {
    const repository = pristineRepository();
    repository.users.push(user({ id: 'foreign-user', organizationId: 'org-2', email: 'foreign@example.com' }));
    const { service: people } = service(repository);
    await expect(people.deleteUser(manager, 'staff-1', 1)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(people.deleteUser(admin, 'foreign-user', 1)).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
  });

  it('limits Staff to own profile and Manager to active profile lists', async () => {
    const { service: people } = service();
    await expect(people.getOwnStaffProfile(staff)).resolves.toMatchObject({ user: { id: 'staff-1' } });
    await expect(people.getStaffProfile(staff, 'staff-1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(people.listStaff(manager, 'inactive')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(people.listStaff(manager, 'active')).resolves.toHaveLength(1);
  });

  it('writes distinct profile and Manager audit events in one update', async () => {
    const { repository, service: people } = service();
    repository.users.push(user({ id: 'manager-2', email: 'manager2@example.com', role: 'MANAGER' }));
    await people.updateStaffProfile(manager, 'staff-1', { expectedVersion: 1, title: 'Kıdemli Uzman', phone: null, region: null, managerUserId: 'manager-2' });
    expect(repository.audits.map((item) => item.eventType)).toEqual(['STAFF_PROFILE_UPDATED', 'STAFF_MANAGER_CHANGED']);
  });
});

describe('PeopleService profile photo policy (PEOPLE-001)', () => {
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

  it('denies delegated manager uploads and permits self uploads', async () => {
    const { repository, service: people } = service();
    const bytes = webpAvatarBytes();
    await expect(people.putUserAvatar(manager, 'staff-1', { contentType: 'image/webp', bytes }))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(repository.avatars.size).toBe(0);
    expect(repository.audits).toEqual([]);

    await expect(people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes }))
      .resolves.toEqual({ avatarVersion: sha(bytes) });
    expect(repository.avatars.get('staff-1')).toMatchObject({
      contentType: 'image/webp', byteSize: bytes.length, sha256: sha(bytes),
    });
  });

  it('forbids a Manager or Staff from removing another user photo', async () => {
    const { repository, service: people } = service();
    const bytes = webpAvatarBytes();
    await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes });
    const auditsAfterUpload = repository.audits.length;

    await expect(people.deleteUserAvatar(manager, 'staff-1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(people.deleteUserAvatar({ ...staff, id: 'manager-1' }, 'staff-1'))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repository.avatars.size).toBe(1);
    expect(repository.audits).toHaveLength(auditsAfterUpload);
  });

  it('lets an Admin remove another user photo in the same organization', async () => {
    const { repository, service: people } = service();
    const bytes = webpAvatarBytes();
    await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes });
    await expect(people.deleteUserAvatar(admin, 'staff-1')).resolves.toBeUndefined();
    expect(repository.avatars.size).toBe(0);
    expect(repository.audits.at(-1)).toMatchObject({
      eventType: 'USER_AVATAR_REMOVED', subjectType: 'USER', subjectId: 'staff-1', actorUserId: 'admin-1',
      oldValue: { sha256: sha(bytes), contentType: 'image/webp', byteSize: bytes.length }, newValue: null,
    });
  });

  it('conceals another organization user as not found', async () => {
    const { repository, service: people } = service();
    repository.users.push(user({ id: 'foreign-user', organizationId: 'org-2', email: 'foreign@example.com' }));
    repository.avatars.set('foreign-user', {
      organizationId: 'org-2', userId: 'foreign-user', contentType: 'image/webp',
      byteSize: 4, sha256: 'b'.repeat(64), image: Buffer.from([1, 2, 3, 4]),
    });
    await expect(people.deleteUserAvatar(admin, 'foreign-user')).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
    await expect(people.getUserAvatar(admin, 'foreign-user')).rejects.toMatchObject({ code: 'AVATAR_NOT_FOUND' });
    await expect(people.putUserAvatar(staff, 'foreign-user', { contentType: 'image/webp', bytes: webpAvatarBytes() }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(repository.avatars.has('foreign-user')).toBe(true);
  });

  it('treats an identical replay as a no-op with no audit row', async () => {
    const { repository, service: people } = service();
    const bytes = jpegAvatarBytes();
    const first = await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/jpeg', bytes });
    const second = await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/jpeg', bytes });
    expect(second).toEqual(first);
    expect(repository.audits).toHaveLength(1);
    expect(repository.audits[0]).toMatchObject({
      eventType: 'USER_AVATAR_SET', oldValue: null,
      newValue: { sha256: sha(bytes), contentType: 'image/jpeg', byteSize: bytes.length },
    });
  });

  it('replaces a different photo and audits only metadata, never the bytes', async () => {
    const { repository, service: people } = service();
    const firstBytes = webpAvatarBytes();
    const secondBytes = jpegAvatarBytes(7);
    await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes: firstBytes });
    await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/jpeg', bytes: secondBytes });

    expect(repository.audits.map((item) => item.eventType)).toEqual(['USER_AVATAR_SET', 'USER_AVATAR_SET']);
    expect(repository.audits[1]).toMatchObject({
      oldValue: { sha256: sha(firstBytes), contentType: 'image/webp', byteSize: firstBytes.length },
      newValue: { sha256: sha(secondBytes), contentType: 'image/jpeg', byteSize: secondBytes.length },
    });
    for (const item of repository.audits) {
      expect(Object.keys(item.newValue ?? item.oldValue!).sort()).toEqual(['byteSize', 'contentType', 'sha256']);
    }
    const serialized = JSON.stringify(repository.audits);
    expect(serialized).not.toContain(firstBytes.toString('base64'));
    expect(serialized).not.toContain(firstBytes.toString('hex'));
    expect(serialized).not.toContain(secondBytes.toString('hex'));
  });

  it('rejects an invalid image before any write', async () => {
    const { repository, service: people } = service();
    await expect(people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes: jpegAvatarBytes() }))
      .rejects.toMatchObject({ code: 'AVATAR_INVALID_IMAGE', statusCode: 400 });
    expect(repository.avatars.size).toBe(0);
    expect(repository.audits).toEqual([]);
  });

  it('deletes a missing photo without an audit row', async () => {
    const { repository, service: people } = service();
    await expect(people.deleteUserAvatar(staff, 'staff-1')).resolves.toBeUndefined();
    expect(repository.audits).toEqual([]);
  });

  it('returns the stored photo to any authenticated user of the organization', async () => {
    const { service: people } = service();
    const bytes = webpAvatarBytes();
    await people.putUserAvatar(staff, 'staff-1', { contentType: 'image/webp', bytes });
    await expect(people.getUserAvatar(manager, 'staff-1')).resolves.toMatchObject({
      contentType: 'image/webp', sha256: sha(bytes), byteSize: bytes.length,
    });
    await expect(people.getUserAvatar(admin, 'staff-1')).resolves.toMatchObject({ sha256: sha(bytes) });
    await expect(people.getUserAvatar(admin, 'manager-1')).rejects.toMatchObject({ code: 'AVATAR_NOT_FOUND' });
  });
});
