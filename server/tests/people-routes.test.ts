import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppError, toErrorResponse } from '../src/errors/index.js';
import { AVATAR_MAX_BYTES } from '../src/modules/people/avatar-image.js';
import { peopleRoutes } from '../src/modules/people/routes.js';
import { jpegAvatarBytes, webpAvatarBytes } from './avatar-fixtures.js';

const apps: FastifyInstance[] = [];
const actor = { id: 'admin-1', organizationId: 'org-1', name: 'Admin', email: 'admin@example.com',
  role: 'ADMIN' as const, mustChangePassword: false, isActive: true, version: 1 };
const avatarSha = 'a'.repeat(64);
const avatarImage = Buffer.from([0x52, 0x49, 0x46, 0x46, 0x57, 0x45, 0x42, 0x50]);

function serviceDouble() {
  const user = { id: 'staff-1', organizationId: 'org-1', name: 'Ayşe', email: 'staff@example.com',
    role: 'STAFF', mustChangePassword: true, isActive: true, version: 1, lastLoginAt: null,
    createdAt: new Date(), updatedAt: new Date() };
  const staff = { id: 'profile-1', user, title: null, phone: null, region: null,
    managerUserId: null, managerName: null, version: 1,
    counters: { open: 1, waitingApproval: 2, revisionRequested: 3, completedThisMonth: 4, overdue: 5 } };
  return {
    listUsers: vi.fn().mockResolvedValue([user]), getUser: vi.fn().mockResolvedValue(user),
    deleteUser: vi.fn().mockResolvedValue(undefined),
    createUser: vi.fn().mockResolvedValue(user), updateUser: vi.fn().mockResolvedValue({ ...user, version: 2 }),
    changeRole: vi.fn().mockResolvedValue({ ...user, role: 'MANAGER', version: 2 }),
    activate: vi.fn().mockResolvedValue({ ...user, isActive: true, version: 2 }),
    deactivate: vi.fn().mockResolvedValue({ ...user, isActive: false, version: 2 }),
    resetPassword: vi.fn().mockResolvedValue({ ...user, version: 2 }),
    listStaff: vi.fn().mockResolvedValue([staff]), getOwnStaffProfile: vi.fn().mockResolvedValue(staff),
    getStaffProfile: vi.fn().mockResolvedValue(staff), updateStaffProfile: vi.fn().mockResolvedValue({ ...staff, version: 2 }),
    listOwnStaffJobHistory: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 }),
    listStaffJobHistory: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 }),
    putUserAvatar: vi.fn().mockResolvedValue({ avatarVersion: avatarSha }),
    deleteUserAvatar: vi.fn().mockResolvedValue(undefined),
    getUserAvatar: vi.fn().mockResolvedValue({
      organizationId: 'org-1', userId: 'staff-1', contentType: 'image/webp',
      byteSize: avatarImage.length, sha256: avatarSha, image: avatarImage,
    }),
  };
}

async function createApp(current = actor, withHistory = false, withOffboarding = false) {
  const app = Fastify({ logger: false }); const service = serviceDouble();
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  const offboardingService = withOffboarding ? {
    preview: vi.fn().mockResolvedValue({ target: { id: 'staff-1' }, planHash: 'a'.repeat(64) }),
    execute: vi.fn().mockResolvedValue({ status: 'OFFBOARDED', targetUserId: 'staff-1', planHash: 'a'.repeat(64), summary: {
      jobCardsTransferred: 0, customersReassigned: 0, customersUnassigned: 0,
      calendarAssignmentsTransferred: 0, followUpAssignmentsTransferred: 0, remindersHandled: 0,
    } }),
  } : undefined;
  app.setErrorHandler((error, _request, reply) => { const result = toErrorResponse(error); reply.code(result.statusCode).send(result.body); });
  const authenticate = async (request: FastifyRequest, _reply: FastifyReply) => { request.currentUser = current; };
  await app.register(peopleRoutes, { prefix: '/api', service: service as never, authenticate,
    ...(withHistory ? { jobHistoryReadPort: {} as never } : {}),
    ...(withOffboarding ? { offboardingService: offboardingService as never } : {}),
  });
  apps.push(app); return { app, service, offboardingService };
}

afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

describe('People HTTP routes', () => {
  it('registers Staff history routes only with the read port and preserves exact query validation', async () => {
    const withoutPort = await createApp();
    expect((await withoutPort.app.inject({ method: 'GET', url: '/api/staff/me/jobs' })).statusCode).toBe(404);
    const { app, service } = await createApp(actor, true);
    expect((await app.inject({ method: 'GET', url: '/api/staff/me/jobs?status=open&limit=5&offset=10' })).statusCode).toBe(200);
    expect(service.listOwnStaffJobHistory).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), {
      status: 'open', type: undefined, limit: 5, offset: 10, includeSaleCapability: false,
    });
    expect((await app.inject({ method: 'GET', url: '/api/staff/staff-1/jobs?status=completed&type=GENERAL_TASK' })).statusCode).toBe(200);
    expect(service.listStaffJobHistory).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1', {
      status: 'completed', type: 'GENERAL_TASK', limit: 20, offset: 0, includeSaleCapability: false,
    });
    for (const url of ['/api/staff/me/jobs?unknown=x', '/api/staff/me/jobs?status=closed',
      '/api/staff/me/jobs?limit=0', '/api/staff/me/jobs?limit=101', '/api/staff/me/jobs?offset=-1',
      '/api/staff/me/jobs?type=UNKNOWN']) {
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(400);
    }
  });

  it('registers Admin user list, create, detail, and name update', async () => {
    const { app, service } = await createApp();
    expect((await app.inject({ method: 'GET', url: '/api/users' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: '/api/users', payload: {
      name: 'Ayşe', email: 'staff@example.com', role: 'STAFF', temporaryPassword: 'temporary-password',
      staffProfile: { title: null, phone: null, region: null, managerUserId: null },
    } })).statusCode).toBe(201);
    expect((await app.inject({ method: 'GET', url: '/api/users/staff-1' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url: '/api/users/staff-1', payload: { expectedVersion: 1, name: 'Yeni Ad' } })).statusCode).toBe(200);
    expect(service.updateUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1', { expectedVersion: 1, name: 'Yeni Ad' });
  });

  it('accepts an explicit departure ID only on creation and keeps email out of PATCH', async () => {
    const { app, service } = await createApp();
    const source = 'a1000000-0000-4000-8000-000000000001';
    const payload = { name: 'Yeni', email: 'new@example.org', role: 'MANAGER', temporaryPassword: 'temporary-password' };
    for (const reassignEmailFromUserId of [null, '', 'bad', true]) {
      expect((await app.inject({ method: 'POST', url: '/api/users', payload: { ...payload, reassignEmailFromUserId } })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: 'PATCH', url: '/api/users/staff-1',
      payload: { name: 'Yeni', expectedVersion: 1, email: payload.email } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/users',
      payload: { ...payload, reassignEmailFromUserId: source.toUpperCase() } })).statusCode).toBe(201);
    expect(service.createUser).toHaveBeenCalledTimes(1);
    expect(service.createUser).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reassignEmailFromUserId: source }));
  });

  it('dispatches the Admin-only permanent delete command with an optional version', async () => {
    const { app, service } = await createApp();
    expect((await app.inject({ method: 'DELETE', url: '/api/users/staff-1', payload: { expectedVersion: 4 } })).statusCode).toBe(204);
    expect(service.deleteUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1', 4);
    expect((await app.inject({ method: 'DELETE', url: '/api/users/staff-1', payload: { unexpected: true } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: '/api/users/staff-1', payload: { expectedVersion: 0 } })).statusCode).toBe(400);
  });

  it.each([
    ['change-role', { expectedVersion: 1, role: 'MANAGER' }, 'changeRole'],
    ['activate', { expectedVersion: 1 }, 'activate'],
    ['deactivate', { expectedVersion: 1 }, 'deactivate'],
    ['reset-password', { expectedVersion: 1, temporaryPassword: 'temporary-password' }, 'resetPassword'],
  ])('dispatches named %s command', async (path, payload, method) => {
    const { app, service } = await createApp();
    expect((await app.inject({ method: 'POST', url: `/api/users/staff-1/${path}`, payload })).statusCode).toBe(200);
    expect(service[method as 'activate']).toHaveBeenCalled();
  });

  it('exposes role-scoped Staff list, own profile, detail, and update', async () => {
    const { app, service } = await createApp();
    expect((await app.inject({ method: 'GET', url: '/api/staff?status=all' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/staff/me' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/staff/staff-1' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PATCH', url: '/api/staff/staff-1', payload: {
      expectedVersion: 1, title: 'Uzman', phone: null, region: 'Marmara', managerUserId: 'manager-1',
    } })).statusCode).toBe(200);
    expect(service.listStaff).toHaveBeenCalledWith(expect.anything(), 'all');
  });

  it('rejects unknown fields and invalid expectedVersion before service dispatch', async () => {
    const { app, service } = await createApp();
    const unknown = await app.inject({ method: 'PATCH', url: '/api/users/staff-1', payload: { expectedVersion: 1, name: 'Ad', isActive: false } });
    const invalid = await app.inject({ method: 'POST', url: '/api/users/staff-1/deactivate', payload: { expectedVersion: 0 } });
    expect(unknown.statusCode).toBe(400);
    expect(invalid.statusCode).toBe(400);
    expect(service.updateUser).not.toHaveBeenCalled();
    expect(service.deactivate).not.toHaveBeenCalled();
  });

  it('keeps offboarding preview read-only and validates the execute contract exactly', async () => {
    const { app, offboardingService } = await createApp(actor, false, true);
    const preview = await app.inject({ method: 'POST', url: '/api/users/staff-1/offboarding/preview', payload: {} });
    expect(preview.statusCode).toBe(200);
    expect(offboardingService!.preview).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1');

    const invalidPreview = await app.inject({ method: 'POST', url: '/api/users/staff-1/offboarding/preview', payload: { reasonCode: 'ACCESS_ENDED' } });
    expect(invalidPreview.statusCode).toBe(400);

    const execute = await app.inject({ method: 'POST', url: '/api/users/staff-1/offboarding/execute', payload: {
      clientActionId: 'offboard-1', planHash: 'a'.repeat(64), reasonCode: 'ACCESS_ENDED',
      jobDecisions: [], calendarDecisions: [], followUpDecisions: [], customerDecisions: [], reminderDecisions: [],
    } });
    expect(execute.statusCode).toBe(200);
    expect(offboardingService!.execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'admin-1' }),
      'staff-1',
      expect.objectContaining({ clientActionId: 'offboard-1', reasonCode: 'ACCESS_ENDED' }),
    );

    const freeText = await app.inject({ method: 'POST', url: '/api/users/staff-1/offboarding/execute', payload: {
      clientActionId: 'offboard-2', planHash: 'a'.repeat(64), reasonCode: 'ACCESS_ENDED', reasonNote: 'test',
      jobDecisions: [], calendarDecisions: [], followUpDecisions: [], customerDecisions: [], reminderDecisions: [],
    } });
    expect(freeText.statusCode).toBe(400);
    expect(offboardingService!.execute).toHaveBeenCalledTimes(1);
  });

  it('does not serialize credential fields in user responses', async () => {
    const { app } = await createApp();
    const response = await app.inject({ method: 'GET', url: '/api/users' });
    expect(response.body).not.toMatch(/passwordHash|temporaryPassword|token|session/i);
  });

  it('returns authentication and service authorization errors unchanged', async () => {
    const app = Fastify({ logger: false }); const service = serviceDouble();
    app.setErrorHandler((error, _request, reply) => { const result = toErrorResponse(error); reply.code(result.statusCode).send(result.body); });
    const authenticate = async () => { throw new AppError('UNAUTHENTICATED', 401, 'Oturum açmanız gerekiyor.'); };
    await app.register(peopleRoutes, { prefix: '/api', service: service as never, authenticate }); apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/api/users' })).statusCode).toBe(401);
  });
});

describe('People avatar HTTP routes (PEOPLE-001 slice B)', () => {
  it('passes raw WebP and JPEG bytes to the avatar command', async () => {
    const { app, service } = await createApp();
    const webp = webpAvatarBytes();
    const webpResponse = await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'image/webp' }, payload: webp,
    });
    expect(webpResponse.statusCode).toBe(200);
    expect(webpResponse.json()).toEqual({ avatarVersion: avatarSha });
    expect(service.putUserAvatar).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'admin-1' }), 'staff-1', { contentType: 'image/webp', bytes: webp },
    );

    const jpeg = jpegAvatarBytes(3);
    expect((await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'image/jpeg' }, payload: jpeg,
    })).statusCode).toBe(200);
    expect(service.putUserAvatar).toHaveBeenLastCalledWith(
      expect.anything(), 'staff-1', { contentType: 'image/jpeg', bytes: jpeg },
    );
  });

  it('rejects a body that is not a supported image media type with 415', async () => {
    const { app, service } = await createApp();
    const json = await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'application/json' }, payload: { image: true },
    });
    expect(json.statusCode).toBe(415);
    expect(json.json()).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });

    const png = await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'image/png' }, payload: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    });
    expect(png.statusCode).toBe(415);
    expect(png.json()).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE' });
    expect(service.putUserAvatar).not.toHaveBeenCalled();
  });

  it('rejects an avatar body above the 204 800 byte cap with 413', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'image/webp' }, payload: Buffer.alloc(AVATAR_MAX_BYTES + 1),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(service.putUserAvatar).not.toHaveBeenCalled();
  });

  it('serves the stored photo with the contract headers and conditional caching', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url: '/api/users/staff-1/avatar' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('image/webp');
    expect(response.headers.etag).toBe(`"${avatarSha}"`);
    expect(response.headers['cache-control']).toBe('private, no-cache');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-disposition']).toBe('inline');
    expect(response.rawPayload.equals(avatarImage)).toBe(true);
    expect(service.getUserAvatar).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1');

    // P2-2: a matching version is still revalidated on every use, never immutable.
    const versioned = await app.inject({ method: 'GET', url: `/api/users/staff-1/avatar?v=${avatarSha}` });
    expect(versioned.statusCode).toBe(200);
    expect(versioned.headers['cache-control']).toBe('private, no-cache');

    const staleVersion = await app.inject({ method: 'GET', url: `/api/users/staff-1/avatar?v=${'b'.repeat(64)}` });
    expect(staleVersion.headers['cache-control']).toBe('private, no-cache');

    const notModified = await app.inject({
      method: 'GET', url: '/api/users/staff-1/avatar',
      headers: { 'if-none-match': `"${avatarSha}"` },
    });
    expect(notModified.statusCode).toBe(304);
    expect(notModified.rawPayload).toHaveLength(0);
    expect(notModified.headers.etag).toBe(`"${avatarSha}"`);

    expect((await app.inject({ method: 'GET', url: '/api/users/staff-1/avatar?unknown=1' })).statusCode).toBe(400);
  });

  it('answers 404 AVATAR_NOT_FOUND when the service has no photo', async () => {
    const { app, service } = await createApp();
    service.getUserAvatar.mockRejectedValueOnce(
      new AppError('AVATAR_NOT_FOUND', 404, 'Profil fotoğrafı bulunamadı.'),
    );
    const response = await app.inject({ method: 'GET', url: '/api/users/staff-1/avatar' });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'AVATAR_NOT_FOUND' });
  });

  it('dispatches the avatar delete command as 204', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'DELETE', url: '/api/users/staff-1/avatar' });
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(service.deleteUserAvatar).toHaveBeenCalledWith(expect.objectContaining({ id: 'admin-1' }), 'staff-1');
  });

  it('rate limits avatar writes per session under the user-avatar group', async () => {
    const { app, service } = await createApp();
    const webp = webpAvatarBytes();
    for (let index = 0; index < 20; index += 1) {
      expect((await app.inject({
        method: 'PUT', url: '/api/users/staff-1/avatar',
        headers: { 'content-type': 'image/webp' }, payload: webp,
      })).statusCode, `request ${index + 1}`).toBe(200);
    }
    const limited = await app.inject({
      method: 'PUT', url: '/api/users/staff-1/avatar',
      headers: { 'content-type': 'image/webp' }, payload: webp,
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ code: 'RATE_LIMIT_EXCEEDED' });
    expect(service.putUserAvatar).toHaveBeenCalledTimes(20);

    // DELETE carries its own 20/min budget with the same `user-avatar` group.
    for (let index = 0; index < 20; index += 1) {
      expect((await app.inject({ method: 'DELETE', url: '/api/users/staff-1/avatar' })).statusCode,
        `delete ${index + 1}`).toBe(204);
    }
    expect((await app.inject({ method: 'DELETE', url: '/api/users/staff-1/avatar' })).statusCode).toBe(429);
    expect(service.deleteUserAvatar).toHaveBeenCalledTimes(20);
  });
});
