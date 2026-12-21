import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { expect } from 'vitest';
import { toErrorResponse } from '../../src/errors/index.js';
import { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import { jobCardRoutes } from '../../src/modules/job-cards/routes.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import { instrument } from './eng-acceptance.js';

type Edit = { method: 'DELETE' | 'PATCH' | 'POST'; path: string; payload: Record<string, unknown> };
type Probe = (sql: string, client: PoolClient) => Promise<void>;

export async function exerciseCardReads(db: Pool) {
  const { rows: [seed] } = await db.query(`SELECT organization_id, assigned_to, customer_id
    FROM job_cards WHERE type='SALES_MEETING'`);
  const staff = { id: seed.assigned_to, organizationId: seed.organization_id, role: 'STAFF' as const,
    name: 'Staff', email: 'staff@eng.invalid', isActive: true, mustChangePassword: false, version: 1 };
  const { rows: [product] } = await db.query(`INSERT INTO products(organization_id,name)
    VALUES ($1,'Test product') RETURNING id`, [staff.organizationId]);
  const service = new JobCardService(new PostgresJobCardRepository(db));
  const sale = await service.createStandaloneSale(staff, {
    clientActionId: randomUUID(), title: 'Sale', assignedTo: staff.id, customerId: seed.customer_id,
    soldAt: new Date().toISOString(), items: [{ productId: product.id, quantity: 2 }],
  });
  await service.start(staff, sale.jobCardId, { clientActionId: randomUUID(), expectedVersion: 1 });
  const { rows: [saleItem] } = await db.query('SELECT id FROM job_card_sale_items WHERE job_card_id=$1', [sale.jobCardId]);
  const { rows: [delivery] } = await db.query(`INSERT INTO job_cards
    (organization_id,type,title,customer_id,assigned_to,created_by,status,accepted_at,accepted_by,started_at,version)
    VALUES ($1,'PRODUCT_DELIVERY','Delivery',$2,$3,$3,'IN_PROGRESS',now()-interval '2 hours',$3,
      now()-interval '1 hour',3) RETURNING id`, [staff.organizationId, seed.customer_id, staff.id]);
  const { rows: [line] } = await db.query(`INSERT INTO job_card_delivery_items
    (organization_id,job_card_id,product_id,delivery_purpose,delivered_at,quantity,unit,product_name_snapshot)
    VALUES ($1,$2,$3,'SALE',NULL,2,'unit','Test product') RETURNING id`, [staff.organizationId, delivery.id, product.id]);

  // Freeze only the service clock. Both real HTTP readers must return the
  // same complete DTO, including evaluatedAt, without normalizing fields.
  const instant = new Date();
  async function request(path: string, ledger: boolean, probe: Probe = async () => {}, edit?: Edit) {
    const pool = instrument(db, 'READ COMMITTED', probe, !edit);
    const repo = new PostgresJobCardRepository(pool, ledger ? 'ledger' : undefined);
    const app = Fastify();
    app.setErrorHandler((error, _request, reply) => {
      const response = toErrorResponse(error);
      return reply.code(response.statusCode).send(response.body);
    });
    await app.register(jobCardRoutes, { prefix: '/api/job-cards',
      authenticate: async req => { req.currentUser = staff; },
      service: new JobCardService(repo, () => new Date(instant)) });
    try {
      const url = '/api/job-cards/' + path + (path === sale.jobCardId ? '?includeSaleCapability=true' : '');
      const response = await app.inject({ method: edit?.method ?? 'GET', url, payload: edit?.payload });
      expect(response.statusCode, path + ' ' + response.json().code).toBe(edit?.method === 'POST' ? 201 : 200);
      return response.json();
    } finally { await app.close(); }
  }

  async function compare(id: string, ready: boolean) {
    const baseline = await request(id, false);
    const saleCard = id === sale.jobCardId;
    expect(baseline).toMatchObject({ id, type: saleCard ? 'SALE' : 'PRODUCT_DELIVERY', status: 'IN_PROGRESS',
      workflowContext: { submissionReadiness: { ready, items: expect.arrayContaining([
        expect.objectContaining({ code: saleCard ? 'SALE_ITEMS_VALID' : 'DELIVERY_ITEMS_VALID',
          state: ready ? 'met' : saleCard ? 'missing' : 'invalid' }),
      ]) } } });
    expect(await request(id, true)).toEqual(baseline);
    return baseline;
  }

  // Pause after the card or item SELECT, keeping the snapshot open until
  // the other backend commits. No sleeps or timing-based pass criterion.
  async function race(id: string, priorState: { ready: boolean; quantity: number | null },
    pause: 'card' | 'items', edit: Edit) {
    const { ready, quantity } = priorState;
    const prior = await compare(id, ready);
    const itemTable = id === sale.jobCardId ? 'job_card_sale_items' : 'job_card_delivery_items';
    const clients = new Set<PoolClient>();
    let readerPid: number | undefined;
    let writerPid: number | undefined;
    let sawItems = false;
    let checkedLocks = false;
    const during = await request(id, true, async (sql, reader) => {
      // Capability lookup precedes the detail transaction.
      if (!clients.size && !sql.startsWith('BEGIN')) return;
      clients.add(reader);
      if (sql.includes('FROM ' + itemTable)) sawItems = true;
      if (sql === 'before commit') {
        // SELECT takes AccessShareLock. Reject stronger table locks, including
        // RowShareLock acquired by SELECT FOR UPDATE / FOR SHARE.
        const locks = await reader.query(`SELECT relation::regclass::text AS name, mode
          FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='relation'
            AND relation IN ('job_cards'::regclass, $1::regclass) AND granted`, [itemTable]);
        expect(locks.rows).toHaveLength(2);
        expect(locks.rows).toEqual(expect.arrayContaining(['job_cards', itemTable].map(name =>
          ({ name, mode: 'AccessShareLock' }))));
        checkedLocks = true;
      }
      if (readerPid || !(pause === 'items' ? sawItems : sql.includes('org.timezone AS organization_timezone'))) return;
      const { rows: [state] } = await reader.query(`SELECT pg_backend_pid() AS pid,
        current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS readonly`);
      expect(state).toMatchObject({ isolation: 'repeatable read', readonly: 'on' });
      readerPid = state.pid;
      await request(edit.path, true, async (statement, writer) => {
        if (!statement.startsWith('BEGIN')) return;
        await writer.query("SET LOCAL lock_timeout = '1s'");
        writerPid = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      }, { ...edit, payload: { ...edit.payload, expectedVersion: prior.version } });
      const old = await reader.query(`SELECT j.version, i.quantity::int AS quantity
        FROM job_cards j LEFT JOIN ${itemTable} i ON i.job_card_id=j.id WHERE j.id=$1`, [id]);
      expect(old.rows).toEqual([{ version: prior.version, quantity }]);
    });
    expect(clients.size).toBe(1);
    expect(sawItems).toBe(true);
    expect(checkedLocks).toBe(true);
    expect(readerPid).toBeTypeOf('number');
    expect(writerPid).toBeTypeOf('number');
    expect(writerPid).not.toBe(readerPid);
    expect(during).toEqual(prior);
    const after = await compare(id, !ready);
    expect(after.version).toBe(prior.version + 1);
  }

  const items = sale.jobCardId + '/sale-items';
  await race(sale.jobCardId, { ready: true, quantity: 2 }, 'items', {
    method: 'DELETE', path: items + '/' + saleItem.id + '?includeSaleCapability=true',
    payload: { clientActionId: randomUUID() } });
  await race(sale.jobCardId, { ready: false, quantity: null }, 'card', {
    method: 'POST', path: items + '?includeSaleCapability=true',
    payload: { clientActionId: randomUUID(), productId: product.id, quantity: 4 } });
  expect((await request(sale.jobCardId + '/sale-details?includeSaleCapability=true', true)).items)
    .toMatchObject([{ productId: product.id, quantity: '4' }]);

  const path = delivery.id + '/delivery-items/' + line.id;
  const deliveredAt = new Date(instant.valueOf() - 60000).toISOString();
  await race(delivery.id, { ready: false, quantity: 2 }, 'items', {
    method: 'PATCH', path, payload: { quantity: 3, deliveredAt } });
  expect((await request(delivery.id + '/delivery-items', true)).items)
    .toMatchObject([{ id: line.id, quantity: 3, deliveredAt }]);
  await race(delivery.id, { ready: true, quantity: 3 }, 'card', {
    method: 'PATCH', path, payload: { quantity: 4, deliveredAt: null } });
  expect((await request(delivery.id + '/delivery-items', true)).items)
    .toMatchObject([{ id: line.id, quantity: 4, deliveredAt: null }]);
}
