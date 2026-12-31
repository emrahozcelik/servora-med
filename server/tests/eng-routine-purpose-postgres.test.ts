import { ago, command, meeting } from './support/eng-e1.js';
import { withEngCatalog } from './support/eng-catalog.js';
import { effects } from './support/eng-accept-effects.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';
import { expect, it } from 'vitest';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { visitOrigin } from '../src/modules/job-cards/visit-cycle.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

// Queue both commands behind a customer row lock in the requested order.
// Count indirect waiters too, so a serial execution cannot pass this check.
async function race(db: Pool, customerId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const blocker = await db.connect();
  const pending: Promise<PromiseSettledResult<unknown>[]>[] = [];
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE', [customerId]);
    for (const command of [first, second]) {
      pending.push(Promise.allSettled([command()]));
      const until = Date.now() + 5000;
      for (;;) {
        const { rows: [row] } = await blocker.query(`WITH RECURSIVE queue(pid) AS (
          SELECT pg_backend_pid() UNION
          SELECT a.pid FROM pg_stat_activity a JOIN queue q ON q.pid=ANY(pg_blocking_pids(a.pid))
          WHERE a.datname=current_database() AND a.usename=current_user
        ) SELECT count(*)::int-1 AS waiting FROM queue`);
        if (row.waiting >= pending.length) break;
        if (Date.now() >= until) throw new Error('Commands did not overlap at the customer lock');
        await blocker.query('SELECT pg_stat_clear_snapshot(), pg_sleep(0.025)');
      }
    }
  } finally {
    try { await blocker.query('ROLLBACK'); } finally { blocker.release(); }
    await Promise.all(pending);
  }
  return (await Promise.all(pending)).flat();
}

it.each(['none', '836', 'current'].flatMap(profile =>
  (['FOLLOW_UP', 'CUSTOMER_VISIT'] as const).map(engagementKind => ({ profile, engagementKind })),
))('ordinary $engagementKind and independent purpose on $profile', async ({ profile, engagementKind }) => {
  const run = (fallback?: string) => withEngCatalog(profile, directory =>
    withIntentSchema(process.env.TEST_DATABASE_URL, async (db, schema) => {
    if (profile === '836') {
      const file = './fixtures/eng-b1-836.sql';
      const sql = await readFile(new URL(file, import.meta.url), 'utf8');
      await db.query(sql.replaceAll('search_path=pg_catalog,public', 'search_path=pg_catalog,' + schema + ',public'));
    }
    const organizationId = await insertProofOrg(db, 'Purpose');
    const staff = { organizationId, role: 'STAFF' as const, id: await insertProofUser(db, organizationId, 'STAFF') };
    const manager = { organizationId, role: 'MANAGER' as const, id: await insertProofUser(db, organizationId, 'MANAGER') };
    const { rows: [{ id: customerId }] } = await db.query(
      "INSERT INTO customers(organization_id,name,customer_type) VALUES ($1,'Clinic','clinic') RETURNING id", [organizationId]);
    // Ordinary create re-reads the detail on replay. Hold its presentation
    // clock constant so the relative schedule fields are comparable too.
    const instant = Date.now();
    const ordinary = new JobCardService(new PostgresJobCardRepository(db), () => new Date(instant));
    const ledger = new JobCardService(new PostgresJobCardRepository(db, 'ledger'));
    const start = async (purpose: string) => ledger.startIndependentRoutine(manager, customerId, {
      purpose, assignedTo: staff.id, clientActionId: randomUUID(), scheduledAt: '2099-01-12T09:00:00.000Z',
      reviewId: (await ledger.reviewRoutineStart(manager, customerId)).reviewId,
      reason: 'Separate product', confirmIndependent: true,
    });
    const title = 'İmplant örneği';
    if (profile === 'current') {
      await start(title);
    } else {
      const { rows: [job] } = await db.query(`INSERT INTO job_cards
        (organization_id,customer_id,type,title,assigned_to,created_by,engagement_kind)
        VALUES ($1,$2,'SALES_MEETING',$3,$4,$5,'FOLLOW_UP') RETURNING id`,
      [organizationId, customerId, title, staff.id, manager.id]);
      await db.query(`INSERT INTO job_card_activity_logs
        (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
        VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`,
      [organizationId, job.id, manager.id, visitOrigin('ROUTINE_START', customerId, 'FOLLOW_UP'), randomUUID()]);
    }
    const create = (actor: typeof staff | typeof manager, name: string, day: number, clientActionId = randomUUID()) => ordinary.create(actor, {
      type: 'SALES_MEETING', engagementKind, title: name, assignedTo: staff.id, customerId,
      scheduledAt: '2099-01-' + day + 'T09:00:00.000Z', description: null, contactId: null, dueDate: null,
      priority: 'normal', clientActionId,
    });
    await create(staff, 'Tarayıcı', 15);
    if (profile === 'none') {
      // A full, newer schema really is visible, but does not own these job cards.
      const { rows: [scope] } = await db.query(`SELECT
        to_regclass('visit_cycles') IS NOT NULL AS visible,
        to_regclass(format('%I.visit_cycles',current_schema())) IS NULL AS absent`);
      expect(scope).toEqual({ visible: true, absent: true });
      await create(manager, title, 16);
      return;
    }
    for (const actor of [staff, manager]) {
      await expect(create(actor, 'İMPLANT   ÖRNEĞİ'.normalize('NFD'), 16)).rejects.toMatchObject({
        statusCode: 409, code: 'CUSTOMER_VISIT_DUPLICATE', details: { conflicts: [] },
      });
    }
    if (profile === 'current') {
      await expect(start('tarayıcı')).rejects.toMatchObject({ statusCode: 409, code: 'VERSION_CONFLICT' });
    }
    expect((await db.query('SELECT count(*)::int AS n FROM job_cards WHERE customer_id=$1', [customerId])).rows).toEqual([{ n: 2 }]);
    if (profile !== 'current') return;
    for (const routineFirst of [true, false]) {
      const purpose = routineFirst ? 'Ölçü seti' : 'Porselen';
      const reviewId = (await ledger.reviewRoutineStart(manager, customerId)).reviewId;
      const routineKey = randomUUID();
      const ordinaryKey = randomUUID();
      const before = await effects(db);
      const routine = () => ledger.startIndependentRoutine(manager, customerId, {
        purpose, assignedTo: staff.id, clientActionId: routineKey, reviewId,
        scheduledAt: routineFirst ? '2099-01-18T09:00:00.000Z' : '2099-01-19T09:00:00.000Z',
        reason: 'Separate product', confirmIndependent: true,
      });
      const separate = () => create(staff, purpose.toLocaleUpperCase('tr'), routineFirst ? 20 : 21, ordinaryKey);
      const [winner, loser] = routineFirst
        ? await race(db, customerId, routine, separate)
        : await race(db, customerId, separate, routine);
      expect(winner).toMatchObject({ status: 'fulfilled' });
      expect(loser).toMatchObject({ status: 'rejected', reason: {
        statusCode: 409, code: routineFirst ? 'CUSTOMER_VISIT_DUPLICATE' : 'VERSION_CONFLICT',
      } });
      const receiptKeys = await db.query(
        'SELECT client_action_id FROM processed_actions WHERE client_action_id=ANY($1::text[])',
        [[routineKey, ordinaryKey]]);
      expect(receiptKeys.rows).toEqual([{ client_action_id: routineFirst ? routineKey : ordinaryKey }]);
      const after = await effects(db);
      for (const table of ['processed_actions', 'job_cards', 'job_card_activity_logs', 'job_card_schedule_revisions']) {
        const count = (value: string | null) => value ? JSON.parse(value).length : 0;
        expect(count(after[table]), table).toBe(count(before[table]) + 1);
      }
      for (const table of ['visit_cycles', 'visit_cycle_members', 'job_card_lifecycle_intents',
        'draft_time_preferences', 'submission_preference_manifest', 'submission_schema_retries',
        'job_outcome_plans', 'job_outcome_events', 'job_outcome_origins']) {
        expect(after[table], table).toEqual(before[table]);
      }
      expect(await (routineFirst ? routine : separate)()).toEqual(winner.status === 'fulfilled' && winner.value);
      expect(await effects(db)).toEqual(after);
      await expect((routineFirst ? separate : routine)()).rejects.toMatchObject({
        statusCode: 409, code: routineFirst ? 'CUSTOMER_VISIT_DUPLICATE' : 'VERSION_CONFLICT',
      });
      expect(await effects(db)).toEqual(after);
      const { rows } = await db.query('SELECT title FROM job_cards WHERE customer_id=$1 AND title=ANY($2::text[])',
        [customerId, [purpose, purpose.toLocaleUpperCase('tr')]]);
      expect(rows).toEqual([{ title: routineFirst ? purpose : purpose.toLocaleUpperCase('tr') }]);
    }
  }, directory, fallback));
  if (profile === 'none') {
    await withIntentSchema(process.env.TEST_DATABASE_URL, (_, newer) => run(newer));
  } else await run();
}, 30000);

it.each([true, false])('V1 create and E1 confirm preserve different purposes (E1 first: %s)', async e1First => {
  await withIntentSchema(process.env.TEST_DATABASE_URL, async db => {
    const { active, manager, staff, id, customerId } = await meeting(db, 'E1');
    const ordinary = new JobCardService(new PostgresJobCardRepository(db));
    await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
    await active.execute(staff, id, { ...command(await active.read(staff, id), 'DECLARE'),
      meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Customer' });
    const confirm = { ...command(await active.read(manager, id), 'CONFIRM'),
      plan: 'INDEPENDENT', purpose: 'Cihaz kurulumu' };
    const approve = () => active.execute(manager, id, confirm);
    const create = () => ordinary.create(staff, {
      type: 'SALES_MEETING', engagementKind: 'CUSTOMER_VISIT', title: 'Tarayıcı', assignedTo: staff.id, customerId,
      scheduledAt: '2099-01-15T09:00:00.000Z', description: null, contactId: null, dueDate: null,
      priority: 'normal', clientActionId: randomUUID(),
    });
    const outcomes = await race(db, customerId, e1First ? approve : create, e1First ? create : approve);
    for (const outcome of outcomes) if (outcome.status === 'rejected') throw outcome.reason;
    const apply = command(await active.read(staff, id), 'APPLY');
    expect(await active.execute(staff, id, apply)).toMatchObject({ phase: 'APPLIED' });
    expect((await db.query(`SELECT title FROM job_cards WHERE customer_id=$1 AND title=ANY($2::text[])
      ORDER BY title COLLATE "C"`, [customerId, ['Cihaz kurulumu', 'Tarayıcı']])).rows)
      .toEqual([{ title: 'Cihaz kurulumu' }, { title: 'Tarayıcı' }]);
    expect((await db.query('SELECT count(*)::int AS n FROM visit_cycles')).rows).toEqual([{ n: 0 }]);
  });
}, 30000);
