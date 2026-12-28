import type { FastifyReply, FastifyRequest } from 'fastify';

import type { BackupHealthReadinessPort, HealthReadinessPort } from './service.js';
import { getPublicHealthStatus } from './service.js';

// Wire format only. This does not qualify BR5 freshness or time evidence.
async function backupProjection(port: BackupHealthReadinessPort) {
  return { ...await port.check(), schemaVersion: 1 };
}

export function createHealthHandlers(
  readiness: HealthReadinessPort,
  releaseSha: string,
  backupReadiness?: BackupHealthReadinessPort,
) {
  return {
    async getHealth(_request: FastifyRequest, reply: FastifyReply) {
      const result = await readiness.check();
      const statusCode = result === 'ok' ? 200 : 503;
      const body = getPublicHealthStatus(result, releaseSha);
      if (backupReadiness) {
        return reply.code(statusCode).send({
          ...body,
          backup: await backupProjection(backupReadiness),
        });
      }
      return reply.code(statusCode).send(body);
    },
    async getBackupHealth(_request: FastifyRequest, reply: FastifyReply) {
      if (!backupReadiness) {
        return reply.code(404).send({ status: 'unavailable' });
      }
      const result = await backupProjection(backupReadiness);
      return reply.code(result.status === 'ok' ? 200 : 503).send(result);
    },
  };
}
