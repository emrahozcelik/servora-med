import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { withIntentSchema } from './support/lifecycle-intent-harness.js';

/**
 * SALE-003.1A §2.3 re-runnable legacy verification job.
 * Owning design: docs/backlog/2026-12-02-flow-c-sale-003/
 *   SALE-003.1-uygulama-mimarisi.md §2.3 and §9.
 *
 * The job is a real CLI (`dist/db/verify-sale-delivery-evidence.js`). Each
 * test runs it against an isolated schema so `--apply` is exercised through the
 * same entry point operations will run.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const verifyDist = fileURLToPath(new URL('../dist/db/verify-sale-delivery-evidence.js', import.meta.url));

type Summary = {
  mode: 'dry-run' | 'apply';
  inspected: number;
  alreadyMarked: number;
  consistent: number;
  conflicts: number;
  strengthened: number;
  pending: number;
  derived: number;
  unverifiable: number;
  untouched: number;
  preflightErrors: number;
  chainErrors: number;
  activationReady: boolean;
  ranAt: string;
  releaseSha: string;
};

type Run = { exitCode: number; stdout: string; stderr: string; summary: Summary | null };

function schemaUrl(schema: string): string {
  const url = new URL(databaseUrl!);
  url.searchParams.set('options', `-c search_path=${schema},public`);
  return url.toString();
}

function runVerify(schema: string, args: string[] = []): Run {
  try {
    const stdout = execFileSync(process.execPath, [verifyDist, ...args], {
      env: {
        ...process.env,
        DATABASE_URL: schemaUrl(schema),
        SERVORA_RELEASE_SHA: 'sale003a-test-sha',
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });
    return { exitCode: 0, stdout, stderr: '', summary: JSON.parse(stdout) as Summary };
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string; message?: string };
    const stdout = err.stdout ?? '';
    return {
      exitCode: err.status ?? 1,
      stdout,
      stderr: err.stderr ?? String(err.message ?? ''),
      summary: stdout.trim().startsWith('{') ? (JSON.parse(stdout) as Summary) : null,
    };
  }
}

async function seedOrganization(pool: Pool) {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [`SALE-003.1A verify ${randomUUID()}`],
  )).rows[0]!.id;
  const userId = (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, 'Verify Staff', $2, 'test-hash', 'STAFF') RETURNING id`,
    [organizationId, `${randomUUID()}@test.local`],
  )).rows[0]!.id;
  const customerId = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, 'Verify Klinik', 'clinic', 'active') RETURNING id`,
    [organizationId],
  )).rows[0]!.id;
  const productId = (await pool.query<{ id: string }>(
    `INSERT INTO products (organization_id, name, sku) VALUES ($1, 'Verify product', $2) RETURNING id`,
    [organizationId, `SKU-${randomUUID()}`],
  )).rows[0]!.id;
  return { organizationId, userId, customerId, productId };
}

type Seed = Awaited<ReturnType<typeof seedOrganization>>;

async function insertSale(pool: Pool, seed: Seed): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by, customer_id)
     VALUES ($1, 'SALE', 'NEW', 'Legacy sale', $2, $2, $3) RETURNING id`,
    [seed.organizationId, seed.userId, seed.customerId],
  )).rows[0]!.id;
}

async function insertDelivery(
  pool: Pool,
  seed: Seed,
  input: {
    saleId: string;
    status?: string;
    startedAt?: Date | null;
    staffCompletedAt?: Date | null;
    predecessorId?: string | null;
    evidence?: {
      evidence: 'DECLARED' | 'UNVERIFIABLE';
      source: 'ITEM_DELIVERED' | 'SUBMITTED' | 'LEGACY_DERIVED' | 'LEGACY_UNVERIFIABLE';
      occurredAt?: Date | null;
      recordedAt?: Date;
    };
  },
): Promise<string> {
  const status = input.status ?? 'IN_PROGRESS';
  const staffCompleted = input.staffCompletedAt ?? null;
  const needsStaffCompletion = status === 'WAITING_APPROVAL'
    || status === 'REVISION_REQUESTED' || status === 'COMPLETED';
  const needsManagerApproval = status === 'COMPLETED';
  const needsRevision = status === 'REVISION_REQUESTED';
  const needsInvalidation = status === 'INVALIDATED';
  const startedAt = input.startedAt ?? (status === 'NEW' || status === 'INVALIDATED' ? null : new Date());
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        delivery_source_sale_id, delivery_predecessor_id, started_at,
        staff_completed_at, staff_completed_by,
        manager_approved_at, manager_approved_by,
        revision_requested_at, revision_requested_by, revision_reason,
        invalidated_at, invalidated_by, invalidation_reason_code,
        delivery_evidence, delivery_evidence_source,
        delivery_evidence_occurred_at, delivery_evidence_recorded_at)
     VALUES ($1, 'PRODUCT_DELIVERY', $2, 'Legacy delivery', $3, $3,
             $4, $5, $6,
             $7, $8,
             $9, $10,
             $11, $12, $13,
             $14, $15, $16,
             $17, $18, $19, $20)
     RETURNING id`,
    [
      seed.organizationId, status, seed.userId, input.saleId, input.predecessorId ?? null,
      startedAt,
      needsStaffCompletion ? staffCompleted ?? new Date('2026-01-10T09:00:00.000Z') : null,
      needsStaffCompletion ? seed.userId : null,
      needsManagerApproval ? new Date('2026-01-11T09:00:00.000Z') : null,
      needsManagerApproval ? seed.userId : null,
      needsRevision ? new Date('2026-01-12T09:00:00.000Z') : null,
      needsRevision ? seed.userId : null,
      needsRevision ? 'Teslimi düzeltin.' : null,
      needsInvalidation ? new Date('2026-01-13T09:00:00.000Z') : null,
      needsInvalidation ? seed.userId : null,
      needsInvalidation ? 'CREATED_BY_MISTAKE' : null,
      input.evidence?.evidence ?? null,
      input.evidence?.source ?? null,
      input.evidence?.occurredAt ?? null,
      input.evidence?.recordedAt ?? null,
    ],
  )).rows[0]!.id;
}

async function insertItem(
  pool: Pool,
  seed: Seed,
  deliveryId: string,
  deliveredAt: Date | null,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_delivery_items
       (organization_id, job_card_id, product_id, product_name_snapshot,
        product_sku_snapshot, delivery_purpose, delivered_at, quantity, unit)
     VALUES ($1, $2, $3, 'Legacy product', 'LEG-1', 'SALE', $4, 1, 'adet')
     RETURNING id`,
    [seed.organizationId, deliveryId, seed.productId, deliveredAt],
  )).rows[0]!.id;
}

async function insertActivity(
  pool: Pool,
  seed: Seed,
  deliveryId: string,
  eventType: string,
  oldValue: unknown,
  newValue: unknown,
  createdAt: Date,
): Promise<void> {
  await pool.query(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, event_type, old_value, new_value, created_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [seed.organizationId, deliveryId, eventType,
      oldValue === null ? null : JSON.stringify(oldValue),
      newValue === null ? null : JSON.stringify(newValue),
      createdAt],
  );
}

async function evidenceRow(pool: Pool, deliveryId: string) {
  return (await pool.query<{
    delivery_evidence: string | null;
    delivery_evidence_source: string | null;
    delivery_evidence_occurred_at: Date | null;
    delivery_evidence_recorded_at: Date | null;
  }>(
    `SELECT delivery_evidence, delivery_evidence_source,
            delivery_evidence_occurred_at, delivery_evidence_recorded_at
       FROM job_cards WHERE id = $1`,
    [deliveryId],
  )).rows[0]!;
}

const T1 = new Date('2026-01-05T08:00:00.000Z');
const T2 = new Date('2026-01-06T08:00:00.000Z');

describe.skipIf(!databaseUrl)('SALE-003.1A verification job', () => {
  it('dry-runs every derivation branch, reports the summary and writes nothing', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);

      // Declared: a current delivered item whose add activity carries the key.
      const declared = await insertDelivery(pool, seed, { saleId: await insertSale(pool, seed) });
      const declaredItem = await insertItem(pool, seed, declared, T1);
      await insertActivity(pool, seed, declared, 'DELIVERY_ITEM_ADDED',
        null, { itemId: declaredItem, deliveredAt: T1.toISOString() }, T1);

      // Declared wins over an imperfect history: the update is missing the key
      // on one side but the item still proves delivery; occurred_at is the
      // earliest known source event time.
      const mixed = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed), startedAt: T2,
      });
      const mixedItem = await insertItem(pool, seed, mixed, T1);
      await insertActivity(pool, seed, mixed, 'DELIVERY_ITEM_ADDED',
        null, { itemId: mixedItem, deliveredAt: null }, T1);
      await insertActivity(pool, seed, mixed, 'DELIVERY_ITEM_UPDATED',
        { itemId: mixedItem, deliveredAt: T1.toISOString() },
        { itemId: mixedItem }, T2);
      await insertActivity(pool, seed, mixed, 'JOB_SUBMITTED_FOR_APPROVAL', null, null, T2);

      // Unverifiable: an item row exists without its add activity and there is
      // no declared evidence.
      const inconsistent = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed), status: 'NEW',
      });
      await insertItem(pool, seed, inconsistent, null);

      // Untouched: an invalidated card with no evidence at all (K8).
      const invalidated = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed), status: 'INVALIDATED',
      });
      const invalidatedItem = await insertItem(pool, seed, invalidated, null);
      await insertActivity(pool, seed, invalidated, 'DELIVERY_ITEM_ADDED',
        null, { itemId: invalidatedItem, deliveredAt: null }, T1);

      // Already marked and supported by its own history: consistent, never
      // re-evaluated and never rewritten.
      const marked = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
        evidence: {
          evidence: 'DECLARED', source: 'ITEM_DELIVERED',
          occurredAt: T1, recordedAt: T2,
        },
      });
      const markedItem = await insertItem(pool, seed, marked, T1);
      await insertActivity(pool, seed, marked, 'DELIVERY_ITEM_ADDED',
        null, { itemId: markedItem, deliveredAt: T1.toISOString() }, T1);

      // Unlinked deliveries are not part of this job at all.
      const unlinked = (await pool.query<{ id: string }>(
        `INSERT INTO job_cards
           (organization_id, type, status, title, assigned_to, created_by, started_at)
         VALUES ($1, 'PRODUCT_DELIVERY', 'IN_PROGRESS', 'Unlinked', $2, $2, NOW())
         RETURNING id`,
        [seed.organizationId, seed.userId],
      )).rows[0]!.id;

      const run = runVerify(schema);
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.summary).toMatchObject({
        mode: 'dry-run',
        inspected: 5,
        alreadyMarked: 1,
        consistent: 1,
        conflicts: 0,
        strengthened: 0,
        pending: 3,
        derived: 2,
        unverifiable: 1,
        untouched: 1,
        preflightErrors: 0,
        chainErrors: 0,
        activationReady: false,
        releaseSha: 'sale003a-test-sha',
      });
      expect(Number.isNaN(new Date(run.summary!.ranAt).valueOf())).toBe(false);

      for (const id of [declared, mixed, inconsistent, invalidated, unlinked]) {
        expect(await evidenceRow(pool, id)).toEqual({
          delivery_evidence: null,
          delivery_evidence_source: null,
          delivery_evidence_occurred_at: null,
          delivery_evidence_recorded_at: null,
        });
      }
      expect(await evidenceRow(pool, marked)).toMatchObject({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'ITEM_DELIVERED',
      });
    });
  });

  it('applies DECLARED/UNVERIFIABLE once and a second run changes nothing', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);

      // No source event time is known: occurred_at must stay NULL, never the
      // verification run time.
      const declaredNullTime = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
      });
      const nullTimeItem = await insertItem(pool, seed, declaredNullTime, T1);
      await insertActivity(pool, seed, declaredNullTime, 'DELIVERY_ITEM_ADDED',
        null, { itemId: nullTimeItem, deliveredAt: null }, T1);

      const declaredWithTime = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed), status: 'WAITING_APPROVAL',
      });
      const timeItem = await insertItem(pool, seed, declaredWithTime, T1);
      await insertActivity(pool, seed, declaredWithTime, 'DELIVERY_ITEM_ADDED',
        null, { itemId: timeItem, deliveredAt: T1.toISOString() }, T1);

      const unverifiable = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed), status: 'NEW',
      });
      await insertItem(pool, seed, unverifiable, null);

      const applied = runVerify(schema, ['--apply']);
      expect(applied.exitCode).toBe(0);
      expect(applied.summary).toMatchObject({
        mode: 'apply', inspected: 3, derived: 2, unverifiable: 1,
        untouched: 0, alreadyMarked: 0, preflightErrors: 0,
        pending: 3, conflicts: 0, strengthened: 0, chainErrors: 0,
        activationReady: false,
      });

      const recordedAt = new Date(applied.summary!.ranAt);
      expect(await evidenceRow(pool, declaredNullTime)).toEqual({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'LEGACY_DERIVED',
        delivery_evidence_occurred_at: null,
        delivery_evidence_recorded_at: recordedAt,
      });
      expect(await evidenceRow(pool, declaredWithTime)).toEqual({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'LEGACY_DERIVED',
        delivery_evidence_occurred_at: T1,
        delivery_evidence_recorded_at: recordedAt,
      });
      expect(await evidenceRow(pool, unverifiable)).toEqual({
        delivery_evidence: 'UNVERIFIABLE',
        delivery_evidence_source: 'LEGACY_UNVERIFIABLE',
        delivery_evidence_occurred_at: null,
        delivery_evidence_recorded_at: recordedAt,
      });

      const first = await Promise.all(
        [declaredNullTime, declaredWithTime, unverifiable].map((id) => evidenceRow(pool, id)),
      );
      const second = runVerify(schema, ['--apply']);
      expect(second.exitCode).toBe(0);
      expect(second.summary).toMatchObject({
        mode: 'apply', inspected: 3, derived: 0, unverifiable: 0,
        untouched: 0, alreadyMarked: 3, preflightErrors: 0,
        consistent: 3, conflicts: 0, strengthened: 0, pending: 0,
        chainErrors: 0, activationReady: true,
      });
      expect(await Promise.all(
        [declaredNullTime, declaredWithTime, unverifiable].map((id) => evidenceRow(pool, id)),
      )).toEqual(first);

      // The activation gate is a dry run against the settled data.
      const settled = runVerify(schema);
      expect(settled.exitCode).toBe(0);
      expect(settled.summary).toMatchObject({
        mode: 'dry-run', inspected: 3, alreadyMarked: 3, consistent: 3,
        conflicts: 0, strengthened: 0, pending: 0, derived: 0, unverifiable: 0,
        untouched: 0, preflightErrors: 0, chainErrors: 0, activationReady: true,
      });
    });
  });

  it('derives DECLARED/LEGACY_DERIVED from an item added with a delivery time and removed afterwards', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      // The rollback window: the card was never marked, its only item was
      // added with a deliveredAt and then removed. The item row is gone, but
      // its ADDED activity still proves the declared delivery, and that
      // activity's timestamp is the only source event time the job can use.
      const delivery = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
      });
      const itemId = await insertItem(pool, seed, delivery, T1);
      await insertActivity(pool, seed, delivery, 'DELIVERY_ITEM_ADDED',
        null, { itemId, deliveredAt: T1.toISOString() }, T1);
      await pool.query('DELETE FROM job_card_delivery_items WHERE id = $1', [itemId]);
      await insertActivity(pool, seed, delivery, 'DELIVERY_ITEM_REMOVED',
        { itemId, productId: seed.productId, quantity: 1 }, null, T2);

      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 1, derived: 1, unverifiable: 0,
        untouched: 0, alreadyMarked: 0, preflightErrors: 0,
      });
      expect(await evidenceRow(pool, delivery)).toEqual({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'LEGACY_DERIVED',
        delivery_evidence_occurred_at: T1,
        delivery_evidence_recorded_at: new Date(run.summary!.ranAt),
      });
    });
  });

  it('fails closed with a coded error and no writes when one sale has two linked deliveries', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      const saleId = await insertSale(pool, seed);
      // SALE-003.1C (migration 079) replaced 071's index with the
      // open-or-completed rule. This isolated schema simulates a legacy shape
      // the job must still defend against: one root plus one successor for the
      // same sale, both non-terminal.
      await pool.query('DROP INDEX job_cards_one_open_or_completed_delivery_per_sale_idx');
      const root = await insertDelivery(pool, seed, { saleId, status: 'WAITING_APPROVAL' });
      const successor = await insertDelivery(pool, seed, {
        saleId, status: 'WAITING_APPROVAL', predecessorId: root,
      });

      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('SALE_DELIVERY_EVIDENCE_MULTIPLE_LINKED_DELIVERIES');
      expect(run.stderr).toContain('SALE_DELIVERY_EVIDENCE_CHAIN_INVALID');
      expect(run.stderr).toContain(saleId);
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 2, derived: 0, unverifiable: 0,
        untouched: 0, alreadyMarked: 0, preflightErrors: 1,
        conflicts: 0, activationReady: false,
      });
      expect(run.summary!.chainErrors).toBeGreaterThan(0);

      expect(await evidenceRow(pool, root)).toMatchObject({ delivery_evidence: null });
      expect(await evidenceRow(pool, successor)).toMatchObject({ delivery_evidence: null });
    });
  });

  it('accepts a valid CANCELLED root + NEW successor chain with zero preflight and chain errors', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      const saleId = await insertSale(pool, seed);
      const root = await insertDelivery(pool, seed, { saleId });
      const rootItem = await insertItem(pool, seed, root, T1);
      await insertActivity(pool, seed, root, 'DELIVERY_ITEM_ADDED',
        null, { itemId: rootItem, deliveredAt: T1.toISOString() }, T1);
      await pool.query(
        `UPDATE job_cards
            SET status = 'CANCELLED', cancelled_at = $2,
                cancelled_by = $3, cancel_reason = 'Yeniden denenecek.'
          WHERE id = $1`,
        [root, T2, seed.userId],
      );
      const successor = await insertDelivery(pool, seed, {
        saleId, status: 'NEW', predecessorId: root,
      });
      const successorItem = await insertItem(pool, seed, successor, T1);
      await insertActivity(pool, seed, successor, 'DELIVERY_ITEM_ADDED',
        null, { itemId: successorItem, deliveredAt: T1.toISOString() }, T1);

      // SALE-003.1C: one cancelled attempt plus its successor is a valid chain.
      // It must not be reported as the slice-A "more than one linked delivery"
      // preflight error, and every chain rule must accept it.
      const dry = runVerify(schema);
      expect(dry.exitCode).toBe(0);
      expect(dry.stderr).toBe('');
      expect(dry.summary).toMatchObject({
        mode: 'dry-run', inspected: 2, alreadyMarked: 0, preflightErrors: 0,
        chainErrors: 0, pending: 2, derived: 2, conflicts: 0, activationReady: false,
      });

      const applied = runVerify(schema, ['--apply']);
      expect(applied.exitCode).toBe(0);
      expect(applied.stderr).toBe('');
      expect(applied.summary).toMatchObject({
        mode: 'apply', inspected: 2, derived: 2, unverifiable: 0,
        preflightErrors: 0, chainErrors: 0, conflicts: 0,
      });
      expect(await evidenceRow(pool, root)).toMatchObject({
        delivery_evidence: 'DECLARED', delivery_evidence_source: 'LEGACY_DERIVED',
      });
      expect(await evidenceRow(pool, successor)).toMatchObject({
        delivery_evidence: 'DECLARED', delivery_evidence_source: 'LEGACY_DERIVED',
      });
    });
  });

  it('counts a live-marked consistent card as consistent and leaves it untouched', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      const delivery = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
        evidence: {
          evidence: 'DECLARED', source: 'ITEM_DELIVERED', occurredAt: T1, recordedAt: T2,
        },
      });
      const itemId = await insertItem(pool, seed, delivery, T1);
      await insertActivity(pool, seed, delivery, 'DELIVERY_ITEM_ADDED',
        null, { itemId, deliveredAt: T1.toISOString() }, T1);

      const before = await evidenceRow(pool, delivery);
      const run = runVerify(schema);
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.summary).toMatchObject({
        mode: 'dry-run', inspected: 1, alreadyMarked: 1, consistent: 1,
        conflicts: 0, strengthened: 0, pending: 0, derived: 0, unverifiable: 0,
        untouched: 0, preflightErrors: 0, chainErrors: 0, activationReady: true,
      });
      expect(await evidenceRow(pool, delivery)).toEqual(before);
    });
  });

  it('fails closed on a stored DECLARED marker with no supporting history', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      // Direct SQL: a marker the live commands could not have written from this
      // empty history. It must block the run, not be silently rewritten.
      const unsupported = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
        evidence: {
          evidence: 'DECLARED', source: 'ITEM_DELIVERED', occurredAt: T1, recordedAt: T2,
        },
      });
      const derivable = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
      });
      const itemId = await insertItem(pool, seed, derivable, T1);
      await insertActivity(pool, seed, derivable, 'DELIVERY_ITEM_ADDED',
        null, { itemId, deliveredAt: T1.toISOString() }, T1);

      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('SALE_DELIVERY_EVIDENCE_CONFLICT');
      expect(run.stderr).toContain(unsupported);
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 2, alreadyMarked: 1, consistent: 0,
        conflicts: 1, strengthened: 0, pending: 1, derived: 0, unverifiable: 0,
        preflightErrors: 0, chainErrors: 0, activationReady: false,
      });

      expect(await evidenceRow(pool, derivable)).toEqual({
        delivery_evidence: null,
        delivery_evidence_source: null,
        delivery_evidence_occurred_at: null,
        delivery_evidence_recorded_at: null,
      });
      expect(await evidenceRow(pool, unsupported)).toMatchObject({
        delivery_evidence: 'DECLARED', delivery_evidence_source: 'ITEM_DELIVERED',
      });
    });
  });

  it('reports a strengthened marker without blocking the run', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      // A rollback-window marker: UNVERIFIABLE was the best available answer,
      // but the card's own history proves the delivery. Both classes block a
      // new attempt, so this is reported, not treated as a conflict.
      const delivery = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
        evidence: {
          evidence: 'UNVERIFIABLE', source: 'LEGACY_UNVERIFIABLE',
          occurredAt: null, recordedAt: T2,
        },
      });
      const itemId = await insertItem(pool, seed, delivery, T1);
      await insertActivity(pool, seed, delivery, 'DELIVERY_ITEM_ADDED',
        null, { itemId, deliveredAt: T1.toISOString() }, T1);

      const before = await evidenceRow(pool, delivery);
      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(0);
      expect(run.stderr).toBe('');
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 1, alreadyMarked: 1, consistent: 0,
        conflicts: 0, strengthened: 1, pending: 0, derived: 0, unverifiable: 0,
        preflightErrors: 0, chainErrors: 0, activationReady: true,
      });
      expect(await evidenceRow(pool, delivery)).toEqual(before);
    });
  });

  it('fails closed when a linked delivery points at another sale', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      const firstSale = await insertSale(pool, seed);
      const secondSale = await insertSale(pool, seed);
      const root = await insertDelivery(pool, seed, { saleId: firstSale });
      const crossSale = await insertDelivery(pool, seed, {
        saleId: secondSale, predecessorId: root,
      });
      const rootItem = await insertItem(pool, seed, root, T1);
      await insertActivity(pool, seed, root, 'DELIVERY_ITEM_ADDED',
        null, { itemId: rootItem, deliveredAt: T1.toISOString() }, T1);
      const crossItem = await insertItem(pool, seed, crossSale, T1);
      await insertActivity(pool, seed, crossSale, 'DELIVERY_ITEM_ADDED',
        null, { itemId: crossItem, deliveredAt: T1.toISOString() }, T1);

      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain('SALE_DELIVERY_EVIDENCE_CHAIN_INVALID');
      expect(run.stderr).toContain('PREDECESSOR_OTHER_SALE');
      // SALE-003.1C: a predecessor link is no longer "ahead of its writer"; a
      // valid chain is allowed and only real chain errors block the run.
      expect(run.stderr).not.toContain('PREDECESSOR_BEFORE_SLICE_C');
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 2, alreadyMarked: 0, pending: 2,
        derived: 0, unverifiable: 0, preflightErrors: 0, activationReady: false,
      });
      expect(run.summary!.chainErrors).toBeGreaterThan(0);

      expect(await evidenceRow(pool, root)).toMatchObject({ delivery_evidence: null });
      expect(await evidenceRow(pool, crossSale)).toMatchObject({ delivery_evidence: null });
    });
  });

  it('apply writes only NULL markers and leaves existing markers byte-identical', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const seed = await seedOrganization(pool);
      const marked = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
        evidence: {
          evidence: 'DECLARED', source: 'SUBMITTED', occurredAt: T1, recordedAt: T2,
        },
      });
      const markedItem = await insertItem(pool, seed, marked, T1);
      await insertActivity(pool, seed, marked, 'DELIVERY_ITEM_ADDED',
        null, { itemId: markedItem, deliveredAt: T1.toISOString() }, T1);

      const empty = await insertDelivery(pool, seed, {
        saleId: await insertSale(pool, seed),
      });
      const emptyItem = await insertItem(pool, seed, empty, T1);
      await insertActivity(pool, seed, empty, 'DELIVERY_ITEM_ADDED',
        null, { itemId: emptyItem, deliveredAt: T1.toISOString() }, T1);

      const markedBefore = (await pool.query<{ row: unknown }>(
        `SELECT to_jsonb(j) AS row FROM job_cards j WHERE j.id = $1`, [marked],
      )).rows[0]!.row;

      const run = runVerify(schema, ['--apply']);
      expect(run.exitCode).toBe(0);
      expect(run.summary).toMatchObject({
        mode: 'apply', inspected: 2, alreadyMarked: 1, consistent: 1,
        pending: 1, derived: 1, unverifiable: 0, conflicts: 0,
        preflightErrors: 0, chainErrors: 0,
        // pending counts the markers written by this run, so the gate only
        // reads true on the following dry run.
        activationReady: false,
      });

      const markedAfter = (await pool.query<{ row: unknown }>(
        `SELECT to_jsonb(j) AS row FROM job_cards j WHERE j.id = $1`, [marked],
      )).rows[0]!.row;
      expect(markedAfter).toEqual(markedBefore);
      expect(await evidenceRow(pool, empty)).toEqual({
        delivery_evidence: 'DECLARED',
        delivery_evidence_source: 'LEGACY_DERIVED',
        delivery_evidence_occurred_at: T1,
        delivery_evidence_recorded_at: new Date(run.summary!.ranAt),
      });
    });
  });

  it('rejects unsupported arguments without touching the database', async () => {
    await withIntentSchema(databaseUrl, async (_pool, schema) => {
      const run = runVerify(schema, ['--force']);
      expect(run.exitCode).toBe(1);
      expect(run.stdout).toBe('');
      expect(run.stderr).toContain('Unsupported argument: --force');
    });
  });
});
