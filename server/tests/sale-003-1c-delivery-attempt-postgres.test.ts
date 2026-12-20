import { randomUUID } from 'node:crypto';

import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';

import { toErrorResponse } from '../src/errors/index.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import type { RealtimeEventRecord } from '../src/modules/realtime/types.js';
import {
  saleDeliveryAttemptService,
  saleFixture,
  saleTime,
  standaloneSale,
  withSaleFixture,
} from './support/sale-harness.js';

/**
 * SALE-003.1C contract tests (command behaviour, PostgreSQL).
 *
 * Contract sources:
 * - SERVORA_MED_API_DRAFT.md: "Delivery continuity read (SALE-003.1B)" &
 *   "POST /api/job-cards/:saleId/delivery-attempts (SALE-003.1C)"
 * - DECISIONS.md: "SALE-003 — Late delivery and delivery attempts for an approved sale"
 * - docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §2.2, §3, §4, §9 (row C)
 * - docs/backlog/2026-12-02-flow-c-sale-003/FLOW-C-SALE-003-arastirma.md §3.1–§3.3, §6 (ex.1,3,5–10,13–15)
 */

type Fixture = Awaited<ReturnType<typeof saleFixture>>;

const MINUTE = 60_000;
const at = (offsetMs: number) =>
  new Date(Math.floor((Date.now() + offsetMs) / MINUTE) * MINUTE).toISOString();
const DELIVERY_AT = at(5 * MINUTE);
const DELIVERY_AT_2 = at(90 * MINUTE);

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

async function cardRow(f: Fixture, id: string) {
  return (await f.pool.query<{
    id: string;
    type: string;
    status: string;
    version: number;
    delivery_source_sale_id: string | null;
    delivery_predecessor_id: string | null;
    delivery_evidence: string | null;
    started_at: Date | null;
  }>(
    `SELECT id, type, status, version, delivery_source_sale_id,
            delivery_predecessor_id, delivery_evidence, started_at
       FROM job_cards WHERE id = $1`,
    [id],
  )).rows[0]!;
}

async function countDeliveriesForSale(f: Fixture, saleId: string): Promise<number> {
  return (await f.pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_cards
      WHERE delivery_source_sale_id = $1 AND type = 'PRODUCT_DELIVERY'`,
    [saleId],
  )).rows[0]!.n;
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
    items: [
      { productId: f.products[0]!, quantity: 2 },
      { productId: f.products[1]!, quantity: 5 },
    ],
    ...overrides,
  };
}

async function otherOrganizationManager(f: Fixture): Promise<JobCardActor> {
  const organizationId = (await f.pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ('Başka Diş Deposu', 'Europe/Istanbul') RETURNING id`,
  )).rows[0]!.id;
  return f.user('MANAGER', organizationId);
}

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'SALE-003.1C delivery attempts command (PostgreSQL)',
  { timeout: 60_000 },
  () => {
    it('rejects with 409 SALE_DELIVERY_ATTEMPTS_DISABLED and writes nothing when flag is off', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: false });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-flag-off');

        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);

        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_ATTEMPTS_DISABLED' });
        expect(await countDeliveriesForSale(f, saleId)).toBe(0);
        const logs = await f.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_card_activity_logs
            WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'`,
          [saleId],
        );
        expect(logs.rows[0]!.n).toBe(0);
      });
    });

    it('(ex.1) opens a late delivery on an approved sale without delivery, with JOB-010 offer and SALE_DELIVERY_CREATED', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, {
          saleDeliveryAttemptsEnabled: true,
          assignmentWindowEnabled: true,
        });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-ex1');

        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);

        expect(res.statusCode).toBe(201);
        const body = res.json();
        expect(body).toEqual({
          saleId,
          saleVersion: saleVersion + 1,
          deliveryId: expect.any(String),
          deliveryVersion: expect.any(Number),
          attemptNumber: 1,
        });

        const delivery = await cardRow(f, body.deliveryId);
        expect(delivery).toMatchObject({
          type: 'PRODUCT_DELIVERY',
          status: 'NEW',
          version: body.deliveryVersion,
          delivery_source_sale_id: saleId,
          delivery_predecessor_id: null,
        });

        const sale = await cardRow(f, saleId);
        expect(sale.version).toBe(saleVersion + 1);

        const offers = await f.pool.query<{ opened_reason: string; state: string; assignee_user_id: string }>(
          `SELECT opened_reason, state, assignee_user_id
             FROM job_card_assignment_offers WHERE job_card_id = $1`,
          [body.deliveryId],
        );
        expect(offers.rows).toEqual([{
          opened_reason: 'SALE_DELIVERY_ATTEMPT',
          state: 'OPEN',
          assignee_user_id: f.otherStaff.id,
        }]);

        const activity = await f.pool.query<{ metadata: Record<string, unknown> }>(
          `SELECT metadata FROM job_card_activity_logs
            WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'`,
          [saleId],
        );
        expect(activity.rows).toHaveLength(1);
        expect(activity.rows[0]!.metadata).toMatchObject({
          origin: 'LATE',
          predecessorId: null,
          evidenceClass: 'NONE',
          notDeliveredConfirmed: false,
        });
      });
    });

    it('(ex.3) replays identically for same clientActionId, rejects different payload, and denies demoted/deactivated user replay without leaking ids', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-ex3');
        const actionId = randomUUID();
        const payload = {
          clientActionId: actionId,
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        };

        const first = await postAttempt(f.manager, saleId, payload, service);
        expect(first.statusCode).toBe(201);
        const receipt = first.json();

        const replay = await postAttempt(f.manager, saleId, payload, service);
        expect(replay.statusCode).toBe(201);
        expect(replay.json()).toEqual(receipt);
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);

        const changed = await postAttempt(f.manager, saleId, {
          ...payload,
          delivery: deliveryPayload(f, { note: 'Farklı teslimat notu.' }),
        }, service);
        expect(changed.statusCode).toBeGreaterThanOrEqual(400);
        expect(changed.statusCode).toBeLessThan(500);
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);

        // Demote manager to STAFF in DB and replay with the exact same key:
        // authorization must run before receipt lookup and leak no saleId/deliveryId.
        await f.pool.query(`UPDATE users SET role = 'STAFF' WHERE id = $1`, [f.manager.id]);
        const demotedReplay = await postAttempt(
          { ...f.manager, role: 'MANAGER' },
          saleId,
          payload,
          service,
        );
        expect(demotedReplay.statusCode).toBe(403);
        expect(demotedReplay.json()).toMatchObject({ code: 'FORBIDDEN' });
        const serialized = JSON.stringify(demotedReplay.json());
        expect(serialized).not.toContain(saleId);
        expect(serialized).not.toContain(receipt.deliveryId);
      });
    });

    it('(ex.5) opens a replacement after cancelled class-NONE attempt, leaves old attempt untouched, and requires non-blank reason', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ex5', deliveryPayload(f),
        );
        const firstId = deliveryId!;
        const cancelled = await service.cancel(f.manager, firstId, {
          clientActionId: 'c-ex5-cancel',
          expectedVersion: (await cardRow(f, firstId)).version,
          cancelReason: 'Klinik randevuyu erteledi.',
        });
        const oldSnapshot = await cardRow(f, firstId);
        const oldItems = await f.pool.query(
          `SELECT id, product_id, quantity, delivered_at FROM job_card_delivery_items WHERE job_card_id = $1 ORDER BY id`,
          [firstId],
        );
        const saleVer = (await cardRow(f, saleId)).version;

        // Missing / blank reason -> 400
        for (const badReason of [undefined, '', '   ']) {
          const bad = await postAttempt(f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: saleVer,
            previousDeliveryId: firstId,
            expectedPreviousVersion: cancelled.version,
            ...(badReason !== undefined ? { reason: badReason } : {}),
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);
          expect(bad.statusCode).toBe(400);
          expect(bad.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
        }
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);

        // Valid replacement
        const reason = 'Yeni teslimat günü klinikle teyit edildi.';
        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVer,
          previousDeliveryId: firstId,
          expectedPreviousVersion: cancelled.version,
          reason,
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);

        expect(res.statusCode).toBe(201);
        const body = res.json();
        expect(body).toMatchObject({
          saleId,
          saleVersion: saleVer + 1,
          attemptNumber: 2,
        });
        expect(body.deliveryId).not.toBe(firstId);

        const second = await cardRow(f, body.deliveryId);
        expect(second).toMatchObject({
          status: 'NEW',
          version: body.deliveryVersion,
          delivery_source_sale_id: saleId,
          delivery_predecessor_id: firstId,
        });

        // Old attempt completely unchanged
        expect(await cardRow(f, firstId)).toEqual(oldSnapshot);
        const afterItems = await f.pool.query(
          `SELECT id, product_id, quantity, delivered_at FROM job_card_delivery_items WHERE job_card_id = $1 ORDER BY id`,
          [firstId],
        );
        expect(afterItems.rows).toEqual(oldItems.rows);

        const activity = await f.pool.query<{ metadata: Record<string, unknown> }>(
          `SELECT metadata FROM job_card_activity_logs
            WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'
            ORDER BY created_at DESC LIMIT 1`,
          [saleId],
        );
        expect(activity.rows[0]!.metadata).toMatchObject({
          origin: 'REPLACEMENT',
          predecessorId: firstId,
          reason,
          evidenceClass: 'NONE',
          notDeliveredConfirmed: false,
        });
      });
    });

    it('(ex.6) enforces notDeliveredConfirmed for class STARTED and rejects it for class NONE', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });

        // Class NONE rejects notDeliveredConfirmed: true
        const noneSale = await approveStandalone(f, service, 'c-ex6-none', deliveryPayload(f));
        const noneCancelled = await service.cancel(f.manager, noneSale.deliveryId!, {
          clientActionId: 'c-ex6-none-cancel',
          expectedVersion: (await cardRow(f, noneSale.deliveryId!)).version,
          cancelReason: 'Başlamadan iptal.',
        });
        const badConfirmed = await postAttempt(f.manager, noneSale.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, noneSale.saleId)).version,
          previousDeliveryId: noneSale.deliveryId!,
          expectedPreviousVersion: noneCancelled.version,
          reason: 'Tekrar planlandı.',
          notDeliveredConfirmed: true,
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(badConfirmed.statusCode).toBe(400);
        expect(badConfirmed.json()).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: { fieldErrors: { notDeliveredConfirmed: expect.any(String) } },
        });

        // Class STARTED: started then cancelled without item delivery time or submission
        const startedSale = await approveStandalone(
          f, service, 'c-ex6-started', deliveryPayload(f, { assignedTo: f.staff.id }),
        );
        const delId = startedSale.deliveryId!;
        const accepted = await service.acceptAssignment(f.staff, delId, {
          clientActionId: 'c-ex6-accept',
          expectedVersion: (await cardRow(f, delId)).version,
        });
        const started = await service.start(f.staff, delId, {
          clientActionId: 'c-ex6-start',
          expectedVersion: accepted.version,
        });
        const cancelled = await service.cancel(f.manager, delId, {
          clientActionId: 'c-ex6-cancel',
          expectedVersion: started.version,
          cancelReason: 'Klinik kapalıydı.',
        });
        const saleVer = (await cardRow(f, startedSale.saleId)).version;

        // Without confirmation -> 409 SALE_DELIVERY_CONFIRMATION_REQUIRED
        const unconfirmed = await postAttempt(f.manager, startedSale.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVer,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version,
          reason: 'Ertesi gün tekrar denenecek.',
          delivery: deliveryPayload(f, { assignedTo: f.staff.id, scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(unconfirmed.statusCode).toBe(409);
        expect(unconfirmed.json()).toMatchObject({ code: 'SALE_DELIVERY_CONFIRMATION_REQUIRED' });
        expect(await countDeliveriesForSale(f, startedSale.saleId)).toBe(1);

        // With notDeliveredConfirmed: true + reason -> 201 and recorded on SALE_DELIVERY_CREATED
        const confirmed = await postAttempt(f.manager, startedSale.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVer,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version,
          reason: 'Klinik kapalıydı, tekrar denenecek.',
          notDeliveredConfirmed: true,
          delivery: deliveryPayload(f, { assignedTo: f.staff.id, scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(confirmed.statusCode).toBe(201);

        const activity = await f.pool.query<{
          actor_id: string;
          created_at: Date;
          metadata: Record<string, unknown>;
        }>(
          `SELECT actor_id, created_at, metadata FROM job_card_activity_logs
            WHERE job_card_id = $1 AND event_type = 'SALE_DELIVERY_CREATED'
            ORDER BY created_at DESC LIMIT 1`,
          [startedSale.saleId],
        );
        expect(activity.rows[0]!.actor_id).toBe(f.manager.id);
        expect(activity.rows[0]!.created_at).toBeInstanceOf(Date);
        expect(activity.rows[0]!.metadata).toMatchObject({
          origin: 'REPLACEMENT',
          predecessorId: delId,
          evidenceClass: 'STARTED',
          notDeliveredConfirmed: true,
        });
      });
    });

    it('(ex.7) blocks with 409 SALE_DELIVERY_RECONCILIATION_REQUIRED when item delivery time was set then cleared/removed before cancel', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ex7', deliveryPayload(f, { assignedTo: f.staff.id }),
        );
        const delId = deliveryId!;
        const accepted = await service.acceptAssignment(f.staff, delId, {
          clientActionId: 'c-ex7-accept',
          expectedVersion: (await cardRow(f, delId)).version,
        });
        const started = await service.start(f.staff, delId, {
          clientActionId: 'c-ex7-start',
          expectedVersion: accepted.version,
        });
        const added = await service.addDeliveryItem(f.staff, delId, {
          clientActionId: 'c-ex7-item',
          expectedVersion: started.version,
          productId: f.products[0]!,
          deliveryPurpose: 'SALE',
          deliveredAt: DELIVERY_AT,
          quantity: 1,
        });
        const cleared = await service.patchDeliveryItem(f.staff, delId, added.item.id, {
          expectedVersion: added.jobCardVersion,
          deliveredAt: null,
        });
        const cancelled = await service.cancel(f.manager, delId, {
          clientActionId: 'c-ex7-cancel',
          expectedVersion: cleared.jobCardVersion,
          cancelReason: 'Hatalı teslim kaydı.',
        });

        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleId)).version,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version,
          reason: 'Yeniden denenmek istendi.',
          notDeliveredConfirmed: true,
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_RECONCILIATION_REQUIRED' });

        const cont = await getContinuity(f.manager, saleId, service);
        expect(cont.statusCode).toBe(200);
        expect(cont.json()).toMatchObject({
          evidenceClass: 'DECLARED',
          reconciliationRequired: true,
          availableAction: 'NONE',
          blockedReason: 'RECONCILIATION',
        });
      });
    });

    it('(ex.8) rejects after a COMPLETED attempt and after a COMPLETED-then-INVALIDATED attempt', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ex8', deliveryPayload(f, { assignedTo: f.staff.id }),
        );
        const delId = deliveryId!;
        const accepted = await service.acceptAssignment(f.staff, delId, {
          clientActionId: 'c-ex8-accept',
          expectedVersion: (await cardRow(f, delId)).version,
        });
        const started = await service.start(f.staff, delId, {
          clientActionId: 'c-ex8-start',
          expectedVersion: accepted.version,
        });
        const items = await f.pool.query<{ id: string }>(
          `SELECT id FROM job_card_delivery_items WHERE job_card_id = $1`,
          [delId],
        );
        let ver = started.version;
        for (const item of items.rows) {
          const patched = await service.patchDeliveryItem(f.staff, delId, item.id, {
            expectedVersion: ver,
            deliveredAt: DELIVERY_AT,
          });
          ver = patched.jobCardVersion;
        }
        const submitted = await service.submitForApproval(f.staff, delId, {
          clientActionId: 'c-ex8-submit',
          expectedVersion: ver,
          note: 'Teslimat tamamlandı.',
        });
        const completed = await service.approve(f.manager, delId, {
          clientActionId: 'c-ex8-approve-del',
          expectedVersion: submitted.version,
          note: 'Onaylandı.',
        });
        expect(completed.status).toBe('COMPLETED');

        // Completed attempt -> 409 SALE_DELIVERY_OPEN_OR_COMPLETED
        const afterCompleted = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleId)).version,
          previousDeliveryId: delId,
          expectedPreviousVersion: completed.version,
          reason: 'Tamamlanmış teslimden sonra deneme.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(afterCompleted.statusCode).toBe(409);
        expect(afterCompleted.json()).toMatchObject({ code: 'SALE_DELIVERY_OPEN_OR_COMPLETED' });
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);

        // Completed then invalidated -> still rejected (DECLARED -> RECONCILIATION_REQUIRED or OPEN_OR_COMPLETED)
        const invalidated = await service.invalidate(f.admin, delId, {
          clientActionId: 'c-ex8-invalidate',
          expectedVersion: completed.version,
          reasonCode: 'OTHER',
          note: 'Kayıt geçersiz kılındı.',
        });
        expect(invalidated.status).toBe('INVALIDATED');

        const afterInvalidated = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleId)).version,
          previousDeliveryId: delId,
          expectedPreviousVersion: invalidated.version,
          reason: 'Geçersiz kılınmış teslimden sonra deneme.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(afterInvalidated.statusCode).toBe(409);
        expect([
          'SALE_DELIVERY_RECONCILIATION_REQUIRED',
          'SALE_DELIVERY_OPEN_OR_COMPLETED',
        ]).toContain(afterInvalidated.json().code);
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);
      });
    });

    it('rejects with 409 SALE_DELIVERY_OPEN_OR_COMPLETED when a live attempt (NEW / ACCEPTED / IN_PROGRESS) exists', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-live', deliveryPayload(f, { assignedTo: f.staff.id }),
        );
        const delId = deliveryId!;

        for (const step of ['NEW', 'ACCEPTED', 'IN_PROGRESS'] as const) {
          if (step === 'ACCEPTED') {
            await service.acceptAssignment(f.staff, delId, {
              clientActionId: 'c-live-accept',
              expectedVersion: (await cardRow(f, delId)).version,
            });
          } else if (step === 'IN_PROGRESS') {
            await service.start(f.staff, delId, {
              clientActionId: 'c-live-start',
              expectedVersion: (await cardRow(f, delId)).version,
            });
          }
          const delRow = await cardRow(f, delId);
          expect(delRow.status).toBe(step);

          const res = await postAttempt(f.manager, saleId, {
            clientActionId: randomUUID(),
            expectedVersion: (await cardRow(f, saleId)).version,
            previousDeliveryId: delId,
            expectedPreviousVersion: delRow.version,
            reason: `Canlı (${step}) varken deneme.`,
            delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
          }, service);
          expect(res.statusCode).toBe(409);
          expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_OPEN_OR_COMPLETED' });
        }
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);
      });
    });

    it('(ex.9) rejects with 409 SALE_NOT_ELIGIBLE for INVALIDATED sale and non-COMPLETED sale, leaving existing delivery unchanged', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });

        // Non-COMPLETED sale (WAITING_APPROVAL)
        const pendingSale = await standaloneSale(f, { clientActionId: 'c-ex9-pending' });
        const submitted = await service.submitForApproval(f.staff, pendingSale.jobCardId, {
          clientActionId: 'c-ex9-submit',
          expectedVersion: pendingSale.version,
          note: 'Onay bekliyor.',
        });
        const pendingRes = await postAttempt(f.manager, pendingSale.jobCardId, {
          clientActionId: randomUUID(),
          expectedVersion: submitted.version,
          delivery: deliveryPayload(f),
        }, service);
        expect(pendingRes.statusCode).toBe(409);
        expect(pendingRes.json()).toMatchObject({ code: 'SALE_NOT_ELIGIBLE' });

        // INVALIDATED sale with an existing cancelled delivery
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ex9-inv', deliveryPayload(f),
        );
        const delCancelled = await service.cancel(f.manager, deliveryId!, {
          clientActionId: 'c-ex9-cancel-del',
          expectedVersion: (await cardRow(f, deliveryId!)).version,
          cancelReason: 'İptal.',
        });
        const saleInv = await service.invalidate(f.admin, saleId, {
          clientActionId: 'c-ex9-invalidate-sale',
          expectedVersion: (await cardRow(f, saleId)).version,
          reasonCode: 'OTHER',
          note: 'Satış geçersiz kılındı.',
        });
        const delSnapshot = await cardRow(f, deliveryId!);

        const invRes = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleInv.version,
          previousDeliveryId: deliveryId!,
          expectedPreviousVersion: delCancelled.version,
          reason: 'Geçersiz satışa deneme.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(invRes.statusCode).toBe(409);
        expect(invRes.json()).toMatchObject({ code: 'SALE_NOT_ELIGIBLE' });
        expect(await cardRow(f, deliveryId!)).toEqual(delSnapshot);
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);
      });
    });

    it('(ex.10) returns 403 FORBIDDEN for STAFF (even sale owner) and 404 JOB_CARD_NOT_FOUND for other org or missing sale', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-ex10');

        const staffRes = await postAttempt(f.staff, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);
        expect(staffRes.statusCode).toBe(403);
        expect(staffRes.json()).toMatchObject({ code: 'FORBIDDEN' });

        const otherManager = await otherOrganizationManager(f);
        const otherOrgRes = await postAttempt(otherManager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);
        expect(otherOrgRes.statusCode).toBe(404);
        expect(otherOrgRes.json()).toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });

        const missingRes = await postAttempt(f.manager, randomUUID(), {
          clientActionId: randomUUID(),
          expectedVersion: 1,
          delivery: deliveryPayload(f),
        }, service);
        expect(missingRes.statusCode).toBe(404);
        expect(missingRes.json()).toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
      });
    });

    it('(ex.14) rejects unverifiable history (item row without DELIVERY_ITEM_ADDED activity) with 409 SALE_DELIVERY_RECONCILIATION_REQUIRED even with notDeliveredConfirmed', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ex14', deliveryPayload(f),
        );
        const delId = deliveryId!;
        const cancelled = await service.cancel(f.manager, delId, {
          clientActionId: 'c-ex14-cancel',
          expectedVersion: (await cardRow(f, delId)).version,
          cancelReason: 'İptal edildi.',
        });

        // Plant an orphan delivery item directly in SQL without its DELIVERY_ITEM_ADDED activity
        await f.pool.query(
          `INSERT INTO job_card_delivery_items
             (organization_id, job_card_id, product_id, product_name_snapshot,
              delivery_purpose, quantity, delivered_at)
           VALUES ($1, $2, $3, 'Matrix set', 'SALE', 1, NULL)`,
          [f.organizationId, delId, f.products[0]!],
        );

        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleId)).version,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version,
          reason: 'Tutarsız geçmiş testi.',
          notDeliveredConfirmed: true,
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: 'SALE_DELIVERY_RECONCILIATION_REQUIRED' });
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);
      });
    });

    it('(ex.15) enforces chain integrity (tip, cross-sale, missing/extra previousDeliveryId, SQL fork/root/self-link)', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });

        // Sale A with 2 attempts (1 cancelled, 2 cancelled) -> 1 is NOT the tip
        const saleA = await approveStandalone(f, service, 'c-ex15-a', deliveryPayload(f));
        const a1 = saleA.deliveryId!;
        const a1Cancelled = await service.cancel(f.manager, a1, {
          clientActionId: 'c-ex15-a1-cancel',
          expectedVersion: (await cardRow(f, a1)).version,
          cancelReason: 'İlk iptal.',
        });
        const a2Res = await postAttempt(f.manager, saleA.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleA.saleId)).version,
          previousDeliveryId: a1,
          expectedPreviousVersion: a1Cancelled.version,
          reason: 'İkinci deneme.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(a2Res.statusCode).toBe(201);
        const a2 = a2Res.json().deliveryId as string;
        const a2Cancelled = await service.cancel(f.manager, a2, {
          clientActionId: 'c-ex15-a2-cancel',
          expectedVersion: (await cardRow(f, a2)).version,
          cancelReason: 'İkinci iptal.',
        });

        // Sale B with no attempts
        const saleB = await approveStandalone(f, service, 'c-ex15-b');

        // previousDeliveryId without expectedPreviousVersion -> 400
        const missingPrevVer = await postAttempt(f.manager, saleA.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleA.saleId)).version,
          previousDeliveryId: a2,
          reason: 'Eksik sürüm.',
          delivery: deliveryPayload(f),
        }, service);
        expect(missingPrevVer.statusCode).toBe(400);
        expect(missingPrevVer.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

        // expectedPreviousVersion without previousDeliveryId -> 400
        const missingPrevId = await postAttempt(f.manager, saleA.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleA.saleId)).version,
          expectedPreviousVersion: a2Cancelled.version,
          reason: 'Eksik kimlik.',
          delivery: deliveryPayload(f),
        }, service);
        expect(missingPrevId.statusCode).toBe(400);
        expect(missingPrevId.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

        // Non-tip previousDeliveryId (a1 instead of a2) -> 409 SALE_DELIVERY_CHAIN_CONFLICT
        const nonTip = await postAttempt(f.manager, saleA.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleA.saleId)).version,
          previousDeliveryId: a1,
          expectedPreviousVersion: a1Cancelled.version,
          reason: 'Eski halka.',
          delivery: deliveryPayload(f),
        }, service);
        expect(nonTip.statusCode).toBe(409);
        expect(nonTip.json()).toMatchObject({ code: 'SALE_DELIVERY_CHAIN_CONFLICT' });

        // previousDeliveryId belonging to another sale -> 409 SALE_DELIVERY_CHAIN_CONFLICT
        const crossSale = await postAttempt(f.manager, saleB.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleB.saleVersion,
          previousDeliveryId: a2,
          expectedPreviousVersion: a2Cancelled.version,
          reason: 'Başka satışın denemesi.',
          delivery: deliveryPayload(f),
        }, service);
        expect(crossSale.statusCode).toBe(409);
        expect(crossSale.json()).toMatchObject({ code: 'SALE_DELIVERY_CHAIN_CONFLICT' });

        // previousDeliveryId given when sale has no attempts -> 409 SALE_DELIVERY_CHAIN_CONFLICT
        const noAttemptsWithPrev = await postAttempt(f.manager, saleB.saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleB.saleVersion,
          previousDeliveryId: randomUUID(),
          expectedPreviousVersion: 1,
          reason: 'Denemesiz satışta önceki kimlik.',
          delivery: deliveryPayload(f),
        }, service);
        expect(noAttemptsWithPrev.statusCode).toBe(409);
        expect(noAttemptsWithPrev.json()).toMatchObject({ code: 'SALE_DELIVERY_CHAIN_CONFLICT' });

        // SQL index: second child of the same predecessor (a1 already has a2) -> 23505
        await expect(f.pool.query(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id, delivery_predecessor_id,
              cancelled_at, cancelled_by, cancel_reason)
           VALUES ($1, 'PRODUCT_DELIVERY', 'CANCELLED', 'Çatal deneme', $2, $2, $3, $4, NOW(), $2, 'Test iptal')`,
          [f.organizationId, f.otherStaff.id, saleA.saleId, a1],
        )).rejects.toMatchObject({
          code: '23505',
          constraint: 'job_cards_one_successor_per_delivery_idx',
        });

        // SQL index: second root (delivery_predecessor_id IS NULL) -> 23505
        await expect(f.pool.query(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id, delivery_predecessor_id,
              cancelled_at, cancelled_by, cancel_reason)
           VALUES ($1, 'PRODUCT_DELIVERY', 'CANCELLED', 'İkinci kök', $2, $2, $3, NULL, NOW(), $2, 'Test iptal')`,
          [f.organizationId, f.otherStaff.id, saleA.saleId],
        )).rejects.toMatchObject({
          code: '23505',
          constraint: 'job_cards_one_root_delivery_per_sale_idx',
        });

        // SQL CHECK: self-link -> 23514
        const selfId = randomUUID();
        await expect(f.pool.query(
          `INSERT INTO job_cards
             (id, organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id, delivery_predecessor_id,
              cancelled_at, cancelled_by, cancel_reason)
           VALUES ($1, $2, 'PRODUCT_DELIVERY', 'CANCELLED', 'Kendine bağ', $3, $3, $4, $1, NOW(), $3, 'Test iptal')`,
          [selfId, f.organizationId, f.otherStaff.id, saleA.saleId],
        )).rejects.toMatchObject({
          code: '23514',
          constraint: 'job_cards_delivery_predecessor_self_check',
        });
      });
    });

    it('rejects stale expectedVersion (sale) and stale expectedPreviousVersion with 409 VERSION_CONFLICT and writes nothing', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-ver', deliveryPayload(f),
        );
        const delId = deliveryId!;
        const cancelled = await service.cancel(f.manager, delId, {
          clientActionId: 'c-ver-cancel',
          expectedVersion: (await cardRow(f, delId)).version,
          cancelReason: 'İptal.',
        });
        const currentSaleVer = (await cardRow(f, saleId)).version;

        const staleSale = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: currentSaleVer - 1,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version,
          reason: 'Eski satış sürümü.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(staleSale.statusCode).toBe(409);
        expect(staleSale.json()).toMatchObject({ code: 'VERSION_CONFLICT' });

        const stalePrev = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: currentSaleVer,
          previousDeliveryId: delId,
          expectedPreviousVersion: cancelled.version - 1,
          reason: 'Eski teslim sürümü.',
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(stalePrev.statusCode).toBe(409);
        expect(stalePrev.json()).toMatchObject({ code: 'VERSION_CONFLICT' });
        expect(await countDeliveriesForSale(f, saleId)).toBe(1);
      });
    });

    it('reuses approval delivery validation (scheduledEndsAt, unknown keys) and inactive customer guard without writing', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-val');

        const badEndsAt = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f, {
            scheduledEndsAt: new Date(Date.parse(DELIVERY_AT) - 10 * MINUTE).toISOString(),
          }),
        }, service);
        expect(badEndsAt.statusCode).toBe(400);
        expect(badEndsAt.json()).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: { fieldErrors: { 'delivery.scheduledEndsAt': expect.any(String) } },
        });

        const unknownKey = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f, { unexpectedField: 'x' }),
        }, service);
        expect(unknownKey.statusCode).toBe(400);
        expect(unknownKey.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

        await f.pool.query(`UPDATE customers SET status = 'inactive' WHERE id = $1`, [f.customerId]);
        const inactive = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);
        expect(inactive.statusCode).toBe(409);
        expect(inactive.json()).toMatchObject({ code: 'CUSTOMER_INACTIVE' });
        expect(await countDeliveriesForSale(f, saleId)).toBe(0);
      });
    });

    it('(ex.13) works with calendar and messaging off and writes no stock or finance rows', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, {
          saleDeliveryAttemptsEnabled: true,
          calendarEnabled: false,
        });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-ex13');

        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f),
        }, service);
        expect(res.statusCode).toBe(201);

        expect((await f.pool.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM calendar_events',
        )).rows[0]!.n).toBe(0);
        expect((await f.pool.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM messages',
        )).rows[0]!.n).toBe(0);

        // No stock/finance tables exist in the schema (MOD-001 boundary).
        const stockFinanceTables = await f.pool.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables
            WHERE table_schema = current_schema()
              AND table_name ~* '(stock|inventory|warehouse|finance|ledger|invoice|accounting|payment)'`,
        );
        expect(stockFinanceTables.rows).toEqual([]);
      });
    });

    it('updates delivery continuity after each attempt and hides ids from STAFF sale owner for others attempts', async () => {
      await withSaleFixture(async (f) => {
        const service = saleDeliveryAttemptService(f, { saleDeliveryAttemptsEnabled: true });
        const { saleId, saleVersion } = await approveStandalone(f, service, 'c-cont');

        // Attempt 1 (late delivery assigned to otherStaff)
        const first = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: saleVersion,
          delivery: deliveryPayload(f, { assignedTo: f.otherStaff.id }),
        }, service);
        expect(first.statusCode).toBe(201);
        const firstBody = first.json();

        const cont1 = await getContinuity(f.manager, saleId, service);
        expect(cont1.statusCode).toBe(200);
        expect(cont1.json()).toEqual({
          saleId,
          saleVersion: firstBody.saleVersion,
          chainStatus: 'VALID',
          current: {
            attemptNumber: 1,
            id: firstBody.deliveryId,
            version: firstBody.deliveryVersion,
            status: 'NEW',
            scheduledAt: DELIVERY_AT,
          },
          previous: [],
          evidenceClass: 'NONE',
          reconciliationRequired: false,
          availableAction: 'NONE',
          blockedReason: 'LIVE_ATTEMPT',
          confirmationRequired: false,
        });

        // Cancel attempt 1, then open attempt 2
        const cancelled = await service.cancel(f.manager, firstBody.deliveryId, {
          clientActionId: 'c-cont-cancel-1',
          expectedVersion: firstBody.deliveryVersion,
          cancelReason: 'İlk deneme iptal edildi.',
        });
        const second = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: firstBody.saleVersion,
          previousDeliveryId: firstBody.deliveryId,
          expectedPreviousVersion: cancelled.version,
          reason: 'İkinci deneme açıldı.',
          delivery: deliveryPayload(f, { assignedTo: f.otherStaff.id, scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(second.statusCode).toBe(201);
        const secondBody = second.json();

        const cont2Manager = await getContinuity(f.manager, saleId, service);
        expect(cont2Manager.statusCode).toBe(200);
        expect(cont2Manager.json()).toEqual({
          saleId,
          saleVersion: secondBody.saleVersion,
          chainStatus: 'VALID',
          current: {
            attemptNumber: 2,
            id: secondBody.deliveryId,
            version: secondBody.deliveryVersion,
            status: 'NEW',
            scheduledAt: DELIVERY_AT_2,
          },
          previous: [{
            attemptNumber: 1,
            id: firstBody.deliveryId,
            status: 'CANCELLED',
            scheduledAt: DELIVERY_AT,
            reason: 'İlk deneme iptal edildi.',
          }],
          evidenceClass: 'NONE',
          reconciliationRequired: false,
          availableAction: 'NONE',
          blockedReason: 'LIVE_ATTEMPT',
          confirmationRequired: false,
        });

        // STAFF sale owner sees null ids for attempts assigned to otherStaff
        const cont2Staff = await getContinuity(f.staff, saleId, service);
        expect(cont2Staff.statusCode).toBe(200);
        expect(cont2Staff.json()).toMatchObject({
          saleId,
          chainStatus: 'VALID',
          current: { attemptNumber: 2, id: null, version: null, status: 'NEW' },
          previous: [{ attemptNumber: 1, id: null, status: 'CANCELLED', reason: null }],
          availableAction: 'NONE',
          blockedReason: null,
        });
        const staffSerialized = JSON.stringify(cont2Staff.json());
        expect(staffSerialized).not.toContain(firstBody.deliveryId);
        expect(staffSerialized).not.toContain(secondBody.deliveryId);
      });
    });

    it('stores realtime events without reason text or customer/contact names', async () => {
      await withSaleFixture(async (f) => {
        const published: RealtimeEventRecord[] = [];
        const service = saleDeliveryAttemptService(f, {
          saleDeliveryAttemptsEnabled: true,
          realtimePublisher: { publish: (event) => published.push(event) },
        });
        const { saleId, deliveryId } = await approveStandalone(
          f, service, 'c-rt', deliveryPayload(f),
        );
        const cancelled = await service.cancel(f.manager, deliveryId!, {
          clientActionId: 'c-rt-cancel',
          expectedVersion: (await cardRow(f, deliveryId!)).version,
          cancelReason: 'Gizli iptal gerekçesi metni.',
        });

        const beforeMaxId = (await f.pool.query<{ max_id: string | null }>(
          'SELECT max(id)::text AS max_id FROM realtime_events',
        )).rows[0]!.max_id ?? '0';
        published.length = 0;

        const secretReason = 'Çok özel klinik teslimat gerekçesi 9876';
        const res = await postAttempt(f.manager, saleId, {
          clientActionId: randomUUID(),
          expectedVersion: (await cardRow(f, saleId)).version,
          previousDeliveryId: deliveryId!,
          expectedPreviousVersion: cancelled.version,
          reason: secretReason,
          delivery: deliveryPayload(f, { scheduledAt: DELIVERY_AT_2 }),
        }, service);
        expect(res.statusCode).toBe(201);

        const storedRows = (await f.pool.query(
          'SELECT * FROM realtime_events WHERE id > $1::bigint ORDER BY id',
          [beforeMaxId],
        )).rows;
        expect(storedRows.length).toBeGreaterThan(0);

        const serialized = JSON.stringify({ storedRows, published }, (_k, v) =>
          typeof v === 'bigint' ? v.toString() : v,
        );
        expect(serialized).not.toContain(secretReason);
        expect(serialized).not.toContain('Dental Klinik');
        expect(serialized).not.toContain('Planned doctor');
        expect(serialized).not.toContain('Actual doctor');
      });
    });
  },
);
