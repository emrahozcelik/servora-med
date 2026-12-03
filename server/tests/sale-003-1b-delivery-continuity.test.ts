import { describe, expect, it, vi } from 'vitest';

import { AppError } from '../src/errors/index.js';
import {
  DELIVERY_CHAIN_READ_LIMIT,
  buildDeliveryContinuity,
  orderDeliveryChain,
  selectCurrentAttempt,
  selectLegacyLinkedDelivery,
  type DeliveryContinuityActor,
  type DeliveryContinuityAttempt,
  type DeliveryContinuitySale,
  type SaleDeliveryContinuitySnapshot,
} from '../src/modules/job-cards/delivery-continuity.js';
import {
  PostgresJobCardRepository,
  selectSaleDeliveryLinks,
  type JobCardRepository,
} from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';

/**
 * SALE-003.1B read side (pure). Owning design:
 * docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md
 * §3, §5.1 and §5.2.
 *
 * 071 still allows one linked delivery per sale, so the multi-attempt rules are
 * proved here with synthetic arrays; the PostgreSQL suite covers the single and
 * no-attempt paths of the same functions without touching that index.
 */

const SALE_ID = '11111111-1111-4111-8111-111111111111';
const ORG_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_SALE_ID = '33333333-3333-4333-8333-333333333333';

const sale: DeliveryContinuitySale = {
  id: SALE_ID, organizationId: ORG_ID, status: 'COMPLETED', version: 7,
};

const manager: DeliveryContinuityActor = { id: 'manager-1', role: 'MANAGER' };
const admin: DeliveryContinuityActor = { id: 'admin-1', role: 'ADMIN' };
const staff = (id: string): DeliveryContinuityActor => ({ id, role: 'STAFF' });

const SCHEDULED_AT = new Date('2026-12-10T09:00:00.000Z');

function attempt(
  id: string,
  overrides: Partial<Omit<DeliveryContinuityAttempt, 'id'>> = {},
): DeliveryContinuityAttempt {
  return {
    id,
    organizationId: ORG_ID,
    deliverySourceSaleId: SALE_ID,
    deliveryPredecessorId: null,
    status: 'NEW',
    version: 1,
    assignedTo: 'staff-a',
    scheduledAt: SCHEDULED_AT,
    cancelReason: null,
    startedAt: null,
    deliveryEvidence: null,
    items: [],
    ...overrides,
  };
}

function build(
  attempts: readonly DeliveryContinuityAttempt[],
  actor: DeliveryContinuityActor = manager,
  attemptsEnabled = false,
) {
  return buildDeliveryContinuity({ sale, attempts, actor, attemptsEnabled });
}

describe('SALE-003.1B orderDeliveryChain', () => {
  it('orders root first by predecessor links, not by input order', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const second = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });
    const third = attempt('c', { status: 'NEW', deliveryPredecessorId: 'b' });

    const order = orderDeliveryChain([third, second, root]);

    expect(order.invalid).toBe(false);
    expect(order.chainErrors).toEqual([]);
    expect(order.ordered.map((card) => card.id)).toEqual(['a', 'b', 'c']);
  });

  it('falls back to input order and marks a fork invalid', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const left = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });
    const right = attempt('c', { status: 'CANCELLED', deliveryPredecessorId: 'a' });

    const order = orderDeliveryChain([root, left, right]);

    expect(order.invalid).toBe(true);
    expect(order.chainErrors.map((error) => error.code)).toEqual(['FORK']);
    expect(order.ordered.map((card) => card.id)).toEqual(['a', 'b', 'c']);
  });

  it('marks a cycle invalid', () => {
    const first = attempt('a', { status: 'CANCELLED', deliveryPredecessorId: 'b' });
    const second = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });

    const order = orderDeliveryChain([first, second]);

    expect(order.invalid).toBe(true);
    expect(order.chainErrors.map((error) => error.code)).toEqual(['CYCLE']);
    expect(order.ordered.map((card) => card.id)).toEqual(['a', 'b']);
  });

  it('marks a predecessor from another sale invalid', () => {
    const foreign = attempt('a', { deliverySourceSaleId: OTHER_SALE_ID, status: 'CANCELLED' });
    const child = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });

    const order = orderDeliveryChain([foreign, child]);

    expect(order.invalid).toBe(true);
    expect(order.chainErrors.map((error) => error.code)).toEqual(['PREDECESSOR_OTHER_SALE']);
  });

  it('returns an empty order for no attempts', () => {
    const order = orderDeliveryChain([]);
    expect(order).toEqual({ ordered: [], chainErrors: [], invalid: false });
  });
});

describe('SALE-003.1B selectCurrentAttempt', () => {
  it('prefers the live attempt', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const live = attempt('b', { status: 'IN_PROGRESS', deliveryPredecessorId: 'a' });

    expect(selectCurrentAttempt(orderDeliveryChain([root, live]).ordered)?.id).toBe('b');
  });

  it('falls back to the completed attempt', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const completed = attempt('b', { status: 'COMPLETED', deliveryPredecessorId: 'a' });

    expect(selectCurrentAttempt(orderDeliveryChain([root, completed]).ordered)?.id).toBe('b');
  });

  it('falls back to the last chain link when every attempt is finished', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const invalidated = attempt('b', { status: 'INVALIDATED', deliveryPredecessorId: 'a' });

    expect(selectCurrentAttempt(orderDeliveryChain([root, invalidated]).ordered)?.id).toBe('b');
  });

  it('returns null when there is no attempt', () => {
    expect(selectCurrentAttempt([])).toBeNull();
  });
});

describe('SALE-003.1B buildDeliveryContinuity shape', () => {
  it('returns the no-attempt view', () => {
    expect(build([])).toEqual({
      saleId: SALE_ID,
      saleVersion: 7,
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

  it('numbers attempts 1-based in chain order and lists the previous ones oldest first', () => {
    const root = attempt('a', {
      status: 'CANCELLED', cancelReason: 'Müşteri erteledi.', scheduledAt: new Date('2026-12-01T09:00:00.000Z'),
    });
    const middle = attempt('b', {
      status: 'INVALIDATED', deliveryPredecessorId: 'a', cancelReason: 'Yanlış adres.',
      scheduledAt: new Date('2026-12-05T09:00:00.000Z'),
    });
    const current = attempt('c', {
      status: 'ACCEPTED', deliveryPredecessorId: 'b', version: 4, assignedTo: 'staff-b',
    });

    const view = build([current, middle, root]);

    expect(view.chainStatus).toBe('VALID');
    expect(view.current).toEqual({
      attemptNumber: 3, id: 'c', version: 4, status: 'ACCEPTED', scheduledAt: SCHEDULED_AT.toISOString(),
    });
    expect(view.previous).toEqual([
      {
        attemptNumber: 1, id: 'a', status: 'CANCELLED',
        scheduledAt: '2026-12-01T09:00:00.000Z', reason: 'Müşteri erteledi.',
      },
      {
        attemptNumber: 2, id: 'b', status: 'INVALIDATED',
        scheduledAt: '2026-12-05T09:00:00.000Z', reason: 'Yanlış adres.',
      },
    ]);
  });
});

describe('SALE-003.1B visibility rules', () => {
  const root = attempt('a', {
    status: 'CANCELLED', cancelReason: 'Müşteri erteledi.', assignedTo: 'staff-a',
  });
  const current = attempt('b', {
    status: 'IN_PROGRESS', deliveryPredecessorId: 'a', version: 5, assignedTo: 'staff-b',
  });
  const attempts = [root, current];

  it('lets management see every attempt id, the current version and every reason', () => {
    for (const actor of [manager, admin]) {
      const view = build(attempts, actor);
      expect(view.current).toMatchObject({ id: 'b', version: 5 });
      expect(view.previous).toEqual([expect.objectContaining({ id: 'a', reason: 'Müşteri erteledi.' })]);
    }
  });

  it('hides the version from STAFF but shows the id of their own current attempt', () => {
    const view = build(attempts, staff('staff-b'));
    expect(view.current).toMatchObject({ id: 'b', version: null });
    // The previous attempt belongs to another staff member: id and reason hide.
    expect(view.previous).toEqual([expect.objectContaining({ id: null, reason: null })]);
  });

  it('hides the current attempt id when it belongs to another staff member', () => {
    const view = build(attempts, staff('staff-a'));
    expect(view.current).toMatchObject({ id: null, version: null });
    // Their own previous attempt stays visible, including its cancel reason.
    expect(view.previous).toEqual([expect.objectContaining({ id: 'a', reason: 'Müşteri erteledi.' })]);
  });

  it('gives STAFF no management blocker and management FEATURE_DISABLED in slice B', () => {
    expect(build(attempts, manager).blockedReason).toBe('FEATURE_DISABLED');
    expect(build(attempts, admin).blockedReason).toBe('FEATURE_DISABLED');
    expect(build(attempts, staff('staff-b')).blockedReason).toBeNull();
    expect(build(attempts, manager).availableAction).toBe('NONE');
    expect(build(attempts, manager).confirmationRequired).toBe(false);
  });
});

describe('SALE-003.1B evidence class and reconciliation', () => {
  it('propagates the highest attempt class', () => {
    expect(build([attempt('a', { status: 'NEW', startedAt: new Date() })], manager).evidenceClass)
      .toBe('STARTED');
    expect(build([attempt('a', { status: 'CANCELLED', deliveryEvidence: 'DECLARED' })], manager).evidenceClass)
      .toBe('DECLARED');
    expect(build([attempt('a', { status: 'CANCELLED', deliveryEvidence: 'UNVERIFIABLE' })], manager).evidenceClass)
      .toBe('UNVERIFIABLE');
    // Defensive row: a declaring status with no stored marker contradicts itself.
    expect(build([attempt('a', { status: 'WAITING_APPROVAL' })], manager).evidenceClass).toBe('UNVERIFIABLE');
    // A delivered item with no marker is the same contradiction.
    expect(build([attempt('a', {
      status: 'CANCELLED', items: [{ deliveredAt: new Date() }],
    })], manager).evidenceClass).toBe('UNVERIFIABLE');
  });

  it('overrides the class with UNVERIFIABLE for an invalid chain', () => {
    const root = attempt('a', { status: 'CANCELLED', deliveryEvidence: 'DECLARED' });
    const left = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });
    const right = attempt('c', { status: 'CANCELLED', deliveryPredecessorId: 'a' });

    const view = build([root, left, right]);
    expect(view.evidenceClass).toBe('UNVERIFIABLE');
    expect(view.reconciliationRequired).toBe(true);
  });

  it('shows an invalid chain as INVALID with no invented history (P2-02)', () => {
    const root = attempt('a', {
      status: 'CANCELLED', cancelReason: 'Müşteri erteledi.', scheduledAt: new Date('2026-12-01T09:00:00.000Z'),
    });
    const left = attempt('b', {
      status: 'COMPLETED', deliveryPredecessorId: 'a', deliveryEvidence: 'DECLARED', version: 4,
    });
    const right = attempt('c', { status: 'IN_PROGRESS', deliveryPredecessorId: 'a', version: 2 });

    const view = build([root, left, right]);

    expect(view).toEqual({
      saleId: SALE_ID,
      saleVersion: 7,
      chainStatus: 'INVALID',
      // No attempt numbers are invented and no attempt is claimed current.
      current: null,
      previous: [],
      evidenceClass: 'UNVERIFIABLE',
      // Always, even though a live and a completed attempt exist: the order
      // those facts belong to cannot be established.
      reconciliationRequired: true,
      availableAction: 'NONE',
      blockedReason: 'FEATURE_DISABLED',
      confirmationRequired: false,
    });
  });

  it('keeps the invalid-chain blocker rule and hides management-only blockers from STAFF (P2-02)', () => {
    const root = attempt('a', { status: 'CANCELLED', assignedTo: 'staff-a' });
    const left = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a', assignedTo: 'staff-b' });
    const right = attempt('c', { status: 'NEW', deliveryPredecessorId: 'a', assignedTo: 'staff-b' });

    for (const actor of [manager, admin]) {
      const view = build([root, left, right], actor);
      expect(view.chainStatus).toBe('INVALID');
      expect(view.current).toBeNull();
      expect(view.previous).toEqual([]);
      expect(view.blockedReason).toBe('FEATURE_DISABLED');
      expect(view.availableAction).toBe('NONE');
      expect(view.confirmationRequired).toBe(false);
    }
    const staffView = build([root, left, right], staff('staff-b'));
    expect(staffView.chainStatus).toBe('INVALID');
    expect(staffView.current).toBeNull();
    expect(staffView.previous).toEqual([]);
    expect(staffView.blockedReason).toBeNull();
    expect(staffView.reconciliationRequired).toBe(true);
  });

  it('requires reconciliation only when declared or unverifiable evidence has no live and no completed attempt', () => {
    const cases: {
      label: string; attempts: DeliveryContinuityAttempt[]; expected: boolean;
    }[] = [
      {
        label: 'NONE with only a cancelled attempt',
        attempts: [attempt('a', { status: 'CANCELLED' })],
        expected: false,
      },
      {
        label: 'STARTED with a live attempt',
        attempts: [attempt('a', { status: 'IN_PROGRESS', startedAt: new Date() })],
        expected: false,
      },
      {
        label: 'DECLARED on a cancelled attempt',
        attempts: [attempt('a', { status: 'CANCELLED', deliveryEvidence: 'DECLARED' })],
        expected: true,
      },
      {
        label: 'DECLARED with a completed attempt',
        attempts: [attempt('a', { status: 'COMPLETED', deliveryEvidence: 'DECLARED' })],
        expected: false,
      },
      {
        label: 'UNVERIFIABLE on a cancelled attempt',
        attempts: [attempt('a', { status: 'CANCELLED', deliveryEvidence: 'UNVERIFIABLE' })],
        expected: true,
      },
      {
        label: 'UNVERIFIABLE while a live attempt exists',
        attempts: [attempt('a', { status: 'NEW', deliveryEvidence: 'UNVERIFIABLE' })],
        expected: false,
      },
      {
        label: 'NONE with no attempts',
        attempts: [],
        expected: false,
      },
    ];

    for (const testCase of cases) {
      const view = build(testCase.attempts);
      expect(view.reconciliationRequired, testCase.label).toBe(testCase.expected);
      expect(view.availableAction, testCase.label).toBe('NONE');
    }
  });
});

describe('SALE-003.1B selectLegacyLinkedDelivery (P2-02)', () => {
  it('uses chain order for a valid chain, even when creation order disagrees', () => {
    const root = attempt('a', { status: 'CANCELLED' });
    const tip = attempt('b', { status: 'CANCELLED', deliveryPredecessorId: 'a' });

    // Trusting the input order would pick the last element (a); the chain
    // order (a → b) must give b instead.
    expect(selectLegacyLinkedDelivery([tip, root])?.id).toBe('b');
    expect(selectLegacyLinkedDelivery([root, tip])?.id).toBe('b');
  });

  it('falls back to creation-order priority for an invalid chain', () => {
    // Two roots: the chain is invalid, so creation order decides.
    const first = attempt('a', { status: 'CANCELLED' });
    const second = attempt('b', { status: 'IN_PROGRESS' });

    expect(selectLegacyLinkedDelivery([first, second])?.id).toBe('b');
  });

  it('prefers a completed attempt over a newer finished one on an invalid chain', () => {
    const completed = attempt('a', { status: 'COMPLETED' });
    const newerCancelled = attempt('b', { status: 'CANCELLED' });

    expect(selectLegacyLinkedDelivery([completed, newerCancelled])?.id).toBe('a');
  });

  it('prefers a live attempt over a completed one on an invalid chain', () => {
    const completed = attempt('a', { status: 'COMPLETED' });
    const live = attempt('b', { status: 'NEW' });

    expect(selectLegacyLinkedDelivery([completed, live])?.id).toBe('b');
  });

  it('returns the newest attempt when every attempt is finished on an invalid chain', () => {
    const older = attempt('a', { status: 'CANCELLED' });
    const newer = attempt('b', { status: 'INVALIDATED' });

    expect(selectLegacyLinkedDelivery([older, newer])?.id).toBe('b');
  });

  it('returns null for no attempts', () => {
    expect(selectLegacyLinkedDelivery([])).toBeNull();
  });
});

describe('SALE-003.1B read bound applied in SQL (P3-01)', () => {
  type LinkRow = {
    id: string; status: string; assigned_to: string; delivery_predecessor_id: string | null;
  };

  function linkRows(count: number): LinkRow[] {
    return Array.from({ length: count }, (_, index) => ({
      id: `delivery-${index}`,
      status: 'CANCELLED',
      assigned_to: 'staff-a',
      delivery_predecessor_id: index === 0 ? null : `delivery-${index - 1}`,
    }));
  }

  it('selectSaleDeliveryLinks bounds its first query and never falls back at the limit', async () => {
    const query = vi.fn().mockResolvedValue({ rows: linkRows(DELIVERY_CHAIN_READ_LIMIT) });
    const links = await selectSaleDeliveryLinks(
      { query } as never, ORG_ID, SALE_ID, 'SALE',
    );

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, values] = query.mock.calls[0]! as [string, unknown[]];
    expect(sql).toContain('ORDER BY created_at, id');
    expect(sql).toContain('LIMIT $3');
    expect(values).toEqual([ORG_ID, SALE_ID, DELIVERY_CHAIN_READ_LIMIT + 1]);
    // Every attempt is finished, so the legacy rule returns the newest one.
    expect(links.linkedDelivery).toEqual({
      id: `delivery-${DELIVERY_CHAIN_READ_LIMIT - 1}`, status: 'CANCELLED', assignedTo: 'staff-a',
    });
  });

  it('selectSaleDeliveryLinks applies the creation-order priority in SQL past the bound', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: linkRows(DELIVERY_CHAIN_READ_LIMIT + 1) })
      .mockResolvedValueOnce({
        rows: [{ id: 'delivery-live', status: 'IN_PROGRESS', assigned_to: 'staff-b' }],
      });
    const links = await selectSaleDeliveryLinks(
      { query } as never, ORG_ID, SALE_ID, 'SALE',
    );

    expect(query).toHaveBeenCalledTimes(2);
    const [fallbackSql, fallbackValues] = query.mock.calls[1]! as [string, unknown[]];
    expect(fallbackSql).toContain(
      "ORDER BY (status NOT IN ('COMPLETED', 'CANCELLED', 'INVALIDATED')) DESC,\n"
      + "                 (status = 'COMPLETED') DESC,\n"
      + '                 created_at DESC, id DESC',
    );
    expect(fallbackSql).toContain('LIMIT 1');
    expect(fallbackValues).toEqual([ORG_ID, SALE_ID]);
    expect(links.linkedDelivery).toEqual({
      id: 'delivery-live', status: 'IN_PROGRESS', assignedTo: 'staff-b',
    });
  });

  it('readSaleDeliveryContinuity limits the attempt subquery and reads 21 rows at most', async () => {
    const attempts = Array.from({ length: DELIVERY_CHAIN_READ_LIMIT + 1 }, (_, index) => ({
      id: `delivery-${index}`,
      organizationId: ORG_ID,
      deliverySourceSaleId: SALE_ID,
      deliveryPredecessorId: index === 0 ? null : `delivery-${index - 1}`,
      status: 'CANCELLED',
      version: 1,
      assignedTo: 'staff-a',
      scheduledAt: null,
      cancelReason: null,
      startedAt: null,
      deliveryEvidence: null,
      items: [],
    }));
    const query = vi.fn().mockResolvedValue({
      rows: [{ id: SALE_ID, organizationId: ORG_ID, status: 'COMPLETED', version: 7, attempts }],
    });
    const repository = new PostgresJobCardRepository({ query } as never);

    const snapshot = await repository.readSaleDeliveryContinuity(
      { id: 'manager-1', organizationId: ORG_ID, role: 'MANAGER' }, SALE_ID,
    );

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, values] = query.mock.calls[0]! as [string, unknown[]];
    expect(sql).toContain('LIMIT $4');
    expect(sql).toContain('ORDER BY d.created_at, d.id');
    expect(sql).toContain('AND ($3::uuid IS NULL OR sale.assigned_to = $3)');
    expect(values).toEqual([ORG_ID, SALE_ID, null, DELIVERY_CHAIN_READ_LIMIT + 1]);
    expect(snapshot?.attempts).toHaveLength(DELIVERY_CHAIN_READ_LIMIT + 1);
  });

  it('readSaleDeliveryContinuity keeps the STAFF sale-access parameter', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const repository = new PostgresJobCardRepository({ query } as never);

    await repository.readSaleDeliveryContinuity(
      { id: 'staff-1', organizationId: ORG_ID, role: 'STAFF' }, SALE_ID,
    );

    const [, values] = query.mock.calls[0]! as [string, unknown[]];
    expect(values).toEqual([ORG_ID, SALE_ID, 'staff-1', DELIVERY_CHAIN_READ_LIMIT + 1]);
  });
});

describe('SALE-003.1B read limit', () => {
  it('is a technical bound of 20 attempts', () => {
    expect(DELIVERY_CHAIN_READ_LIMIT).toBe(20);
  });

  function serviceWith(snapshot: SaleDeliveryContinuitySnapshot | null) {
    const repository = {
      readSaleDeliveryContinuity: async () => snapshot,
    } as unknown as JobCardRepository;
    return new JobCardService(repository);
  }

  function chained(count: number): DeliveryContinuityAttempt[] {
    const attempts: DeliveryContinuityAttempt[] = [];
    for (let index = 0; index < count; index += 1) {
      attempts.push(attempt(`a${index}`, {
        status: index === count - 1 ? 'NEW' : 'CANCELLED',
        deliveryPredecessorId: index === 0 ? null : `a${index - 1}`,
      }));
    }
    return attempts;
  }

  it('accepts exactly the limit and rejects one more attempt as DELIVERY_CHAIN_LIMIT', async () => {
    const atLimit = serviceWith({ sale, attempts: chained(DELIVERY_CHAIN_READ_LIMIT) });
    await expect(atLimit.getSaleDeliveryContinuity(manager, SALE_ID)).resolves
      .toMatchObject({ current: { attemptNumber: DELIVERY_CHAIN_READ_LIMIT } });

    const overLimit = serviceWith({ sale, attempts: chained(DELIVERY_CHAIN_READ_LIMIT + 1) });
    await expect(overLimit.getSaleDeliveryContinuity(manager, SALE_ID)).rejects.toMatchObject({
      code: 'DELIVERY_CHAIN_LIMIT', statusCode: 409,
    });
  });

  it('answers 404 for an unreadable sale and 400 for a malformed id', async () => {
    await expect(serviceWith(null).getSaleDeliveryContinuity(manager, SALE_ID)).rejects.toBeInstanceOf(AppError);
    await expect(serviceWith(null).getSaleDeliveryContinuity(manager, SALE_ID)).rejects
      .toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    await expect(serviceWith(null).getSaleDeliveryContinuity(manager, 'not-a-uuid')).rejects
      .toMatchObject({ statusCode: 400 });
  });
});
