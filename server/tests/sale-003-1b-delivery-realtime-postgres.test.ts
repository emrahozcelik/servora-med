import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { canonicalScheduledEnd } from '../src/modules/job-cards/job-card-duration.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';
import { PostgresStaffOffboardingService } from '../src/modules/people/offboarding.js';
import { InMemoryRealtimeEventBus } from '../src/modules/realtime/event-bus.js';
import {
  PostgresRealtimeEventRepository,
  PostgresRealtimeEventTransaction,
} from '../src/modules/realtime/repository.js';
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
// Derived from DELIVERY_AT, never from a second clock read: a minute boundary
// between the two reads made the end non-canonical on slower runners.
const DELIVERY_ENDS_AT = canonicalScheduledEnd('PRODUCT_DELIVERY', DELIVERY_AT)!;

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
        scheduledEndsAt: DELIVERY_ENDS_AT,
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

  it('rewrites the delivery JOB_CREATED event for a sale owner who does not carry it', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-created', f.otherStaff.id);

      // The stored event really does name the sale owner (SALE-002 §5.5), so
      // this test proves the replay rewrite, not a missing audience entry.
      const stored = (await f.pool.query<{ id: string; audience_user_ids: string[]; resource_keys: string[] }>(
        `SELECT id, audience_user_ids, resource_keys FROM realtime_events
          WHERE entity_id=$1 AND event_type='job.created' ORDER BY id ASC LIMIT 1`,
        [deliveryId],
      )).rows[0]!;
      expect(stored.audience_user_ids).toContain(f.staff.id);
      expect(stored.resource_keys).toContain('job-detail:' + deliveryId);
      const createdId = BigInt(stored.id);

      const events = new PostgresRealtimeEventRepository(f.pool);
      const cursor = createdId - 1n;

      // The sale owner is in the stored audience and still sees only the sale.
      const ownerEvent = (await events.replayVisible(viewerOf(f.staff), cursor, 100))
        .find((event) => event.id === createdId)!;
      expect(ownerEvent.type).toBe('job.updated');
      expect(ownerEvent.entityType).toBe('job-card');
      expect(ownerEvent.entityId).toBe(saleId);
      expect(ownerEvent.actorUserId).toBeNull();
      expect(ownerEvent.resourceKeys).toEqual(['job-detail:' + saleId]);
      expect(ownerEvent.audience.userIds).toEqual([f.staff.id]);
      const ownerJson = serialize(ownerEvent);
      expect(ownerJson).not.toContain(deliveryId);
      expect(ownerJson).not.toContain(f.otherStaff.id);
      expect(ownerJson).not.toContain('sale-delivery-context');

      // Management keeps the full delivery event plus the sale key.
      const managerEvent = (await events.replayVisible(viewerOf(f.manager), cursor, 100))
        .find((event) => event.id === createdId)!;
      expect(managerEvent.type).toBe('job.created');
      expect(managerEvent.entityId).toBe(deliveryId);
      expect(managerEvent.resourceKeys).toEqual(expect.arrayContaining([
        'job-detail:' + deliveryId, 'job-detail:' + saleId,
      ]));

      // The delivery assignee keeps the delivery event and never learns the sale.
      const assigneeEvent = (await events.replayVisible(viewerOf(f.otherStaff), cursor, 100))
        .find((event) => event.id === createdId)!;
      expect(assigneeEvent.entityId).toBe(deliveryId);
      expect(assigneeEvent.type).toBe('job.created');
      expect(assigneeEvent.resourceKeys).toContain('job-detail:' + deliveryId);
      expect(assigneeEvent.resourceKeys).not.toContain('job-detail:' + saleId);
      expect(serialize(assigneeEvent)).not.toContain(saleId);

      // No in-app notification or web push row names the delivery for the sale
      // owner: JOB_CREATED drafts address the assignee only.
      expect((await f.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM in_app_notifications
          WHERE recipient_user_id=$1 AND entity_id=$2`, [f.staff.id, deliveryId],
      )).rows[0]!.count).toBe(0);
      expect((await f.pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM in_app_notifications
          WHERE recipient_user_id=$1 AND entity_id=$2`, [f.otherStaff.id, deliveryId],
      )).rows[0]!.count).toBe(1);
    });
  });

  it('keeps the full handover event for a sale owner who was the delivery assignee', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      // The sale owner carries the delivery, then management hands it to another
      // staff member: the sale owner is the before-assignee of that handover.
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-handover', f.staff.id);
      const accepted = await service.acceptAssignment(f.staff, deliveryId, {
        clientActionId: 'rt-handover-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      expect(accepted.status).toBe('ACCEPTED');
      await service.patch(f.manager, deliveryId, {
        expectedVersion: await cardVersion(f, deliveryId),
        assignedTo: f.otherStaff.id,
      });

      const handover = (await f.pool.query<{ id: string }>(
        `SELECT id FROM realtime_events
          WHERE entity_id=$1 AND event_type='job.assignment_changed' ORDER BY id DESC LIMIT 1`,
        [deliveryId],
      )).rows[0]!;
      const handoverId = BigInt(handover.id);

      const events = new PostgresRealtimeEventRepository(f.pool);
      const ownerEvent = (await events.replayVisible(viewerOf(f.staff), handoverId - 1n, 100))
        .find((event) => event.id === handoverId)!;
      // Handover participants keep the source assignment itself, so their
      // workspace keys refresh; they also get the sale they still own.
      expect(ownerEvent.type).toBe('job.assignment_changed');
      expect(ownerEvent.entityId).toBe(deliveryId);
      expect(ownerEvent.resourceKeys).toEqual(expect.arrayContaining([
        'job-detail:' + deliveryId, 'job-detail:' + saleId,
      ]));

      // The after-assignee also keeps the full event.
      const afterAssignee = (await events.replayVisible(viewerOf(f.otherStaff), handoverId - 1n, 100))
        .find((event) => event.id === handoverId)!;
      expect(afterAssignee.entityId).toBe(deliveryId);
      expect(afterAssignee.type).toBe('job.assignment_changed');
    });
  });

  it('stores the hint exactly once for a linked delivery and never for another card', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { deliveryId, saleId } = await approvedSaleWithDelivery(f, service, 'rt-once', f.otherStaff.id);

      const client = await f.pool.connect();
      try {
        const deliveryActivity = (await client.query<{ id: string }>(
          `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, client_action_id)
           VALUES ($1,$2,$3,'JOB_FIELDS_UPDATED',$4) RETURNING id`,
          [f.organizationId, deliveryId, f.manager.id, 'rt-once-delivery'],
        )).rows[0]!.id;
        const saleActivity = (await client.query<{ id: string }>(
          `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, client_action_id)
           VALUES ($1,$2,$3,'JOB_FIELDS_UPDATED',$4) RETURNING id`,
          [f.organizationId, saleId, f.manager.id, 'rt-once-sale'],
        )).rows[0]!.id;
        await client.query('BEGIN');
        const tx = new PostgresRealtimeEventTransaction(client);
        // A caller that repeats the hint must not store it twice.
        await tx.append({
          organizationId: f.organizationId,
          sourceActivityId: deliveryActivity,
          type: 'job.updated',
          entityType: 'job-card',
          entityId: deliveryId,
          actorUserId: f.manager.id,
          audience: { roles: ['ADMIN', 'MANAGER'], userIds: [f.otherStaff.id] },
          resourceKeys: ['jobs', 'job:' + deliveryId, 'sale-delivery-context', 'sale-delivery-context'],
          occurredAt: saleTime,
        });
        await tx.append({
          organizationId: f.organizationId,
          sourceActivityId: saleActivity,
          type: 'job.updated',
          entityType: 'job-card',
          entityId: saleId,
          actorUserId: f.manager.id,
          audience: { roles: ['ADMIN', 'MANAGER'], userIds: [f.staff.id] },
          resourceKeys: ['jobs', 'job:' + saleId],
          occurredAt: saleTime,
        });
        await client.query('COMMIT');
      } finally {
        client.release();
      }

      const deliveryKeys = (await f.pool.query<{ resource_keys: string[] }>(
        `SELECT resource_keys FROM realtime_events
          WHERE entity_id=$1 AND actor_user_id=$2 ORDER BY id DESC LIMIT 1`,
        [deliveryId, f.manager.id],
      )).rows[0]!.resource_keys;
      expect(deliveryKeys.filter((key) => key === 'sale-delivery-context'))
        .toEqual(['sale-delivery-context']);

      const saleKeys = (await f.pool.query<{ resource_keys: string[] }>(
        `SELECT resource_keys FROM realtime_events
          WHERE entity_id=$1 AND actor_user_id=$2 ORDER BY id DESC LIMIT 1`,
        [saleId, f.manager.id],
      )).rows[0]!.resource_keys;
      expect(saleKeys).not.toContain('sale-delivery-context');
      expect(saleKeys).toContain('job:' + saleId);
    });
  });

  it('wakes the sale owner live when offboarding transfers a linked delivery', async () => {
    await withSaleFixture(async (f) => {
      const service = windowedService(f);
      const { saleId, deliveryId } = await approvedSaleWithDelivery(f, service, 'rt-offboard', f.otherStaff.id);
      const accepted = await service.acceptAssignment(f.otherStaff, deliveryId, {
        clientActionId: 'rt-offboard-accept', expectedVersion: await cardVersion(f, deliveryId),
      });
      expect(accepted.status).toBe('ACCEPTED');
      const replacement = await f.user('STAFF');
      await f.pool.query(
        'INSERT INTO staff_profiles (organization_id,user_id,manager_user_id) VALUES ($1,$2,$3)',
        [f.organizationId, replacement.id, f.manager.id],
      );
      const unrelated = await f.user('STAFF');

      const bus = new InMemoryRealtimeEventBus();
      const realtime = new RealtimeService(new PostgresRealtimeEventRepository(f.pool), bus);
      const offboarding = new PostgresStaffOffboardingService(
        f.pool, undefined, () => new Date(), { enabled: false }, { enabled: false }, bus,
      );
      const ownerSent: RealtimeEventEnvelope[] = [];
      const unrelatedSent: RealtimeEventEnvelope[] = [];
      const ownerStream = await realtime.open(viewerOf(f.staff), null,
        { send: async (value) => { ownerSent.push(value); } });
      const unrelatedStream = await realtime.open(viewerOf(unrelated), null,
        { send: async (value) => { unrelatedSent.push(value); } });
      try {
        ownerSent.length = 0;
        unrelatedSent.length = 0;
        const plan = await offboarding.preview(f.admin, f.otherStaff.id);
        expect(plan.jobs.map((item) => item.id)).toContain(deliveryId);
        await offboarding.execute(f.admin, f.otherStaff.id, {
          clientActionId: randomUUID(),
          planHash: plan.planHash,
          reasonCode: 'ACCESS_ENDED',
          jobDecisions: plan.jobs.map((item) => ({
            jobCardId: item.id, replacementUserId: replacement.id,
          })),
          calendarDecisions: plan.calendar.map((item) => ({
            calendarEventId: item.id, replacementUserId: replacement.id,
          })),
          followUpDecisions: plan.followUps.map((item) => ({
            jobCardId: item.jobCardId, replacementUserId: replacement.id,
          })),
          customerDecisions: plan.customers.map((item) => ({
            customerId: item.id, action: 'REASSIGN' as const, replacementUserId: replacement.id,
          })),
          reminderDecisions: plan.reminders.map((item) => ({
            reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: replacement.id,
          })),
        });

        // Exactly one live sale-only wake-up, without a reconnect.
        await expect.poll(() => ownerSent.length).toBe(1);
        const [live] = ownerSent as [Extract<RealtimeEventEnvelope, { type: 'job.updated' }>];
        expect(live.type).toBe('job.updated');
        expect(live.entity).toEqual({ type: 'job-card', id: saleId });
        expect(live.resourceKeys).toEqual(['job-detail:' + saleId]);
        expect(JSON.stringify(live)).not.toContain(deliveryId);
        expect(JSON.stringify(live)).not.toContain('sale-delivery-context');

        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(unrelatedSent).toEqual([]);

        // The stored event carries the hidden hint exactly once and no client
        // payload ever exposes it.
        const stored = (await f.pool.query<{ resource_keys: string[]; audience_user_ids: string[] }>(
          `SELECT resource_keys, audience_user_ids FROM realtime_events
            WHERE entity_id=$1 AND event_type='job.assignment_changed' ORDER BY id DESC LIMIT 1`,
          [deliveryId],
        )).rows[0]!;
        expect(stored.resource_keys.filter((key) => key === 'sale-delivery-context'))
          .toEqual(['sale-delivery-context']);
        expect(stored.resource_keys).toContain('job:' + deliveryId);
        expect(stored.audience_user_ids).toEqual([replacement.id]);

        // Existing offboarding outcomes are unchanged.
        const transferred = (await f.pool.query<{ status: string; assigned_to: string }>(
          'SELECT status, assigned_to FROM job_cards WHERE id=$1', [deliveryId],
        )).rows[0]!;
        expect(transferred).toEqual({ status: 'NEW', assigned_to: replacement.id });
        expect((await f.pool.query<{ source: string }>(
          `SELECT source FROM job_card_assignment_history
            WHERE job_card_id=$1 ORDER BY changed_at DESC LIMIT 1`, [deliveryId],
        )).rows[0]!.source).toBe('OFFBOARDING');
      } finally {
        ownerStream.close();
        unrelatedStream.close();
      }
    });
  });

  it('stores no hint when offboarding transfers an unlinked delivery', async () => {
    await withSaleFixture(async (f) => {
      const target = await f.user('STAFF');
      await f.pool.query(
        'INSERT INTO staff_profiles (organization_id,user_id,manager_user_id) VALUES ($1,$2,$3)',
        [f.organizationId, target.id, f.manager.id],
      );
      const replacement = await f.user('STAFF');
      await f.pool.query(
        'INSERT INTO staff_profiles (organization_id,user_id,manager_user_id) VALUES ($1,$2,$3)',
        [f.organizationId, replacement.id, f.manager.id],
      );
      const delivery = await f.service.createProductDelivery(f.manager, {
        clientActionId: 'rt-unlinked-offboard-create',
        type: 'PRODUCT_DELIVERY',
        title: 'Bağlantısız teslim',
        description: null,
        customerId: f.customerId,
        contactId: null,
        assignedTo: target.id,
        priority: 'normal',
        dueDate: null,
        scheduledAt: DELIVERY_AT,
        scheduledEndsAt: DELIVERY_ENDS_AT,
        overrideReason: null,
        deliveryPurpose: 'SALE',
        deliveryNote: null,
        items: [{ productId: f.products[0]!, quantity: 1 }],
      });
      const offboarding = new PostgresStaffOffboardingService(f.pool, undefined, () => new Date());
      const plan = await offboarding.preview(f.admin, target.id);
      expect(plan.jobs.map((item) => item.id)).toContain(delivery.jobCardId);
      await offboarding.execute(f.admin, target.id, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'ACCESS_ENDED',
        jobDecisions: plan.jobs.map((item) => ({
          jobCardId: item.id, replacementUserId: replacement.id,
        })),
        calendarDecisions: plan.calendar.map((item) => ({
          calendarEventId: item.id, replacementUserId: replacement.id,
        })),
        followUpDecisions: plan.followUps.map((item) => ({
          jobCardId: item.jobCardId, replacementUserId: replacement.id,
        })),
        customerDecisions: plan.customers.map((item) => ({
          customerId: item.id, action: 'REASSIGN' as const, replacementUserId: replacement.id,
        })),
        reminderDecisions: plan.reminders.map((item) => ({
          reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: replacement.id,
        })),
      });

      const stored = (await f.pool.query<{ resource_keys: string[] }>(
        `SELECT resource_keys FROM realtime_events
          WHERE entity_id=$1 AND event_type='job.assignment_changed' ORDER BY id DESC LIMIT 1`,
        [delivery.jobCardId],
      )).rows[0]!;
      expect(stored.resource_keys).not.toContain('sale-delivery-context');
      expect((await f.pool.query<{ status: string }>(
        'SELECT status FROM job_cards WHERE id=$1', [delivery.jobCardId],
      )).rows[0]!.status).toBe('NEW');
    });
  });
});
