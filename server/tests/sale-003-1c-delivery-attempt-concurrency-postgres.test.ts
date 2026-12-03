import { randomUUID } from 'node:crypto';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { withIntentSchema } from './support/lifecycle-intent-harness.js';
import {
  saleDeliveryAttemptService,
  saleFixture,
  standaloneSale,
} from './support/sale-harness.js';

/**
 * SALE-003.1C concurrency tests (PostgreSQL, two pools / real locks).
 *
 * Contract sources:
 * - SERVORA_MED_API_DRAFT.md: "POST /api/job-cards/:saleId/delivery-attempts (SALE-003.1C)"
 * - docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §4.2 (locks), §9 (row C)
 * - docs/backlog/2026-12-02-flow-c-sale-003/FLOW-C-SALE-003-arastirma.md §6 (ex.2, ex.4)
 */

const MINUTE = 60_000;
const at = (offsetMs: number) =>
  new Date(Math.floor((Date.now() + offsetMs) / MINUTE) * MINUTE).toISOString();
const DELIVERY_AT = at(5 * MINUTE);
const DELIVERY_AT_2 = at(90 * MINUTE);

async function withTwoPools(
  run: (
    f: Awaited<ReturnType<typeof saleFixture>>,
    pool2: Pool,
  ) => Promise<void>,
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

async function approveStandalone(
  f: Awaited<ReturnType<typeof saleFixture>>,
  service: ReturnType<typeof saleDeliveryAttemptService>,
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

function deliveryPayload(
  f: Awaited<ReturnType<typeof saleFixture>>,
  overrides: Record<string, unknown> = {},
) {
  return {
    assignedTo: f.otherStaff.id,
    scheduledAt: DELIVERY_AT,
    deliveryPurpose: 'SALE',
    note: 'Eşzamanlı teslimat planı.',
    items: [{ productId: f.products[0]!, quantity: 2 }],
    ...overrides,
  };
}

function createAttempt(
  service: ReturnType<typeof saleDeliveryAttemptService>,
  actor: Awaited<ReturnType<typeof saleFixture>>['manager'],
  saleId: string,
  input: Record<string, unknown>,
) {
  return (service as unknown as {
    createSaleDeliveryAttempt: (a: typeof actor, s: string, i: Record<string, unknown>) => Promise<unknown>;
  }).createSaleDeliveryAttempt(actor, saleId, input);
}

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'SALE-003.1C delivery attempts concurrency (PostgreSQL)',
  { timeout: 30_000 },
  () => {
    it('(ex.2) allows exactly one of two concurrent late-delivery requests on the same sale', async () => {
      await withTwoPools(async (f, pool2) => {
        const serviceA = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const serviceB = saleDeliveryAttemptService(f, {
          repository: new PostgresJobCardRepository(pool2),
          saleDeliveryAttemptsEnabled: true,
        });
        const { saleId, saleVersion } = await approveStandalone(f, serviceA, 'conc-ex2');

        const [resA, resB] = await Promise.allSettled([
          createAttempt(serviceA, f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: saleVersion,
            delivery: deliveryPayload(f),
          }),
          createAttempt(serviceB, f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: saleVersion,
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }),
        ]);

        const fulfilled = [resA, resB].filter((r): r is PromiseFulfilledResult<unknown> => r.status === 'fulfilled');
        const rejected = [resA, resB].filter((r): r is PromiseRejectedResult => r.status === 'rejected');

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(fulfilled[0]!.value).toMatchObject({
          saleId,
          saleVersion: saleVersion + 1,
          attemptNumber: 1,
        });
        expect(rejected[0]!.reason).toMatchObject({ statusCode: 409 });
        expect([
          'SALE_DELIVERY_OPEN_OR_COMPLETED',
          'VERSION_CONFLICT',
          'SALE_DELIVERY_ATTEMPTS_CHANGED',
        ]).toContain((rejected[0]!.reason as { code?: string }).code);

        const count = await f.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_cards
            WHERE delivery_source_sale_id = $1 AND type = 'PRODUCT_DELIVERY'`,
          [saleId],
        );
        expect(count.rows[0]!.n).toBe(1);
      });
    });

    it('(ex.4a) races a delivery attempt against cancel of the previous attempt without deadlock', async () => {
      await withTwoPools(async (f, pool2) => {
        const serviceA = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const serviceB = saleDeliveryAttemptService(f, {
          repository: new PostgresJobCardRepository(pool2),
          saleDeliveryAttemptsEnabled: true,
        });
        const { saleId, saleVersion, deliveryId } = await approveStandalone(
          f, serviceA, 'conc-ex4a', deliveryPayload(f),
        );
        const delId = deliveryId!;
        const delVer = (await f.pool.query<{ version: number }>(
          'SELECT version FROM job_cards WHERE id = $1', [delId],
        )).rows[0]!.version;

        const [attemptResult, cancelResult] = await Promise.allSettled([
          createAttempt(serviceA, f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: saleVersion,
            previousDeliveryId: delId,
            expectedPreviousVersion: delVer,
            reason: 'İptal ile yarışan deneme.',
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }),
          serviceB.cancel(f.manager, delId, {
            clientActionId: randomUUID(),
            expectedVersion: delVer,
            cancelReason: 'Yarışan iptal.',
          }),
        ]);

        // Neither may fail with PostgreSQL deadlock (40P01)
        for (const r of [attemptResult, cancelResult]) {
          if (r.status === 'rejected') {
            expect((r.reason as { code?: string }).code).not.toBe('40P01');
          }
        }
        // Cancel must succeed (it only targets the live delivery)
        expect(cancelResult.status).toBe('fulfilled');

        // At most one live attempt exists
        const live = await f.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_cards
            WHERE delivery_source_sale_id = $1
              AND type = 'PRODUCT_DELIVERY'
              AND status NOT IN ('CANCELLED', 'INVALIDATED')`,
          [saleId],
        );
        expect(live.rows[0]!.n).toBeLessThanOrEqual(1);

        // Attempt either rejected with 409 (saw live attempt or version/set changed) or created 2nd attempt
        if (attemptResult.status === 'rejected') {
          expect(attemptResult.reason).toMatchObject({ statusCode: 409 });
          expect([
            'SALE_DELIVERY_OPEN_OR_COMPLETED',
            'VERSION_CONFLICT',
            'SALE_DELIVERY_ATTEMPTS_CHANGED',
          ]).toContain((attemptResult.reason as { code?: string }).code);
        }
      });
    });

    it('(ex.4b) races a replacement attempt against addDeliveryItem on the previous attempt without deadlock', async () => {
      await withTwoPools(async (f, pool2) => {
        const serviceA = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const serviceB = saleDeliveryAttemptService(f, {
          repository: new PostgresJobCardRepository(pool2),
          saleDeliveryAttemptsEnabled: true,
        });
        const { saleId, saleVersion, deliveryId } = await approveStandalone(
          f, serviceA, 'conc-ex4b', deliveryPayload(f, { assignedTo: f.staff.id }),
        );
        const delId = deliveryId!;
        const delVer0 = (await f.pool.query<{ version: number }>(
          'SELECT version FROM job_cards WHERE id = $1', [delId],
        )).rows[0]!.version;
        const accepted = await serviceA.acceptAssignment(f.staff, delId, {
          clientActionId: 'conc-ex4b-accept',
          expectedVersion: delVer0,
        });
        const started = await serviceA.start(f.staff, delId, {
          clientActionId: 'conc-ex4b-start',
          expectedVersion: accepted.version,
        });

        const [attemptResult, itemResult] = await Promise.allSettled([
          createAttempt(serviceA, f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: saleVersion,
            previousDeliveryId: delId,
            expectedPreviousVersion: started.version,
            reason: 'Kalem ekleme ile yarışan deneme.',
            notDeliveredConfirmed: true,
            delivery: deliveryPayload(f, { assignedTo: f.staff.id, scheduledAt: DELIVERY_AT_2 }),
          }),
          serviceB.addDeliveryItem(f.staff, delId, {
            clientActionId: randomUUID(),
            expectedVersion: started.version,
            productId: f.products[1]!,
            deliveryPurpose: 'SALE',
            deliveredAt: DELIVERY_AT,
            quantity: 3,
          }),
        ]);

        for (const r of [attemptResult, itemResult]) {
          if (r.status === 'rejected') {
            expect((r.reason as { code?: string }).code).not.toBe('40P01');
          }
        }
        expect(itemResult.status).toBe('fulfilled');
        expect(attemptResult.status).toBe('rejected');
        expect(attemptResult.reason).toMatchObject({ statusCode: 409 });

        const live = await f.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_cards
            WHERE delivery_source_sale_id = $1
              AND type = 'PRODUCT_DELIVERY'
              AND status NOT IN ('CANCELLED', 'INVALIDATED')`,
          [saleId],
        );
        expect(live.rows[0]!.n).toBe(1);
      });
    });
  },
);
