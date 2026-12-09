import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '../../errors/index.js';
import { authenticatedUser, withModuleCapabilities } from '../capabilities/service.js';
import type {
  AuthenticatedCapabilities,
  AuthenticatedSupport,
} from '../capabilities/types.js';
import { readModuleCapabilities, type ModuleStateReader } from '../installation-modules/state.js';
import { SESSION_COOKIE_NAME } from './middleware.js';
import type { AuthService } from './service.js';

type CookieOptions = { httpOnly: true; sameSite: 'lax'; path: '/'; secure: boolean; maxAge: number };

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AppError('VALIDATION_ERROR', 400, `${field} alanı zorunludur.`);
  }
  return value;
}

export function createAuthHandlers(
  authService: AuthService,
  cookieOptions: CookieOptions,
  capabilities: AuthenticatedCapabilities | undefined,
  support: AuthenticatedSupport | undefined,
  moduleState: ModuleStateReader,
) {
  // Runtime module states (MOD-002 / R0): read per login / me, off on
  // failure (logged), never an env fallback.
  const runtimeCapabilities = async (request: FastifyRequest) => withModuleCapabilities(
    capabilities,
    await readModuleCapabilities(moduleState, request.log),
  );
  return {
    login: async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as Record<string, unknown> | null;
      const result = await authService.login(
        requireString(body?.email, 'email'),
        requireString(body?.password, 'password'),
      );
      reply.setCookie(SESSION_COOKIE_NAME, result.rawToken, cookieOptions);
      return {
        user: {
          ...authenticatedUser(result.user, await runtimeCapabilities(request), support),
          // PEOPLE-001 slice C: same photo version as `/me`, so the shell shows it right after login.
          avatarVersion: await authService.getAvatarVersion(result.user),
        },
      };
    },
    me: async (request: FastifyRequest) => {
      const user = request.currentUser!;
      return {
        user: {
          ...authenticatedUser(user, await runtimeCapabilities(request), support),
          // PEOPLE-001 slice C: one avatar lookup, only on the `me` path.
          avatarVersion: await authService.getAvatarVersion(user),
        },
      };
    },
    logout: async (request: FastifyRequest, reply: FastifyReply) => {
      const token = request.cookies[SESSION_COOKIE_NAME];
      if (token) await authService.logout(token);
      reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', secure: cookieOptions.secure, sameSite: 'lax' });
      return reply.code(204).send();
    },
    changePassword: async (request: FastifyRequest, reply: FastifyReply) => {
      const body = request.body as Record<string, unknown> | null;
      await authService.changePassword(
        request.currentUser!.id,
        requireString(body?.currentPassword, 'currentPassword'),
        requireString(body?.newPassword, 'newPassword'),
      );
      reply.clearCookie(SESSION_COOKIE_NAME, { path: '/', secure: cookieOptions.secure, sameSite: 'lax' });
      return reply.code(204).send();
    },
  };
}
