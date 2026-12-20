import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';

import { toErrorResponse } from '../../errors/index.js';
import { hashSessionToken } from '../auth/crypto.js';
import { SESSION_COOKIE_NAME } from '../auth/middleware.js';
import { AVATAR_MAX_BYTES } from './avatar-image.js';
import { createPeopleHandlers } from './handlers.js';
import type { PostgresStaffOffboardingService } from './offboarding.js';
import type { PeopleService } from './service.js';
import type { JobHistoryReadPort } from '../job-cards/history-port.js';
import type { WeeklyReportHistoryReadPort } from '../weekly-reports/history-port.js';

type Authenticate = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
export type PeopleRoutesOptions = {
  service: PeopleService;
  authenticate: Authenticate;
  jobHistoryReadPort?: JobHistoryReadPort;
  weeklyReportHistoryReadPort?: WeeklyReportHistoryReadPort;
  offboardingService?: PostgresStaffOffboardingService;
};

/**
 * PEOPLE-001 slice B: avatar write budget, keyed by the presented session
 * token (falling back to the client IP when no cookie is present), exactly
 * like `changePasswordRateLimit`. The rate-limit hook runs at `onRequest`,
 * before the auth pre-handler, so the key comes from the cookie rather than
 * `request.currentUser`.
 */
function userAvatarRateLimit() {
  return {
    max: 20,
    timeWindow: 60_000,
    groupId: 'user-avatar',
    keyGenerator(request: FastifyRequest) {
      const rawToken = request.cookies[SESSION_COOKIE_NAME];
      return rawToken ? hashSessionToken(rawToken) : request.ip;
    },
  };
}

function avatarWriteOptions(authenticate: Authenticate) {
  return {
    preHandler: authenticate,
    config: { rateLimit: userAvatarRateLimit() },
  };
}

export const peopleRoutes: FastifyPluginAsync<PeopleRoutesOptions> = async (app, options) => {
  const handlers = createPeopleHandlers(options.service, options.offboardingService);
  const auth = { preHandler: options.authenticate };

  // Profile-photo bodies are raw image bytes, not JSON. Encapsulated to this
  // plugin; the 200 KiB cap is the accepted contract limit.
  app.addContentTypeParser(
    ['image/webp', 'image/jpeg'],
    { parseAs: 'buffer', bodyLimit: AVATAR_MAX_BYTES },
    (_request, body, done) => { done(null, body); },
  );

  // Fastify's body-parser failures are client errors, but the application-wide
  // handler maps only `AppError` and 429. Produce the avatar contract codes
  // here, for this plugin only; everything else keeps the shared mapping.
  app.setErrorHandler((error, request, reply) => {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 413) {
      return reply.code(413).send({ error: 'Görsel boyutu çok büyük.', code: 'PAYLOAD_TOO_LARGE' });
    }
    if (statusCode === 415) {
      return reply.code(415).send({
        error: 'Yalnızca WebP veya JPEG görseller yüklenebilir.', code: 'UNSUPPORTED_MEDIA_TYPE',
      });
    }
    const response = toErrorResponse(error);
    if (response.statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled request error');
    }
    return reply.code(response.statusCode).send(response.body);
  });

  if (options.jobHistoryReadPort) {
    app.get('/staff/me/jobs', auth, handlers.listOwnStaffJobHistory);
    app.get('/staff/:userId/jobs', auth, handlers.listStaffJobHistory);
  }
  if (options.weeklyReportHistoryReadPort) {
    app.get('/staff/me/weekly-reports', auth, handlers.listOwnStaffWeeklyReports);
    app.get('/staff/:userId/weekly-reports', auth, handlers.listStaffWeeklyReports);
  }
  app.get('/users', auth, handlers.listUsers);
  app.post('/users', auth, handlers.createUser);
  app.get('/users/:userId', auth, handlers.getUser);
  app.delete('/users/:userId', auth, handlers.deleteUser);
  app.patch('/users/:userId', auth, handlers.updateUser);
  app.post('/users/:userId/change-role', auth, handlers.changeRole);
  app.post('/users/:userId/activate', auth, handlers.activate);
  app.post('/users/:userId/deactivate', auth, handlers.deactivate);
  app.post('/users/:userId/reset-password', auth, handlers.resetPassword);
  app.get('/users/:userId/avatar', auth, handlers.getUserAvatar);
  app.put('/users/:userId/avatar', avatarWriteOptions(options.authenticate), handlers.putUserAvatar);
  app.delete('/users/:userId/avatar', avatarWriteOptions(options.authenticate), handlers.deleteUserAvatar);
  if (options.offboardingService) {
    app.post('/users/:userId/offboarding/preview', auth, handlers.offboardingPreview);
    app.get('/users/:userId/offboarding/weekly-report-blockers', auth, handlers.offboardingWeeklyReportBlockers);
    app.post('/users/:userId/offboarding/execute', auth, handlers.offboardingExecute);
  }

  app.get('/staff', auth, handlers.listStaff);
  app.get('/staff/me', auth, handlers.getOwnStaffProfile);
  app.get('/staff/:userId', auth, handlers.getStaffProfile);
  app.patch('/staff/:userId', auth, handlers.updateStaffProfile);
};
