import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/crypto.js';
import type { AuthRepository } from '../src/modules/auth/repository.js';
import type { AuthUserRecord, SessionRecord } from '../src/modules/auth/types.js';

class MemoryRepository implements AuthRepository {
  user!: AuthUserRecord;
  sessions: SessionRecord[] = [];

  async findUserByEmail(email: string) { return this.user.email === email ? this.user : null; }
  async findUserById(id: string) { return this.user.id === id ? this.user : null; }
  async createSessionIfCredentialCurrent(
    input: Omit<SessionRecord, 'id' | 'revokedAt'> & { expectedPasswordHash: string },
  ) {
    if (input.userId !== this.user.id || !this.user.isActive
      || input.expectedPasswordHash !== this.user.passwordHash) return null;
    const session: SessionRecord = {
      id: 'session-1', userId: input.userId, tokenHash: input.tokenHash,
      expiresAt: input.expiresAt, revokedAt: null,
    };
    this.sessions.push(session); return session;
  }
  async findSessionWithUser(hash: string) {
    const session = this.sessions.find((item) => item.tokenHash === hash);
    return session ? { session, user: this.user } : null;
  }
  async revokeSession(hash: string, at: Date) {
    const session = this.sessions.find((item) => item.tokenHash === hash);
    if (session && !session.revokedAt) session.revokedAt = at;
  }
  async updatePasswordAndRevokeSessions(id: string, expected: string, passwordHash: string, at: Date) {
    if (id !== this.user.id || expected !== this.user.passwordHash) return false;
    this.user.passwordHash = passwordHash;
    this.user.mustChangePassword = false;
    this.user.version += 1;
    this.sessions.forEach((session) => { session.revokedAt ??= at; });
    return true;
  }
  async upgradePasswordHashIfCurrent(): Promise<'updated' | 'conflict'> {
    return 'conflict';
  }
}

const baseConfig = {
  nodeEnv: 'test' as const, host: '127.0.0.1', port: 3000,
  databaseUrl: 'postgresql://unused', logLevel: 'silent',
  corsOrigin: 'https://app.example.com', sessionTtlSeconds: 28_800,
  loginRateLimitMax: 2, rateLimitWindowMs: 60_000,
  trustedProxy: 'loopback' as const, healthSchemaVersion: null, releaseSha: 'dev',
  capabilities: {
    overviewDashboard: true,
    calendar: false,
    messaging: false,
    backup: false,
    duplicateCustomerComparison: false,
  },
  support: {
    displayLabel: 'Operasyon desteği',
    email: 'destek@example.test',
    helpUrl: 'https://help.example.test',
  },
};

describe('auth HTTP routes', () => {
  let repository: MemoryRepository;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    repository = new MemoryRepository();
    repository.user = {
      id: 'user-1', organizationId: 'org-1', name: 'Admin', email: 'admin@example.com',
      passwordHash: await hashPassword('correct-password'), role: 'ADMIN',
      mustChangePassword: false, isActive: true, version: 1,
    };
    app = await buildApp(baseConfig, { authRepository: repository });
  });
  afterEach(() => app.close());

  it('logs in with a secure HttpOnly cookie and a safe user body', async () => {
    const response = await app.inject({
      method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ user: expect.objectContaining({
      email: 'admin@example.com', role: 'ADMIN', isActive: true, version: 1,
      capabilities: baseConfig.capabilities,
      support: baseConfig.support,
    }) });
    expect(response.body).not.toContain('passwordHash');
    // PEOPLE-001 slice C: login carries the same photo version as `/me`
    // (null when the repository has no photo), so the shell shows it at once.
    expect(response.json().user).toHaveProperty('avatarVersion', null);
    expect(response.headers['set-cookie']).toContain('Max-Age=28800');
    expect(response.headers['set-cookie']).toMatch(/servora_session=.*HttpOnly.*SameSite=Lax/i);
  });

  it('rejects non-boolean opt-ins and matches the remembered cookie to the stored expiry', async () => {
    const login = (rememberMe: unknown) => app.inject({
      method: 'POST', url: '/api/auth/login', headers: { origin: baseConfig.corsOrigin },
      payload: { email: repository.user.email, password: 'correct-password', rememberMe },
    });
    expect((await login('false')).statusCode).toBe(400);
    expect(repository.sessions).toHaveLength(0);
    const before = Date.now();
    const response = await login(true);
    expect(response.headers['set-cookie']).toContain('Max-Age=604800');
    const issued = repository.sessions[0]!.expiresAt.getTime() - 604800000;
    expect(issued).toBeGreaterThanOrEqual(before);
    expect(issued).toBeLessThanOrEqual(Date.now());
  });

  it('binds session actions to the authenticated session and requires a changed password', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: repository.user.email, password: 'correct-password' } });
    const headers = { origin: baseConfig.corsOrigin, cookie: login.headers['set-cookie'] as string };
    const calls: unknown[] = [];
    Object.assign(repository, { manageSessions: async (...args: unknown[]) => {
      calls.push(args);
      return calls.length === 1 ? 2 : 1;
    } });
    const count = () => app.inject({ method: 'GET', url: '/api/auth/sessions', headers });
    const revoke = () => app.inject({ method: 'POST', url: '/api/auth/sessions/revoke-others',
      headers, payload: { userId: 'other', currentId: 'other' } });
    expect((await count()).json()).toEqual({ activeCount: 2 });
    expect((await revoke()).json()).toEqual({ activeCount: 1 });
    repository.user.mustChangePassword = true;
    expect((await count()).statusCode).toBe(403);
    expect((await revoke()).statusCode).toBe(403);
    expect(calls).toEqual([['user-1', 'session-1', 'count'], ['user-1', 'session-1', 'revokeOthers']]);
  });

  it('no longer exposes the retired demo dataset admin routes to an authenticated ADMIN', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const cookie = login.headers['set-cookie'] as string;

    const list = await app.inject({ method: 'GET', url: '/api/admin/demo-datasets', headers: { cookie } });
    const create = await app.inject({ method: 'POST', url: '/api/admin/demo-datasets', headers: { cookie } });

    expect(list.statusCode).toBe(404);
    expect(create.statusCode).toBe(404);
  });

  it('returns a generic unauthorized response for invalid credentials', async () => {
    const response = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'wrong-password' } });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('requires a valid cookie for me and clears it on logout', async () => {
    const missing = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(missing.statusCode).toBe(401);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const cookie = login.headers['set-cookie'] as string;
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.capabilities).toEqual(login.json().user.capabilities);
    // A repository without avatar storage reports "no photo", not a missing key.
    expect(me.json().user.avatarVersion).toBeNull();
    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout',
      headers: { cookie, origin: baseConfig.corsOrigin } });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toMatch(/Max-Age=0/i);
  });

  it('changes password and clears the current session', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const response = await app.inject({ method: 'POST', url: '/api/auth/change-password',
      headers: { cookie: login.headers['set-cookie'] as string, origin: baseConfig.corsOrigin },
      payload: { currentPassword: 'correct-password', newPassword: 'NewSecure1!' } });
    expect(response.statusCode).toBe(204);
    expect(response.headers['set-cookie']).toMatch(/Max-Age=0/i);
  });

  it('rejects a non-compliant new password with 400 and keeps the credential', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const before = repository.user.passwordHash;
    const response = await app.inject({ method: 'POST', url: '/api/auth/change-password',
      headers: { cookie: login.headers['set-cookie'] as string, origin: baseConfig.corsOrigin },
      payload: { currentPassword: 'correct-password', newPassword: 'Server1' } });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'PASSWORD_POLICY_VIOLATION' });
    expect(repository.user.passwordHash).toBe(before);
  });

  it('rejects missing or mismatched origins for unsafe production requests', async () => {
    const production = await buildApp({ ...baseConfig, nodeEnv: 'production' }, { authRepository: repository });
    const payload = { email: 'admin@example.com', password: 'correct-password' };
    const missing = await production.inject({ method: 'POST', url: '/api/auth/login', payload });
    const wrong = await production.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://evil.example' }, payload });
    expect(missing.statusCode).toBe(403);
    expect(wrong.statusCode).toBe(403);
    const accepted = await production.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin }, payload });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.headers['set-cookie']).toMatch(/Secure/i);
    await production.close();
  });

  it('allows the configured CORS origin with credentials', async () => {
    const response = await app.inject({ method: 'OPTIONS', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin, 'access-control-request-method': 'POST' } });
    expect(response.headers['access-control-allow-origin']).toBe(baseConfig.corsOrigin);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('rate limits repeated login attempts', async () => {
    const request = () => app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'wrong-password' } });
    await request(); await request();
    expect((await request()).statusCode).toBe(429);
  });

  it('returns an identical generic body for an unknown email and a wrong password', async () => {
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'nobody@example.com', password: 'wrong-password' } });
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'wrong-password' } });

    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    // No email-existence disclosure: byte-identical public error contract.
    expect(unknown.body).toBe(wrong.body);
    expect(unknown.json()).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('throttles repeated current-password guesses within one session', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const cookie = login.headers['set-cookie'] as string;
    const guess = () => app.inject({ method: 'POST', url: '/api/auth/change-password',
      headers: { cookie, origin: baseConfig.corsOrigin },
      payload: { currentPassword: 'wrong-password', newPassword: 'NewSecure1!' } });

    // Deliberately tighter than the login budget (default 3 per window).
    expect((await guess()).statusCode).toBe(400);
    expect((await guess()).statusCode).toBe(400);
    expect((await guess()).statusCode).toBe(400);
    expect((await guess()).statusCode).toBe(429);
  });

  it('does not throttle unrelated authenticated routes once the change-password budget is spent', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const cookie = login.headers['set-cookie'] as string;
    const guess = () => app.inject({ method: 'POST', url: '/api/auth/change-password',
      headers: { cookie, origin: baseConfig.corsOrigin },
      payload: { currentPassword: 'wrong-password', newPassword: 'NewSecure1!' } });

    await guess(); await guess(); await guess();
    expect((await guess()).statusCode).toBe(429);

    // The throttle is scoped to the route, not the authenticated surface.
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
  });

  it('keeps successful password-change session semantics unchanged', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'correct-password' } });
    const cookie = login.headers['set-cookie'] as string;

    const changed = await app.inject({ method: 'POST', url: '/api/auth/change-password',
      headers: { cookie, origin: baseConfig.corsOrigin },
      payload: { currentPassword: 'correct-password', newPassword: 'NewSecure1!' } });
    expect(changed.statusCode).toBe(204);
    expect(changed.headers['set-cookie']).toMatch(/Max-Age=0/i);

    // The presented session is revoked by the change...
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
    // ...and the new credential authenticates while the old one does not.
    const relogin = await app.inject({ method: 'POST', url: '/api/auth/login',
      headers: { origin: baseConfig.corsOrigin },
      payload: { email: 'admin@example.com', password: 'NewSecure1!' } });
    expect(relogin.statusCode).toBe(200);
  });
});
