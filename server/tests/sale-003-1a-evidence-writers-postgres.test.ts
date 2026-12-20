import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { saleFixture, saleTime, withSaleFixture } from './support/sale-harness.js';

/**
 * SALE-003.1A §3 writers: the marker is written by the delivery item commands
 * and a successful delivery submission, and by nothing else. Owning design:
 * docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §3.
 */

type Fixture = Awaited<ReturnType<typeof saleFixture>>;

type EvidenceRow = {
  delivery_evidence: string | null;
  delivery_evidence_source: string | null;
  delivery_evidence_occurred_at: Date | null;
  delivery_evidence_recorded_at: Date | null;
  version: number;
};

async function evidence(f: Fixture, jobCardId: string): Promise<EvidenceRow> {
  return (await f.pool.query<EvidenceRow>(
    `SELECT delivery_evidence, delivery_evidence_source,
            delivery_evidence_occurred_at, delivery_evidence_recorded_at, version
       FROM job_cards WHERE id = $1`,
    [jobCardId],
  )).rows[0]!;
}

function marker(row: EvidenceRow): Omit<EvidenceRow, 'version'> {
  return {
    delivery_evidence: row.delivery_evidence,
    delivery_evidence_source: row.delivery_evidence_source,
    delivery_evidence_occurred_at: row.delivery_evidence_occurred_at,
    delivery_evidence_recorded_at: row.delivery_evidence_recorded_at,
  };
}

async function activityCount(f: Fixture, jobCardId: string): Promise<number> {
  return (await f.pool.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM job_card_activity_logs WHERE job_card_id = $1',
    [jobCardId],
  )).rows[0]!.n;
}

let deliverySlot = 0;

async function createStartedDelivery(f: Fixture) {
  // Distinct non-overlapping slots: the calendar availability check refuses two
  // deliveries for the same assignee at the same instant.
  const slot = deliverySlot++;
  const start = new Date(Date.UTC(2026, 9, 15, 9, 0, 0) + slot * 60 * 60 * 1000);
  const created = await f.service.create(f.staff, {
    clientActionId: `delivery-create-${slot}`,
    type: 'PRODUCT_DELIVERY',
    title: 'SALE-003.1A teslim',
    description: null,
    customerId: f.customerId,
    contactId: null,
    assignedTo: f.staff.id,
    priority: 'normal',
    dueDate: null,
    scheduledAt: start.toISOString(),
    scheduledEndsAt: new Date(start.valueOf() + 30 * 60 * 1000).toISOString(),
  });
  const started = await f.service.start(f.staff, created.id, {
    clientActionId: `delivery-start-${Math.random()}`,
    expectedVersion: created.version,
  });
  return { created, started };
}

async function createUnlinkedProductDelivery(f: Fixture) {
  // Same non-overlapping-slot rule as createStartedDelivery, but through the
  // dedicated createProductDelivery path: this card has no source sale.
  const slot = deliverySlot++;
  const start = new Date(Date.UTC(2026, 9, 15, 9, 0, 0) + slot * 60 * 60 * 1000);
  const created = await f.service.createProductDelivery(f.staff, {
    clientActionId: `delivery-product-create-${slot}`,
    type: 'PRODUCT_DELIVERY',
    title: 'SALE-003.1A bağımsız teslim',
    description: null,
    customerId: f.customerId,
    contactId: null,
    assignedTo: f.staff.id,
    priority: 'normal',
    dueDate: null,
    scheduledAt: start.toISOString(),
    scheduledEndsAt: new Date(start.valueOf() + 30 * 60 * 1000).toISOString(),
    overrideReason: null,
    deliveryPurpose: 'SALE',
    deliveryNote: null,
    items: [{ productId: f.products[0]!, quantity: 1 }],
  });
  const started = await f.service.start(f.staff, created.jobCardId, {
    clientActionId: `delivery-product-start-${slot}`,
    expectedVersion: created.version,
  });
  return { created, started };
}

async function addPlannedItem(f: Fixture, jobCardId: string, version: number) {
  return f.service.addDeliveryItem(f.staff, jobCardId, {
    clientActionId: `delivery-item-${Math.random()}`,
    expectedVersion: version,
    productId: f.products[0]!,
    deliveryPurpose: 'SALE',
    deliveredAt: null,
    quantity: 1,
  });
}

describe.skipIf(!process.env.TEST_DATABASE_URL)('SALE-003.1A delivery evidence writers', () => {
  it('writes ITEM_DELIVERED from addDeliveryItem and never bumps the version or adds activity', async () => {
    await withSaleFixture(async (f) => {
      const { started } = await createStartedDelivery(f);
      const before = await activityCount(f, started.id);

      const added = await f.service.addDeliveryItem(f.staff, started.id, {
        clientActionId: 'sale003a-add-delivered',
        expectedVersion: started.version,
        productId: f.products[0]!,
        deliveryPurpose: 'SALE',
        deliveredAt: '2026-10-14T09:05:00.000Z',
        quantity: 2,
      });

      const row = await evidence(f, started.id);
      expect(row).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'ITEM_DELIVERED',
        version: added.jobCardVersion,
      });
      expect(row.delivery_evidence_occurred_at).toEqual(saleTime);
      expect(row.delivery_evidence_recorded_at).toEqual(saleTime);
      expect(await activityCount(f, started.id)).toBe(before + 1);
      expect((await f.pool.query<{ event_type: string }>(
        'SELECT event_type FROM job_card_activity_logs WHERE job_card_id = $1 ORDER BY created_at',
        [started.id],
      )).rows.at(-1)!.event_type).toBe('DELIVERY_ITEM_ADDED');
    });
  });

  it('writes ITEM_DELIVERED on an unlinked PRODUCT_DELIVERY created by createProductDelivery', async () => {
    await withSaleFixture(async (f) => {
      // Not every delivery comes from a sale: the normal createProductDelivery
      // path leaves delivery_source_sale_id NULL and must still write the
      // marker when a delivered item is added.
      const { created, started } = await createUnlinkedProductDelivery(f);
      const link = (await f.pool.query<{ delivery_source_sale_id: string | null }>(
        'SELECT delivery_source_sale_id FROM job_cards WHERE id = $1', [created.jobCardId],
      )).rows[0]!;
      expect(link.delivery_source_sale_id).toBeNull();
      expect((await evidence(f, created.jobCardId)).delivery_evidence).toBeNull();

      const added = await f.service.addDeliveryItem(f.staff, created.jobCardId, {
        clientActionId: 'sale003a-unlinked-add',
        expectedVersion: started.version,
        productId: f.products[1]!,
        deliveryPurpose: 'SALE',
        deliveredAt: '2026-10-14T09:11:00.000Z',
        quantity: 1,
      });

      expect(await evidence(f, created.jobCardId)).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'ITEM_DELIVERED',
        delivery_evidence_occurred_at: saleTime,
        delivery_evidence_recorded_at: saleTime,
        version: added.jobCardVersion,
      });
    });
  });

  it('writes ITEM_DELIVERED from patchDeliveryItem, including an item that was planned first', async () => {
    await withSaleFixture(async (f) => {
      const { started } = await createStartedDelivery(f);
      const added = await addPlannedItem(f, started.id, started.version);
      expect((await evidence(f, started.id)).delivery_evidence).toBeNull();
      const before = await activityCount(f, started.id);

      const patched = await f.service.patchDeliveryItem(f.staff, started.id, added.item.id, {
        expectedVersion: added.jobCardVersion,
        deliveredAt: '2026-10-14T09:06:00.000Z',
      });

      expect(await evidence(f, started.id)).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'ITEM_DELIVERED',
        delivery_evidence_occurred_at: saleTime,
        delivery_evidence_recorded_at: saleTime,
        version: patched.jobCardVersion,
      });
      expect(await activityCount(f, started.id)).toBe(before + 1);
    });
  });

  it('writes SUBMITTED on a successful delivery submission and keeps the source event time', async () => {
    await withSaleFixture(async (f) => {
      const { started } = await createStartedDelivery(f);
      const added = await addPlannedItem(f, started.id, started.version);
      // Simulate a pre-A or rollback-window item: a delivered row exists but
      // no ITEM_DELIVERED marker was written. Submission is then the first
      // writer that observes the declaration.
      await f.pool.query(
        'UPDATE job_card_delivery_items SET delivered_at = $2 WHERE id = $1',
        [added.item.id, '2026-10-14T09:07:00.000Z'],
      );
      expect((await evidence(f, started.id)).delivery_evidence).toBeNull();

      const submitted = await f.service.submitForApproval(f.staff, started.id, {
        clientActionId: 'sale003a-submit-delivery',
        expectedVersion: added.jobCardVersion,
        note: 'Teslim tamamlandı.',
      });

      const row = await evidence(f, started.id);
      expect(row).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'SUBMITTED',
        version: submitted.version,
      });
      // The same durable transition instant the submission itself recorded,
      // not the run time of this assertion.
      const submittedAt = (await f.pool.query<{ staff_completed_at: Date }>(
        'SELECT staff_completed_at FROM job_cards WHERE id = $1', [started.id],
      )).rows[0]!.staff_completed_at;
      expect(row.delivery_evidence_occurred_at).toEqual(submittedAt);
      expect(row.delivery_evidence_recorded_at).toEqual(submittedAt);
    });
  });

  it('keeps an ITEM_DELIVERED marker when the same card is submitted afterwards', async () => {
    await withSaleFixture(async (f) => {
      const { started } = await createStartedDelivery(f);
      const added = await f.service.addDeliveryItem(f.staff, started.id, {
        clientActionId: 'sale003a-add-then-submit',
        expectedVersion: started.version,
        productId: f.products[0]!,
        deliveryPurpose: 'SALE',
        deliveredAt: '2026-10-14T09:08:00.000Z',
        quantity: 1,
      });
      expect((await evidence(f, started.id)).delivery_evidence_source).toBe('ITEM_DELIVERED');

      await f.service.submitForApproval(f.staff, started.id, {
        clientActionId: 'sale003a-submit-after-item',
        expectedVersion: added.jobCardVersion,
        note: 'Teslim tamamlandı.',
      });

      expect(await evidence(f, started.id)).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'ITEM_DELIVERED',
        delivery_evidence_occurred_at: saleTime,
      });
    });
  });

  it('does not touch the marker on withdraw, revision, resume, cancel, invalidate or remove', async () => {
    await withSaleFixture(async (f) => {
      // withdraw -> resubmit -> revision -> resume keeps the first marker.
      const { started } = await createStartedDelivery(f);
      const added = await f.service.addDeliveryItem(f.staff, started.id, {
        clientActionId: 'sale003a-withdraw-add',
        expectedVersion: started.version,
        productId: f.products[0]!,
        deliveryPurpose: 'SALE',
        deliveredAt: '2026-10-14T09:09:00.000Z',
        quantity: 1,
      });
      const submitted = await f.service.submitForApproval(f.staff, started.id, {
        clientActionId: 'sale003a-withdraw-submit',
        expectedVersion: added.jobCardVersion,
        note: 'Teslim tamamlandı.',
      });
      const first = marker(await evidence(f, started.id));
      expect(first.delivery_evidence_source).toBe('ITEM_DELIVERED');

      const withdrawn = await f.service.withdrawFromApproval(f.staff, started.id, {
        clientActionId: 'sale003a-withdraw',
        expectedVersion: submitted.version,
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);

      const resubmitted = await f.service.submitForApproval(f.staff, started.id, {
        clientActionId: 'sale003a-resubmit',
        expectedVersion: withdrawn.version,
        note: 'Teslim tamamlandı.',
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);

      const revised = await f.service.requestRevision(f.manager, started.id, {
        clientActionId: 'sale003a-revision',
        expectedVersion: resubmitted.version,
        revisionReason: 'Teslim notunu düzeltin.',
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);

      const resumed = await f.service.resume(f.staff, started.id, {
        clientActionId: 'sale003a-resume',
        expectedVersion: revised.version,
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);
      expect(resumed.status).toBe('IN_PROGRESS');

      const cancelled = await f.service.cancel(f.staff, started.id, {
        clientActionId: 'sale003a-cancel',
        expectedVersion: resumed.version,
        cancelReason: 'Müşteri vazgeçti.',
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);

      const invalidated = await f.service.invalidate(f.admin, started.id, {
        clientActionId: 'sale003a-invalidate',
        expectedVersion: cancelled.version,
        reasonCode: 'CREATED_BY_MISTAKE',
        note: null,
      });
      expect(marker(await evidence(f, started.id))).toEqual(first);

      // A separately started card stays unmarked when its only item is removed.
      const other = await createStartedDelivery(f);
      const planned = await addPlannedItem(f, other.started.id, other.started.version);
      await f.service.removeDeliveryItem(f.staff, other.started.id, planned.item.id, {
        expectedVersion: planned.jobCardVersion,
      });
      expect(await evidence(f, other.started.id)).toMatchObject({
        delivery_evidence: null,
        delivery_evidence_source: null,
        delivery_evidence_occurred_at: null,
        delivery_evidence_recorded_at: null,
      });
    });
  });

  it('makes a second marker write a no-op through the single repository write point', async () => {
    await withSaleFixture(async (f) => {
      const { started } = await createStartedDelivery(f);
      const added = await f.service.addDeliveryItem(f.staff, started.id, {
        clientActionId: 'sale003a-write-once-add',
        expectedVersion: started.version,
        productId: f.products[0]!,
        deliveryPurpose: 'SALE',
        deliveredAt: '2026-10-14T09:10:00.000Z',
        quantity: 1,
      });
      const beforeRow = await evidence(f, started.id);
      const first = marker(beforeRow);

      const written = await f.repository.executeTransaction((tx) => tx.markDeliveryEvidence({
        organizationId: f.organizationId,
        jobCardId: started.id,
        evidence: 'UNVERIFIABLE',
        source: 'LEGACY_UNVERIFIABLE',
        occurredAt: null,
        recordedAt: new Date('2026-12-01T00:00:00.000Z'),
      }));

      expect(written).toBe(false);
      expect(marker(await evidence(f, started.id))).toEqual(first);
      expect(beforeRow.version).toBe(added.jobCardVersion);
    });
  });
});

describe('SALE-003.1A single write point', () => {
  it('keeps every delivery_evidence column write inside repository.ts', () => {
    const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));
    const offenders: string[] = [];
    const files: string[] = [];
    const walk = (directory: string) => {
      for (const entry of readdirSync(directory)) {
        const absolute = path.join(directory, entry);
        if (statSync(absolute).isDirectory()) {
          walk(absolute);
          continue;
        }
        if (absolute.endsWith('.ts')) files.push(absolute);
      }
    };
    walk(sourceRoot);

    for (const file of files) {
      const body = readFileSync(file, 'utf8');
      if (!body.includes('delivery_evidence')) continue;
      if (path.relative(sourceRoot, file) !== 'modules/job-cards/repository.ts') {
        offenders.push(path.relative(sourceRoot, file));
      }
    }
    expect(offenders).toEqual([]);

    const repository = readFileSync(
      fileURLToPath(new URL('../src/modules/job-cards/repository.ts', import.meta.url)),
      'utf8',
    );
    expect(repository.match(/SET delivery_evidence =/g)).toHaveLength(1);
    expect(repository).toContain('AND delivery_evidence IS NULL');
    expect(repository).not.toMatch(/SET version\\s*=\\s*version\\s*\\+\\s*1[\\s\\S]{0,400}delivery_evidence/);
  });
});
