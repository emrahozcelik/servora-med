import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';

import { toErrorResponse } from '../src/errors/index.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import type { RealtimeEventRecord } from '../src/modules/realtime/types.js';
import { saleFixture, saleTime, standaloneSale, withSaleFixture } from './support/sale-harness.js';

/**
 * SALE-003.1B (read side, PostgreSQL). Owning design:
 * docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md
 * §5.1, §5.2 and §7 row B.
 *
 * 071 still permits one linked delivery per sale, so these tests cover the
 * single-attempt and no-attempt paths through the real service and database.
 * The multi-attempt chain rules live in the pure suite
 * (tests/sale-003-1b-delivery-continuity.test.ts); the index is never dropped
 * or bypassed here.
 */

type Fixture = Awaited<ReturnType<typeof saleFixture>>;

const MINUTE = 60_000;
const at = (offsetMs: number) => new Date(Math.floor((Date.now() + offsetMs) / MINUTE) * MINUTE).toISOString();
// Inside the 30-minute START tolerance so the attempt can be started without
// an early-start authorization, while still a valid future schedule.
const DELIVERY_AT = at(5 * MINUTE);

function windowedService(f: Fixture) {
  const published: RealtimeEventRecord[] = [];
  const service = new JobCardService(
    f.repository, () => saleTime,
    { publish: (event) => published.push(event) },
    { enabled: false }, { enabled: false }, { enabled: false, reminderLeadMinutes: 30 },
    {}, { enabled: true },
  );
  return { service, published };
}
type Service = ReturnType<typeof windowedService>['service'];

/** A standalone sale, submitted and waiting for the manager. */
async function waitingStandalone(f: Fixture, service: Service, key: string) {
  const sale = await standaloneSale(f, { clientActionId: `${key}-standalone` });
  const submitted = await service.submitForApproval(f.staff, sale.jobCardId, {
    clientActionId: `${key}-submit`, expectedVersion: sale.version, note: 'Telefon siparişi.',
  });
  return { saleId: sale.jobCardId, version: submitted.version };
}

/** Approval opens the one delivery 071 allows, assigned to `assignedTo`. */
async function approvedSaleWithDelivery(
  f: Fixture,
  service: Service,
  key: string,
  assignedTo: string,
) {
  const { saleId, version } = await waitingStandalone(f, service, key);
  const approved = await service.approve(f.manager, saleId, {
    clientActionId: `${key}-approve`,
    expectedVersion: version,
    note: 'Satış onaylandı.',
    delivery: {
      assignedTo,
      scheduledAt: DELIVERY_AT,
      items: [{ productId: f.products[0]!, quantity: 1 }],
    },
  }) as { deliveryJobCardId?: string };
  const deliveryId = approved.deliveryJobCardId!;
  expect(typeof deliveryId).toBe('string');
  return { saleId, deliveryId };
}

async function saleVersion(f: Fixture, saleId: string): Promise<number> {
  return (await f.pool.query<{ version: number }>(
    'SELECT version FROM job_cards WHERE id = $1', [saleId],
  )).rows[0]!.version;
}

/** The approval path bumps the delivery once per created item, so never assume 1. */
async function cardVersion(f: Fixture, jobCardId: string): Promise<number> {
  return (await f.pool.query<{ version: number }>(
    'SELECT version FROM job_cards WHERE id = $1', [jobCardId],
  )).rows[0]!.version;
}

async function otherOrganizationManager(f: Fixture): Promise<JobCardActor> {
  const organizationId = (await f.pool.query<{ id: string }>(
    `INSERT INTO organizations (name,timezone) VALUES ('Other dental org','Europe/Istanbul') RETURNING id`,
  )).rows[0]!.id;
  return f.user('MANAGER', organizationId);
}

async function call(
  f: Fixture,
  actor: JobCardActor,
  request: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown> },
  service: Service,
) {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    return reply.code(response.statusCode).send(response.body);
  });
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service,
    authenticate: async (request) => { request.currentUser = { ...actor } as never; },
  });
  try {
    return await app.inject(request);
  } finally {
    await app.close();
  }
}

describe.skipIf(!process.env.TEST_DATABASE_URL)('SALE-003.1B delivery continuity', { timeout: 60_000 }, () => {
  it('reports the no-attempt view for a sale without a delivery', async () => {
    await withSaleFixture(async (f) => {
      const sale = await standaloneSale(f, { clientActionId: 'b-none-create' });

      const view = await f.service.getSaleDeliveryContinuity(f.manager, sale.jobCardId);

      expect(view).toEqual({
        saleId: sale.jobCardId,
        saleVersion: await saleVersion(f, sale.jobCardId),
        chainStatus: 'VALID',
        current: null,
        previous: [],
        evidenceClass: 'NONE',
        reconciliationRequired: false,
        availableAction: 'NONE',
        blockedReason: 'FEATURE_DISABLED',
        confirmationRequired: false,
      });
    });
  });

  it('reports the delivery opened at approval as attempt 1, with the manager version', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'b-one', f.otherStaff.id);

      const managerView = await service.getSaleDeliveryContinuity(f.manager, saleId);
      expect(managerView).toEqual({
        saleId,
        saleVersion: await saleVersion(f, saleId),
        chainStatus: 'VALID',
        current: {
          attemptNumber: 1,
          id: deliveryId,
          version: await cardVersion(f, deliveryId),
          status: 'NEW',
          scheduledAt: DELIVERY_AT,
        },
        previous: [],
        evidenceClass: 'NONE',
        reconciliationRequired: false,
        availableAction: 'NONE',
        blockedReason: 'FEATURE_DISABLED',
        confirmationRequired: false,
      });

      // The sale owner may read the view, but the attempt belongs to another
      // staff member: no id, no version, and no management blocker.
      const staffView = await service.getSaleDeliveryContinuity(f.staff, saleId);
      expect(staffView).toEqual({
        saleId,
        saleVersion: managerView.saleVersion,
        chainStatus: 'VALID',
        current: {
          attemptNumber: 1,
          id: null,
          version: null,
          status: 'NEW',
          scheduledAt: DELIVERY_AT,
        },
        previous: [],
        evidenceClass: 'NONE',
        reconciliationRequired: false,
        availableAction: 'NONE',
        blockedReason: null,
        confirmationRequired: false,
      });
    });
  });

  it('reports a cancelled attempt with its reason for management and hides it from staff', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'b-cancel', f.otherStaff.id);

      const cancelled = await service.cancel(f.manager, deliveryId, {
        clientActionId: 'b-cancel-delivery',
        expectedVersion: await cardVersion(f, deliveryId),
        cancelReason: 'Müşteri teslimatı iptal etti.',
      });
      expect(cancelled.status).toBe('CANCELLED');

      const managerView = await service.getSaleDeliveryContinuity(f.manager, saleId);
      expect(managerView.current).toEqual({
        attemptNumber: 1,
        id: deliveryId,
        version: cancelled.version,
        status: 'CANCELLED',
        scheduledAt: DELIVERY_AT,
      });
      // A never-started attempt carries no delivery evidence.
      expect(managerView.evidenceClass).toBe('NONE');
      expect(managerView.reconciliationRequired).toBe(false);
      expect(managerView.previous).toEqual([]);

      // The sale owner sees the attempt but not the id/version, and the cancel
      // reason belongs to another staff member's attempt.
      const staffView = await service.getSaleDeliveryContinuity(f.staff, saleId);
      expect(staffView.current).toEqual({
        attemptNumber: 1, id: null, version: null, status: 'CANCELLED', scheduledAt: DELIVERY_AT,
      });
      expect(staffView.blockedReason).toBeNull();
    });
  });

  it('requires reconciliation when a DECLARED attempt was cancelled', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'b-declared', f.staff.id);

      const accepted = await service.acceptAssignment(f.staff, deliveryId, {
        clientActionId: 'b-declared-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      const started = await service.start(f.staff, deliveryId, {
        clientActionId: 'b-declared-start', expectedVersion: accepted.version,
      });
      const item = await service.addDeliveryItem(f.staff, deliveryId, {
        clientActionId: 'b-declared-item',
        expectedVersion: started.version,
        productId: f.products[0]!,
        deliveryPurpose: 'SALE',
        deliveredAt: DELIVERY_AT,
        quantity: 1,
      });
      const marker = (await f.pool.query<{ delivery_evidence: string | null }>(
        'SELECT delivery_evidence FROM job_cards WHERE id = $1', [deliveryId],
      )).rows[0]!;
      expect(marker.delivery_evidence).toBe('DECLARED');

      const cancelled = await service.cancel(f.manager, deliveryId, {
        clientActionId: 'b-declared-cancel',
        expectedVersion: item.jobCardVersion,
        cancelReason: 'Teslimat kaydı düzeltilecek.',
      });

      const view = await service.getSaleDeliveryContinuity(f.manager, saleId);
      expect(view.current).toMatchObject({
        attemptNumber: 1, id: deliveryId, status: 'CANCELLED', version: cancelled.version,
      });
      expect(view.evidenceClass).toBe('DECLARED');
      expect(view.reconciliationRequired).toBe(true);
      expect(view.availableAction).toBe('NONE');
      expect(view.blockedReason).toBe('FEATURE_DISABLED');
      expect(view.previous).toEqual([]);
    });
  });

  it('answers 404 to staff who are not the sale assignee and to another organization', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId } = await approvedSaleWithDelivery(f, service, 'b-access', f.otherStaff.id);

      await expect(service.getSaleDeliveryContinuity(f.otherStaff, saleId)).rejects
        .toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
      await expect(service.getSaleDeliveryContinuity(await otherOrganizationManager(f), saleId)).rejects
        .toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
      await expect(service.getSaleDeliveryContinuity(f.manager, 'not-a-uuid')).rejects
        .toMatchObject({ statusCode: 400 });
    });
  });

  it('keeps the job detail linkedDelivery shape and selection unchanged', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'b-regress', f.otherStaff.id);

      const managerDetail = await service.detail(f.manager, saleId);
      expect(managerDetail.linkedDelivery).toEqual({ id: deliveryId, status: 'NEW' });

      const staffDetail = await service.detail(f.staff, saleId);
      expect(staffDetail.linkedDelivery).toEqual({ id: null, status: 'NEW' });
    });
  });

  it('serves GET /:id/delivery-continuity without the legacy includeSaleCapability flag', async () => {
    await withSaleFixture(async (f) => {
      const { service } = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'b-http', f.otherStaff.id);

      const response = await call(f, f.manager, {
        method: 'GET', url: `/api/job-cards/${saleId}/delivery-continuity`,
      }, service);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        saleId,
        saleVersion: await saleVersion(f, saleId),
        chainStatus: 'VALID',
        current: {
          attemptNumber: 1, id: deliveryId, version: await cardVersion(f, deliveryId),
          status: 'NEW', scheduledAt: DELIVERY_AT,
        },
        previous: [],
        evidenceClass: 'NONE',
        reconciliationRequired: false,
        availableAction: 'NONE',
        blockedReason: 'FEATURE_DISABLED',
        confirmationRequired: false,
      });

      const denied = await call(f, f.otherStaff, {
        method: 'GET', url: `/api/job-cards/${saleId}/delivery-continuity`,
      }, service);
      expect(denied.statusCode).toBe(404);
      expect(denied.json()).toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
    });
  });
});
