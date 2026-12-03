import { describe, expect, it } from 'vitest';

import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import { InMemoryRealtimeEventBus } from '../src/modules/realtime/event-bus.js';
import { PostgresRealtimeEventRepository } from '../src/modules/realtime/repository.js';
import { RealtimeService } from '../src/modules/realtime/service.js';
import type {
  RealtimeEventEnvelope,
  RealtimeEventRecord,
  RealtimeViewer,
} from '../src/modules/realtime/types.js';
import { saleFixture, saleTime, standaloneSale, withSaleFixture } from './support/sale-harness.js';

/**
 * SALE-003.1B (P2-01, PostgreSQL): a linked delivery's event must wake the sale
 * page, and it must do so under current access at replay time.
 *
 * The stored event is unchanged except for one bare wake-up hint: it still
 * carries only the delivery card's own identity. The repository resolves
 * `delivery_source_sale_id` per viewer during replay, so an old event follows
 * the sale's current owner and a STAFF viewer who merely owns the sale gets a
 * sale-only rewrite without any delivery identity. The hint itself is never
 * presented to any client.
 *
 * 071 still allows one linked delivery per sale; these tests use the real
 * SALE-002 approval-with-delivery path and the real lifecycle commands.
 */

type Fixture = Awaited<ReturnType<typeof saleFixture>>;

const MINUTE = 60_000;
const at = (offsetMs: number) => new Date(Math.floor((Date.now() + offsetMs) / MINUTE) * MINUTE).toISOString();
// Inside the START tolerance so the attempt starts without an early-start grant.
const DELIVERY_AT = at(5 * MINUTE);

function windowedService(f: Fixture) {
  return new JobCardService(
    f.repository, () => saleTime,
    { publish: () => {} },
    { enabled: false }, { enabled: false }, { enabled: false, reminderLeadMinutes: 30 },
    {}, { enabled: true },
  );
}
type Service = ReturnType<typeof windowedService>;

/** The same service, but publishing to a live bus so connected streams react. */
function busService(f: Fixture, bus: InMemoryRealtimeEventBus) {
  return new JobCardService(
    f.repository, () => saleTime, bus,
    { enabled: false }, { enabled: false }, { enabled: false, reminderLeadMinutes: 30 },
    {}, { enabled: true },
  );
}

function viewerOf(actor: JobCardActor): RealtimeViewer {
  return { organizationId: actor.organizationId, userId: actor.id, role: actor.role };
}

/** A standalone sale, submitted, then approved into the one delivery 071 allows. */
async function approvedSaleWithDelivery(
  f: Fixture,
  service: Service,
  key: string,
  assignedTo: string,
) {
  const sale = await standaloneSale(f, { clientActionId: `${key}-standalone` });
  const submitted = await service.submitForApproval(f.staff, sale.jobCardId, {
    clientActionId: `${key}-submit`, expectedVersion: sale.version, note: 'Telefon siparişi.',
  });
  const approved = await service.approve(f.manager, sale.jobCardId, {
    clientActionId: `${key}-approve`,
    expectedVersion: submitted.version,
    note: 'Satış onaylandı.',
    delivery: {
      assignedTo,
      scheduledAt: DELIVERY_AT,
      items: [{ productId: f.products[0]!, quantity: 1 }],
    },
  }) as { deliveryJobCardId?: string };
  const deliveryId = approved.deliveryJobCardId;
  expect(typeof deliveryId).toBe('string');
  return { saleId: sale.jobCardId, deliveryId: deliveryId! };
}

async function cardVersion(f: Fixture, jobCardId: string): Promise<number> {
  return (await f.pool.query<{ version: number }>(
    'SELECT version FROM job_cards WHERE id = $1', [jobCardId],
  )).rows[0]!.version;
}

/** JSON view of a record whose ids are bigint. */
function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item));
}

/** Replays one bounded window and keeps only the events up to `ceiling`. */
async function replayUntil(
  events: PostgresRealtimeEventRepository,
  viewer: RealtimeViewer,
  cursor: bigint,
  ceiling: bigint,
): Promise<RealtimeEventRecord[]> {
  const replay = await events.replayVisible(viewer, cursor, 100);
  return replay.filter((event) => event.id <= ceiling);
}

describe.skipIf(!process.env.TEST_DATABASE_URL)('SALE-003.1B delivery → sale replay (P2-01)', { timeout: 60_000 }, () => {
  it('gives management and the sale-owning delivery assignee the sale key', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      // The sale owner carries the delivery: one person, two current facts.
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-owner', f.staff.id);
      await service.acceptAssignment(f.staff, deliveryId, {
        clientActionId: 'rt-owner-accept', expectedVersion: await cardVersion(f, deliveryId),
      });

      const events = new PostgresRealtimeEventRepository(f.pool);
      const manager = viewerOf(f.manager);
      const owner = viewerOf(f.staff);
      const managerCursor = await events.visibleHighWater(manager);
      const ownerCursor = await events.visibleHighWater(owner);

      await service.start(f.staff, deliveryId, {
        clientActionId: 'rt-owner-start', expectedVersion: await cardVersion(f, deliveryId),
      });

      for (const [label, viewer, cursor] of [
        ['manager', manager, managerCursor], ['sale owner', owner, ownerCursor],
      ] as const) {
        const replay = await events.replayVisible(viewer, cursor, 100);
        expect(replay, label).toHaveLength(1);
        expect(replay[0]!.entityId, label).toBe(deliveryId);
        expect(replay[0]!.type, label).toBe('job.started');
        expect(replay[0]!.resourceKeys, label).toEqual(expect.arrayContaining([
          'job-detail:' + deliveryId, 'job-detail:' + saleId,
        ]));
        expect(await events.visibleHighWater(viewer), label).toBe(replay[0]!.id);
      }
    });
  });

  it('rewrites the event to a sale-only signal for the sale owner who does not carry the delivery', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-split', f.otherStaff.id);
      await service.acceptAssignment(f.otherStaff, deliveryId, {
        clientActionId: 'rt-split-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      const unrelated = await f.user('STAFF');

      const events = new PostgresRealtimeEventRepository(f.pool);
      const saleOwner = viewerOf(f.staff);
      const assignee = viewerOf(f.otherStaff);
      const cursors = new Map<string, bigint>();
      for (const viewer of [saleOwner, assignee, viewerOf(f.manager), viewerOf(unrelated)]) {
        cursors.set(viewer.userId, await events.visibleHighWater(viewer));
      }

      await service.start(f.otherStaff, deliveryId, {
        clientActionId: 'rt-split-start', expectedVersion: await cardVersion(f, deliveryId),
      });

      // The sale owner is not the delivery assignee: one sale-only wake-up.
      const ownerReplay = await events.replayVisible(saleOwner, cursors.get(f.staff.id)!, 100);
      expect(ownerReplay).toHaveLength(1);
      const ownerEvent = ownerReplay[0]!;
      expect(ownerEvent.type).toBe('job.updated');
      expect(ownerEvent.entityType).toBe('job-card');
      expect(ownerEvent.entityId).toBe(saleId);
      expect(ownerEvent.actorUserId).toBeNull();
      expect(ownerEvent.resourceKeys).toEqual(['job-detail:' + saleId]);
      expect(ownerEvent.audience.userIds).toEqual([f.staff.id]);
      // No delivery identity of any kind reaches this viewer.
      const ownerJson = serialize(ownerEvent);
      expect(ownerJson).not.toContain(deliveryId);
      expect(ownerJson).not.toContain(f.otherStaff.id);
      expect(await events.visibleHighWater(saleOwner)).toBe(ownerEvent.id);

      // The delivery assignee does not own the sale: the join yields nothing.
      const assigneeReplay = await events.replayVisible(assignee, cursors.get(f.otherStaff.id)!, 100);
      expect(assigneeReplay).toHaveLength(1);
      expect(assigneeReplay[0]!.entityId).toBe(deliveryId);
      expect(assigneeReplay[0]!.resourceKeys).toContain('job-detail:' + deliveryId);
      expect(assigneeReplay[0]!.resourceKeys).not.toContain('job-detail:' + saleId);
      expect(serialize(assigneeReplay)).not.toContain(saleId);
      expect(await events.visibleHighWater(assignee)).toBe(assigneeReplay[0]!.id);

      // Management sees the delivery event with both keys.
      const managerReplay = await events.replayVisible(viewerOf(f.manager), cursors.get(f.manager.id)!, 100);
      expect(managerReplay).toHaveLength(1);
      expect(managerReplay[0]!.resourceKeys).toEqual(expect.arrayContaining([
        'job-detail:' + deliveryId, 'job-detail:' + saleId,
      ]));
      expect(await events.visibleHighWater(viewerOf(f.manager))).toBe(managerReplay[0]!.id);

      // An unrelated staff member sees nothing and their high water stays put.
      const unrelatedViewer = viewerOf(unrelated);
      expect(await events.replayVisible(unrelatedViewer, cursors.get(unrelated.id)!, 100)).toEqual([]);
      expect(await events.visibleHighWater(unrelatedViewer)).toBe(cursors.get(unrelated.id)!);
    });
  });

  it('re-scopes an old delivery event to the current sale owner after reassignment', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-move', f.otherStaff.id);
      await service.acceptAssignment(f.otherStaff, deliveryId, {
        clientActionId: 'rt-move-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      const newOwner = await f.user('STAFF');
      await f.pool.query(
        'INSERT INTO staff_profiles (organization_id,user_id,manager_user_id) VALUES ($1,$2,$3)',
        [f.organizationId, newOwner.id, f.manager.id],
      );

      const events = new PostgresRealtimeEventRepository(f.pool);
      const oldOwner = viewerOf(f.staff);
      const nextOwner = viewerOf(newOwner);
      const oldCursor = await events.visibleHighWater(oldOwner);
      // The new owner can see nothing yet, so a start marker visible to
      // management bounds the window without dragging in older history.
      const startCursor = await events.visibleHighWater(viewerOf(f.manager));

      await service.start(f.otherStaff, deliveryId, {
        clientActionId: 'rt-move-start', expectedVersion: await cardVersion(f, deliveryId),
      });
      const deliveryEvent = (await events.replayVisible(oldOwner, oldCursor, 100))[0]!;
      expect(deliveryEvent.entityId).toBe(saleId);

      // Reassignment is a current-access fact; the replay predicate reads it,
      // not the stored event, so the same event changes hands. The column is
      // written directly so this suite stays about replay scoping and not the
      // assignment-offer workflow.
      const reassigned = (await f.pool.query<{ version: number }>(
        'UPDATE job_cards SET assigned_to=$2, version=version+1 WHERE id=$1 RETURNING version',
        [saleId, newOwner.id],
      )).rows[0]!;
      expect(reassigned.version).toBeGreaterThan(1);

      const ceiling = deliveryEvent.id;
      expect(await replayUntil(events, oldOwner, oldCursor, ceiling)).toEqual([]);

      const newOwnerReplay = await replayUntil(events, nextOwner, startCursor, ceiling);
      expect(newOwnerReplay).toHaveLength(1);
      expect(newOwnerReplay[0]!.entityId).toBe(saleId);
      expect(newOwnerReplay[0]!.resourceKeys).toEqual(['job-detail:' + saleId]);
      expect(serialize(newOwnerReplay)).not.toContain(deliveryId);

      // High water and replay agree for every viewer: a full replay ends on
      // exactly the high-water id. Losing the sale drops the old owner's high
      // water below the cursor it had while it still owned the sale.
      for (const viewer of [oldOwner, nextOwner, viewerOf(f.manager), viewerOf(f.otherStaff)]) {
        const full = await events.replayVisible(viewer, 0n, 100);
        expect(await events.visibleHighWater(viewer)).toBe(full.at(-1)?.id ?? 0n);
      }
    });
  });

  it('stores the wake-up hint on a linked delivery and never presents it', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-hint', f.otherStaff.id);
      await service.acceptAssignment(f.otherStaff, deliveryId, {
        clientActionId: 'rt-hint-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      await service.start(f.otherStaff, deliveryId, {
        clientActionId: 'rt-hint-start', expectedVersion: await cardVersion(f, deliveryId),
      });

      const stored = (await f.pool.query<{ resource_keys: string[] }>(
        `SELECT resource_keys FROM realtime_events
          WHERE entity_id = $1 AND event_type = 'job.started'
          ORDER BY id DESC LIMIT 1`,
        [deliveryId],
      )).rows[0]!;
      expect(stored.resource_keys).toContain('sale-delivery-context');

      const events = new PostgresRealtimeEventRepository(f.pool);
      const managerReplay = await events.replayVisible(viewerOf(f.manager), 0n, 100);
      // The START event, not the delivery's JOB_CREATED event (where the sale
      // owner is in the stored audience on purpose).
      const managerEvent = managerReplay.filter((event) => event.entityId === deliveryId).at(-1)!;
      expect(managerEvent.type).toBe('job.started');
      expect(managerEvent.resourceKeys).toContain('job-detail:' + saleId);
      expect(managerEvent.resourceKeys).not.toContain('sale-delivery-context');

      // The sale owner's rewrite is the strongest form of the same rule: the
      // only key that leaves the repository is the sale's own.
      const ownerReplay = await events.replayVisible(viewerOf(f.staff), 0n, 100);
      const ownerEvent = ownerReplay.find((event) => event.id === managerEvent.id)!;
      expect(ownerEvent.entityId).toBe(saleId);
      expect(ownerEvent.resourceKeys).toEqual(['job-detail:' + saleId]);
      expect(serialize([managerEvent, ownerEvent])).not.toContain('sale-delivery-context');
    });
  });

  it('does not store the hint on an unlinked delivery', async () => {
    await withSaleFixture(async (f) => {
      const delivery = await f.service.createProductDelivery(f.manager, {
        clientActionId: 'rt-unlinked-create',
        type: 'PRODUCT_DELIVERY',
        title: 'Bağlantısız teslim',
        description: null,
        customerId: f.customerId,
        contactId: null,
        assignedTo: f.otherStaff.id,
        priority: 'normal',
        dueDate: null,
        scheduledAt: DELIVERY_AT,
        scheduledEndsAt: at(35 * MINUTE),
        overrideReason: null,
        deliveryPurpose: 'SALE',
        deliveryNote: null,
        items: [{ productId: f.products[0]!, quantity: 1 }],
      });

      const link = (await f.pool.query<{ delivery_source_sale_id: string | null }>(
        'SELECT delivery_source_sale_id FROM job_cards WHERE id = $1', [delivery.jobCardId],
      )).rows[0]!;
      expect(link.delivery_source_sale_id).toBeNull();

      const created = (await f.pool.query<{ resource_keys: string[] }>(
        `SELECT resource_keys FROM realtime_events
          WHERE entity_id = $1 AND event_type = 'job.created'
          ORDER BY id ASC LIMIT 1`,
        [delivery.jobCardId],
      )).rows[0]!;
      expect(created.resource_keys).not.toContain('sale-delivery-context');
      expect(created.resource_keys).toContain('job-detail:' + delivery.jobCardId);
    });
  });

  it('wakes a connected sale owner live, without a reconnect', async () => {
    await withSaleFixture(async (f) => {
      const setup = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, setup, 'rt-live', f.otherStaff.id);
      await setup.acceptAssignment(f.otherStaff, deliveryId, {
        clientActionId: 'rt-live-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      const unrelated = await f.user('STAFF');

      const bus = new InMemoryRealtimeEventBus();
      const jobs = busService(f, bus);
      const realtime = new RealtimeService(new PostgresRealtimeEventRepository(f.pool), bus);
      const ownerSent: RealtimeEventEnvelope[] = [];
      const unrelatedSent: RealtimeEventEnvelope[] = [];
      const ownerStream = await realtime.open(viewerOf(f.staff), null,
        { send: async (value) => { ownerSent.push(value); } });
      const unrelatedStream = await realtime.open(viewerOf(unrelated), null,
        { send: async (value) => { unrelatedSent.push(value); } });
      try {
        // Drop the initial sync.required envelope; only live signals remain.
        ownerSent.length = 0;
        unrelatedSent.length = 0;
        const before = (await f.pool.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM realtime_events',
        )).rows[0]!.count;

        await jobs.start(f.otherStaff, deliveryId, {
          clientActionId: 'rt-live-start', expectedVersion: await cardVersion(f, deliveryId),
        });

        await expect.poll(() => ownerSent.length).toBe(1);
        const [live] = ownerSent as [Extract<RealtimeEventEnvelope, { type: 'job.updated' }>];
        expect(live.type).toBe('job.updated');
        expect(live.entity).toEqual({ type: 'job-card', id: saleId });
        expect(live.resourceKeys).toEqual(['job-detail:' + saleId]);
        expect(JSON.stringify(live)).not.toContain(deliveryId);
        expect(JSON.stringify(live)).not.toContain('sale-delivery-context');

        // The probe is a read: one durable event, not two.
        expect((await f.pool.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM realtime_events',
        )).rows[0]!.count).toBe(before + 1);

        // The unrelated stream sees the same hint but the probe finds nothing.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(unrelatedSent).toEqual([]);
      } finally {
        ownerStream.close();
        unrelatedStream.close();
      }
    });
  });
});
