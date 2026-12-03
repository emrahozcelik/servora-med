import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import Fastify from 'fastify';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { toErrorResponse } from '../src/errors/index.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import { mapSaleDeliveryAttemptIntegrityError } from '../src/modules/job-cards/sale-service.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import { withIntentSchema } from './support/lifecycle-intent-harness.js';
import {
  saleDeliveryAttemptService,
  saleFixture,
  standaloneSale,
  withSaleFixture,
} from './support/sale-harness.js';

/**
 * SALE-003.1C hardening (PostgreSQL): Hydrogen review follow-up.
 *
 * These cases do not restate the independent acceptance suites; they close the
 * gaps that review found around current authority, evidence reconciliation,
 * lock-order races (40P01 must not be masked as ACTION_IN_PROGRESS), the chain
 * read limit, the continuity eligibility row, the 079 preflight, and the
 * integrity-error mapping.
 */

type Fixture = Awaited<ReturnType<typeof saleFixture>>;

const MINUTE = 60_000;
const at = (offsetMs: number) =>
  new Date(Math.floor((Date.now() + offsetMs) / MINUTE) * MINUTE).toISOString();
const DELIVERY_AT = at(5 * MINUTE);
const DELIVERY_AT_2 = at(90 * MINUTE);

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

async function call(
  actor: JobCardActor,
  request: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown> },
  service: JobCardService,
) {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    return reply.code(response.statusCode).send(response.body);
  });
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service,
    authenticate: async (req) => { req.currentUser = { ...actor } as never; },
  });
  try {
    return await app.inject(request);
  } finally {
    await app.close();
  }
}

async function postAttempt(
  actor: JobCardActor,
  saleId: string,
  payload: Record<string, unknown>,
  service: JobCardService,
) {
  return call(actor, {
    method: 'POST',
    url: `/api/job-cards/${saleId}/delivery-attempts`,
    payload,
  }, service);
}

async function getContinuity(actor: JobCardActor, saleId: string, service: JobCardService) {
  return call(actor, {
    method: 'GET',
    url: `/api/job-cards/${saleId}/delivery-continuity`,
  }, service);
}

async function approveStandalone(
  f: Fixture,
  service: JobCardService,
  key: string,
  delivery?: Record<string, unknown>,
) {
  const sale = await standaloneSale(f, { clientActionId: `${key}-standalone` });
  const submitted = await service.submitForApproval(f.staff, sale.jobCardId, {
    clientActionId: `${key}-submit`,
    expectedVersion: sale.version,
    note: 'Diş kliniği siparişi onaya sunuldu.',
  });
  const approved = await service.approve(f.manager, sale.jobCardId, {
    clientActionId: `${key}-approve`,
    expectedVersion: submitted.version,
    note: 'Satış onaylandı.',
    ...(delivery ? { delivery } : {}),
  }) as { version: number; deliveryJobCardId?: string };
  return {
    saleId: sale.jobCardId,
    saleVersion: approved.version,
    deliveryId: approved.deliveryJobCardId ?? null,
  };
}

function deliveryPayload(f: Fixture, overrides: Record<string, unknown> = {}) {
  return {
    assignedTo: f.otherStaff.id,
    scheduledAt: DELIVERY_AT,
    deliveryPurpose: 'SALE',
    note: 'Klinik teslimatı planlandı.',
    items: [{ productId: f.products[0]!, quantity: 2 }],
    ...overrides,
  };
}

async function cardVersion(f: Fixture, id: string): Promise<number> {
  return (await f.pool.query<{ version: number }>(
    'SELECT version FROM job_cards WHERE id = $1', [id],
  )).rows[0]!.version;
}

async function deliveryCount(f: Fixture, saleId: string): Promise<number> {
  return (await f.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_cards
      WHERE delivery_source_sale_id = $1 AND type = 'PRODUCT_DELIVERY'`,
    [saleId],
  )).rows[0]!.n;
}

async function liveDeliveryCount(f: Fixture, saleId: string): Promise<number> {
  return (await f.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_cards
      WHERE delivery_source_sale_id = $1 AND type = 'PRODUCT_DELIVERY'
        AND status NOT IN ('CANCELLED', 'INVALIDATED')`,
    [saleId],
  )).rows[0]!.n;
}

/** A cancelled delivery on an approved sale: the predecessor of a replacement. */
async function cancelledAttempt(f: Fixture, service: JobCardService, key: string) {
  const { saleId, saleVersion, deliveryId } = await approveStandalone(
    f, service, key, deliveryPayload(f),
  );
  const delId = deliveryId!;
  const before = await cardVersion(f, delId);
  await service.cancel(f.manager, delId, {
    clientActionId: `${key}-cancel`,
    expectedVersion: before,
    cancelReason: 'Yeniden planlanacak.',
  });
  return { saleId, saleVersion, deliveryId: delId, deliveryVersion: await cardVersion(f, delId) };
}

function createAttempt(
  service: JobCardService,
  actor: JobCardActor,
  saleId: string,
  input: Record<string, unknown>,
) {
  return (service as unknown as {
    createSaleDeliveryAttempt: (a: JobCardActor, s: string, i: Record<string, unknown>) => Promise<unknown>;
  }).createSaleDeliveryAttempt(actor, saleId, input);
}

function errorCode(result: PromiseRejectedResult): string | undefined {
  return (result.reason as { code?: string }).code;
}

async function withTwoPools(
  run: (f: Fixture, pool2: Pool) => Promise<void>,
) {
  await withIntentSchema(process.env.TEST_DATABASE_URL, async (pool, schema) => {
    const f = await saleFixture(pool);
    const pool2 = new Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      options: `-c search_path=${schema},public`,
    });
    try {
      await run(f, pool2);
    } finally {
      await pool2.end();
    }
  });
}

describe.skipIf(!databaseUrl)(
  'SALE-003.1C delivery attempts hardening (PostgreSQL)',
  { timeout: 60_000 },
  () => {
    describe('current authority runs before the receipt and the flag', () => {
      it('rejects a replay after deactivation with 403 and returns no ids', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-auth-replay');
          const payload = {
            clientActionId: 'h-auth-replay-attempt',
            expectedVersion: saleVersion,
            delivery: deliveryPayload(f),
          };
          const created = await postAttempt(f.manager, saleId, payload, service);
          expect(created.statusCode).toBe(201);
          const createdId = created.json().deliveryId as string;
          expect(typeof createdId).toBe('string');

          await f.pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [f.manager.id]);

          const replay = await postAttempt(f.manager, saleId, payload, service);
          expect(replay.statusCode).toBe(403);
          const body = replay.json();
          expect(body).toMatchObject({ code: 'FORBIDDEN' });
          // K9: a deactivated user must not receive the stored receipt's ids.
          expect(body).not.toHaveProperty('deliveryId');
          expect(body).not.toHaveProperty('saleId');
          expect(body).not.toHaveProperty('saleVersion');
          expect(await deliveryCount(f, saleId)).toBe(1);
        });
      });

      it('returns 403 for a demoted user while the flag is off (auth before the flag)', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: false });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-auth-demoted');
          await f.pool.query("UPDATE users SET role = 'STAFF' WHERE id = $1", [f.manager.id]);

          const res = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-auth-demoted-attempt',
            expectedVersion: saleVersion,
            delivery: deliveryPayload(f),
          }, service);

          expect(res.statusCode).toBe(403);
          expect(res.json()).toMatchObject({ code: 'FORBIDDEN' });
          expect(res.json().code).not.toBe('SALE_DELIVERY_ATTEMPTS_DISABLED');
          expect(await deliveryCount(f, saleId)).toBe(0);
        });
      });

      it('lets an ADMIN open the first late delivery', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-auth-admin');

          const res = await postAttempt(f.admin, saleId, {
            clientActionId: 'h-auth-admin-attempt',
            expectedVersion: saleVersion,
            delivery: deliveryPayload(f),
          }, service);

          expect(res.statusCode).toBe(201);
          expect(res.json()).toMatchObject({ saleId, attemptNumber: 1 });
          expect(await deliveryCount(f, saleId)).toBe(1);
        });
      });
    });

    describe('evidence reconciliation', () => {
      it('rejects a stored DECLARED marker without supporting history and writes nothing', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion, deliveryId, deliveryVersion } = await cancelledAttempt(
            f, service, 'h-marker-conflict',
          );
          await f.pool.query(
            `UPDATE job_cards
                SET delivery_evidence = 'DECLARED', delivery_evidence_source = 'ITEM_DELIVERED',
                    delivery_evidence_occurred_at = NOW(), delivery_evidence_recorded_at = NOW()
              WHERE id = $1`,
            [deliveryId],
          );

          const before = await f.pool.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM job_card_activity_logs
              WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'`,
            [saleId],
          );
          const res = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-marker-conflict-attempt',
            expectedVersion: saleVersion,
            previousDeliveryId: deliveryId,
            expectedPreviousVersion: deliveryVersion,
            reason: 'Marker çelişkisi.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);

          expect(res.statusCode).toBe(409);
          expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_RECONCILIATION_REQUIRED' });
          expect(await deliveryCount(f, saleId)).toBe(1);
          const after = await f.pool.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM job_card_activity_logs
              WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'`,
            [saleId],
          );
          expect(after.rows[0]!.n).toBe(before.rows[0]!.n);
        });
      });

      it('rejects a NULL marker whose own history already declares delivery (rollback window)', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion, deliveryId, deliveryVersion } = await cancelledAttempt(
            f, service, 'h-rollback-window',
          );
          const itemId = (await f.pool.query<{ id: string }>(
            'SELECT id FROM job_card_delivery_items WHERE job_card_id = $1 ORDER BY id LIMIT 1',
            [deliveryId],
          )).rows[0]!.id;
          // The item was added with a delivery time, then the marker write never
          // happened (rollback window). The history alone must block the command.
          await f.pool.query(
            `INSERT INTO job_card_activity_logs
               (organization_id, job_card_id, event_type, new_value, created_at)
             VALUES ($1, $2, 'DELIVERY_ITEM_ADDED', $3::jsonb, NOW())`,
            [f.organizationId, deliveryId,
              JSON.stringify({ itemId, deliveredAt: new Date().toISOString() })],
          );

          const res = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-rollback-window-attempt',
            expectedVersion: saleVersion,
            previousDeliveryId: deliveryId,
            expectedPreviousVersion: deliveryVersion,
            reason: 'Geri alma penceresi.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);

          expect(res.statusCode).toBe(409);
          expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_RECONCILIATION_REQUIRED' });
          expect(await deliveryCount(f, saleId)).toBe(1);
        });
      });
    });

    describe('lock-order races never surface as ACTION_IN_PROGRESS', () => {
      it('races a replacement against invalidation of the previous attempt', async () => {
        await withTwoPools(async (f, pool2) => {
          const serviceA = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const serviceB = saleDeliveryAttemptService(f, {
            repository: new PostgresJobCardRepository(pool2),
            saleDeliveryAttemptsEnabled: true,
          });
          const { saleId, saleVersion, deliveryId, deliveryVersion } = await cancelledAttempt(
            f, serviceA, 'h-race-prev',
          );

          const [attemptResult, invalidateResult] = await Promise.allSettled([
            createAttempt(serviceA, f.manager, saleId, {
              clientActionId: randomUUID(),
              expectedVersion: saleVersion,
              previousDeliveryId: deliveryId,
              expectedPreviousVersion: deliveryVersion,
              reason: 'Geçersiz kılma ile yarışan deneme.',
              delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
            }),
            serviceB.invalidate(f.admin, deliveryId, {
              clientActionId: randomUUID(),
              expectedVersion: deliveryVersion,
              reasonCode: 'DUPLICATE',
              note: null,
            }),
          ]);

          for (const result of [attemptResult, invalidateResult]) {
            if (result.status === 'rejected') {
              expect(errorCode(result)).not.toBe('ACTION_IN_PROGRESS');
              expect(errorCode(result)).not.toBe('40P01');
            }
          }
          // The previous attempt is already cancelled, so invalidation always
          // finds a legal serial position: before the attempt (attempt sees a
          // bumped version) or after it (the attempt did not touch that row).
          expect(invalidateResult.status).toBe('fulfilled');

          const attemptCreated = attemptResult.status === 'fulfilled';
          if (attemptCreated) {
            expect(await deliveryCount(f, saleId)).toBe(2);
            expect(await liveDeliveryCount(f, saleId)).toBe(1);
          } else {
            expect(attemptResult.reason).toMatchObject({ statusCode: 409 });
            expect(['VERSION_CONFLICT', 'SALE_DELIVERY_ATTEMPTS_CHANGED',
              'SALE_DELIVERY_OPEN_OR_COMPLETED']).toContain(errorCode(attemptResult));
            expect(await deliveryCount(f, saleId)).toBe(1);
            expect(await liveDeliveryCount(f, saleId)).toBe(0);
          }
          const previous = (await f.pool.query<{ status: string }>(
            'SELECT status FROM job_cards WHERE id = $1', [deliveryId],
          )).rows[0]!;
          expect(previous.status).toBe('INVALIDATED');
        });
      });

      it('races a replacement against invalidation of the sale', async () => {
        await withTwoPools(async (f, pool2) => {
          const serviceA = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const serviceB = saleDeliveryAttemptService(f, {
            repository: new PostgresJobCardRepository(pool2),
            saleDeliveryAttemptsEnabled: true,
          });
          const { saleId, saleVersion, deliveryId, deliveryVersion } = await cancelledAttempt(
            f, serviceA, 'h-race-sale',
          );

          const [attemptResult, invalidateResult] = await Promise.allSettled([
            createAttempt(serviceA, f.manager, saleId, {
              clientActionId: randomUUID(),
              expectedVersion: saleVersion,
              previousDeliveryId: deliveryId,
              expectedPreviousVersion: deliveryVersion,
              reason: 'Satış iptali ile yarışan deneme.',
              delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
            }),
            serviceB.invalidate(f.admin, saleId, {
              clientActionId: randomUUID(),
              expectedVersion: saleVersion,
              reasonCode: 'DUPLICATE',
              note: null,
            }),
          ]);

          for (const result of [attemptResult, invalidateResult]) {
            if (result.status === 'rejected') {
              expect(errorCode(result)).not.toBe('ACTION_IN_PROGRESS');
              expect(errorCode(result)).not.toBe('40P01');
            }
          }

          const attemptCreated = attemptResult.status === 'fulfilled';
          const saleInvalidated = invalidateResult.status === 'fulfilled';
          // Both orders are legal, but only one of them can win the sale row.
          expect(attemptCreated !== saleInvalidated).toBe(true);

          const sale = (await f.pool.query<{ status: string; version: number }>(
            'SELECT status, version FROM job_cards WHERE id = $1', [saleId],
          )).rows[0]!;
          if (attemptCreated) {
            expect(sale.status).toBe('COMPLETED');
            expect(sale.version).toBe(saleVersion + 1);
            expect(await deliveryCount(f, saleId)).toBe(2);
            expect(await liveDeliveryCount(f, saleId)).toBe(1);
          } else {
            expect(attemptResult.reason).toMatchObject({ statusCode: 409 });
            expect(sale.status).toBe('INVALIDATED');
            expect(await deliveryCount(f, saleId)).toBe(1);
            expect(await liveDeliveryCount(f, saleId)).toBe(0);
          }
        });
      });
    });

    describe('chain read limit', () => {
      async function seedChain(
        f: Fixture,
        saleId: string,
        count: number,
        tipStatus: 'NEW' | 'CANCELLED' = 'NEW',
      ) {
        let previousId: string | null = null;
        let tipId = '';
        for (let index = 0; index < count; index += 1) {
          const status = index === count - 1 ? tipStatus : 'CANCELLED';
          const cancelled = status === 'CANCELLED';
          const id = (await f.pool.query<{ id: string }>(
            `INSERT INTO job_cards
               (organization_id, type, status, title, assigned_to, created_by,
                customer_id, delivery_source_sale_id, delivery_predecessor_id,
                cancelled_at, cancelled_by, cancel_reason)
             VALUES ($1, 'PRODUCT_DELIVERY', $2, $3, $4, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id`,
            [f.organizationId, status, `Zincir denemesi ${index + 1}`,
              f.otherStaff.id, f.customerId, saleId, previousId,
              cancelled ? new Date() : null,
              cancelled ? f.otherStaff.id : null,
              cancelled ? 'Zincir denemesi.' : null],
          )).rows[0]!.id;
          previousId = id;
          tipId = id;
        }
        return tipId;
      }

      it('returns 409 DELIVERY_CHAIN_LIMIT for 21 attempts on POST and on the continuity read', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-limit');
          const tipId = await seedChain(f, saleId, 21);

          const post = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-limit-attempt',
            expectedVersion: saleVersion,
            previousDeliveryId: tipId,
            expectedPreviousVersion: 1,
            reason: 'Sınır denemesi.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);
          expect(post.statusCode).toBe(409);
          expect(post.json()).toMatchObject({ code: 'DELIVERY_CHAIN_LIMIT' });

          const continuity = await getContinuity(f.manager, saleId, service);
          expect(continuity.statusCode).toBe(409);
          expect(continuity.json()).toMatchObject({ code: 'DELIVERY_CHAIN_LIMIT' });
          expect(await deliveryCount(f, saleId)).toBe(21);
        });
      });

      it('opens the 20th attempt when 19 exist and the continuity read then succeeds', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-limit-19');
          // A finished chain: the 20th attempt is the write that reaches the
          // read bound exactly, so the read side must still accept it.
          const tipId = await seedChain(f, saleId, 19, 'CANCELLED');

          const post = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-limit-19-attempt',
            expectedVersion: saleVersion,
            previousDeliveryId: tipId,
            expectedPreviousVersion: 1,
            reason: 'Yirminci deneme.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);
          expect(post.statusCode).toBe(201);
          expect(post.json()).toMatchObject({ saleId, attemptNumber: 20 });
          expect(await deliveryCount(f, saleId)).toBe(20);

          const continuity = await getContinuity(f.manager, saleId, service);
          expect(continuity.statusCode).toBe(200);
          expect(continuity.json()).toMatchObject({
            current: { attemptNumber: 20 },
            availableAction: 'NONE',
            blockedReason: 'LIVE_ATTEMPT',
          });
          expect(continuity.json().previous).toHaveLength(19);
        });
      });

      it('refuses the 21st attempt at 20 existing attempts and writes nothing', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId, saleVersion } = await approveStandalone(f, service, 'h-limit-20');
          const tipId = await seedChain(f, saleId, 20);

          const post = await postAttempt(f.manager, saleId, {
            clientActionId: 'h-limit-20-attempt',
            expectedVersion: saleVersion,
            previousDeliveryId: tipId,
            expectedPreviousVersion: 1,
            reason: 'Sınır denemesi.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);
          expect(post.statusCode).toBe(409);
          expect(post.json()).toMatchObject({ code: 'DELIVERY_CHAIN_LIMIT' });
          expect(await deliveryCount(f, saleId)).toBe(20);
          expect(await cardVersion(f, saleId)).toBe(saleVersion);

          // The 20-attempt chain is still readable: the write bound is the
          // read bound, so the refusal protects the read side rather than
          // creating a chain it would reject.
          const continuity = await getContinuity(f.manager, saleId, service);
          expect(continuity.statusCode).toBe(200);
          expect(continuity.json()).toMatchObject({ current: { attemptNumber: 20 } });
          expect(continuity.json().previous).toHaveLength(19);
        });
      });
    });

    describe('continuity eligibility', () => {
      it('reports SALE_NOT_ELIGIBLE for an inactive customer', async () => {
        await withSaleFixture(async (f) => {
          const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
          const { saleId } = await approveStandalone(f, service, 'h-inactive-customer');
          await f.pool.query("UPDATE customers SET status = 'inactive' WHERE id = $1", [f.customerId]);

          const res = await getContinuity(f.manager, saleId, service);
          expect(res.statusCode).toBe(200);
          expect(res.json()).toMatchObject({
            availableAction: 'NONE',
            blockedReason: 'SALE_NOT_ELIGIBLE',
            confirmationRequired: false,
          });
        });
      });
    });
  },
);

describe.skipIf(!databaseUrl)('SALE-003.1C migration 079 preflight (PostgreSQL)', () => {
  async function withSchema(run: (pool: Pool, schema: string) => Promise<void>): Promise<void> {
    const admin = new Pool({ connectionString: databaseUrl });
    const schema = `sale003c_hard_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      await run(pool, schema);
    } finally {
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
  }

  async function migrationsUpTo(number: number): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), 'sale003c-hard-'));
    const filenames = (await readdir(migrationsDirectory))
      .filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= number);
    for (const filename of filenames) {
      await copyFile(path.join(migrationsDirectory, filename), path.join(directory, filename));
    }
    return directory;
  }

  it('refuses two open linked deliveries at 078 and keeps 071 index and history', async () => {
    const previous = await migrationsUpTo(78);
    try {
      await withSchema(async (pool) => {
        const store = new PostgresMigrationStore(pool);
        await runMigrations({ migrationsDirectory: previous, store });

        const organizationId = (await pool.query<{ id: string }>(
          `INSERT INTO organizations (name, timezone)
           VALUES ('Preflight Klinik', 'Europe/Istanbul') RETURNING id`,
        )).rows[0]!.id;
        const userId = (await pool.query<{ id: string }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, 'Preflight Staff', $2, 'test-hash', 'STAFF') RETURNING id`,
          [organizationId, `${randomUUID()}@test.local`],
        )).rows[0]!.id;
        const customerId = (await pool.query<{ id: string }>(
          `INSERT INTO customers (organization_id, name, customer_type, status)
           VALUES ($1, 'Preflight Klinik', 'clinic', 'active') RETURNING id`,
          [organizationId],
        )).rows[0]!.id;
        const saleId = (await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by, customer_id)
           VALUES ($1, 'SALE', 'NEW', 'Preflight sale', $2, $2, $3) RETURNING id`,
          [organizationId, userId, customerId],
        )).rows[0]!.id;

        // 078 still carries 071's lifetime index; drop it to seed the legacy
        // shape 079's preflight must refuse. (The two rows cannot coexist with
        // that index, so the index cannot be present at failure time; what the
        // failed run must not do is leave 079's index or a moved head behind.)
        await pool.query('DROP INDEX job_cards_one_delivery_per_sale_idx');
        const root = (await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Preflight root', $2, $2, $3)
           RETURNING id`,
          [organizationId, userId, saleId],
        )).rows[0]!.id;
        await pool.query(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id, delivery_predecessor_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Preflight successor', $2, $2, $3, $4)`,
          [organizationId, userId, saleId, root],
        );

        await expect(runMigrations({ migrationsDirectory, store })).rejects.toThrow(
          /SALE-003\.1C preflight failed: 1 sale\(s\)/,
        );

        const indexes = (await pool.query<{ indexname: string }>(
          `SELECT indexname FROM pg_indexes
            WHERE schemaname = current_schema()
              AND indexname IN (
                'job_cards_one_delivery_per_sale_idx',
                'job_cards_one_open_or_completed_delivery_per_sale_idx'
              )`,
        )).rows.map((row) => row.indexname);
        // The 079 swap did not survive the failed migration: its index is not
        // there, and the seeded 078 shape is untouched.
        expect(indexes).toEqual([]);
        const openLinked = (await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_cards
            WHERE delivery_source_sale_id = $1 AND status NOT IN ('CANCELLED', 'INVALIDATED')`,
          [saleId],
        )).rows[0]!.n;
        expect(openLinked).toBe(2);

        const head = (await pool.query<{ version: string }>(
          'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
        )).rows[0]!.version;
        expect(head).toBe('078_sale_delivery_attempt_foundation');
        const catalog = await loadMigrationCatalog(migrationsDirectory);
        expect(catalog.head?.version).toBe('079_sale_delivery_attempts_writer');
      });
    } finally {
      await rm(previous, { recursive: true, force: true });
    }
  });
});

describe('SALE-003.1C integrity mapping (unit)', () => {
  function capture(run: () => never): unknown {
    try {
      run();
    } catch (error) {
      return error;
    }
    throw new Error('expected the mapper to throw');
  }

  it('rethrows unrelated 23505, 23514 and 23503 errors unchanged', () => {
    const unrelated = [
      { code: '23505', constraint: 'some_other_unique_idx' },
      { code: '23514', constraint: 'job_cards_check3' },
      { code: '23503', constraint: 'job_cards_delivery_source_sale_fk' },
    ];
    for (const error of unrelated) {
      expect(capture(() => mapSaleDeliveryAttemptIntegrityError(error))).toBe(error);
    }
  });
});
