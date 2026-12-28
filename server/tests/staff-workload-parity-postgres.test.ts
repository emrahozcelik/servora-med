import { describe, expect, it } from 'vitest';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { parseJobCardListQuery } from '../src/modules/job-cards/workspace-query.js';
import { PostgresReportsRepository } from '../src/modules/reports/repository.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

const url = process.env.TEST_DATABASE_URL;
const requestTime = new Date('2026-08-19T21:00:00Z'); // midnight Aug 20 in Istanbul

describe.skipIf(!url)('Staff workload drill-down', () => {
  it('matches all five summary counts and every paginated id at one organization-local instant', async () => {
    await withIntentSchema(url, async pool => {
      const organizationId = await insertProofOrg(pool, 'Workload');
      await pool.query("UPDATE organizations SET timezone = 'Europe/Istanbul' WHERE id = $1", [organizationId]);
      const manager = await insertProofUser(pool, organizationId, 'MANAGER');
      const staff = await insertProofUser(pool, organizationId, 'STAFF');
      const other = await insertProofUser(pool, organizationId, 'STAFF');
      await pool.query('INSERT INTO staff_profiles (organization_id, user_id) VALUES ($1, $2)', [organizationId, staff]);
      const customer = (await pool.query<{ id: string }>(
        "INSERT INTO customers (organization_id, name, customer_type, status) VALUES ($1, 'Klinik', 'clinic', 'active') RETURNING id",
        [organizationId],
      )).rows[0]!.id;
      const rows = await pool.query<{ title: string; id: string }>(`
        WITH fixture(name, status, kind, due, approval) AS (VALUES
          ('new', 'NEW', 'GENERAL_TASK', '2026-08-19', NULL),
          ('accepted', 'ACCEPTED', 'GENERAL_TASK', '2026-08-20', NULL),
          ('working', 'IN_PROGRESS', 'GENERAL_TASK', NULL, NULL),
          ('sale', 'NEW', 'SALE', NULL, NULL),
          ('waiting', 'WAITING_APPROVAL', 'GENERAL_TASK', '2026-08-19', NULL),
          ('weekly-wait', 'WAITING_APPROVAL', 'WEEKLY_REPORT', '2026-08-19', NULL),
          ('revision', 'REVISION_REQUESTED', 'GENERAL_TASK', '2026-08-19', NULL),
          ('weekly-revision', 'REVISION_REQUESTED', 'WEEKLY_REPORT', NULL, NULL),
          ('before', 'COMPLETED', 'GENERAL_TASK', '2026-08-11', '2026-07-31T20:59:59.999Z'),
          ('first', 'COMPLETED', 'GENERAL_TASK', '2026-07-30', '2026-07-31T21:00:00Z'),
          ('last', 'COMPLETED', 'GENERAL_TASK', NULL, '2026-08-31T20:59:59.999Z'),
          ('next', 'COMPLETED', 'GENERAL_TASK', NULL, '2026-08-31T21:00:00Z'),
          ('weekly-done', 'COMPLETED', 'WEEKLY_REPORT', NULL, '2026-08-09T12:00:00Z'),
          ('other', 'NEW', 'GENERAL_TASK', '2026-08-19', NULL)
        )
        INSERT INTO job_cards (organization_id, title, status, type, assigned_to, created_by, due_date, customer_id,
          accepted_at, accepted_by, started_at, staff_completed_at, staff_completed_by,
          revision_requested_at, revision_requested_by, revision_reason, manager_approved_at, manager_approved_by)
        SELECT $1, name, status, kind, CASE WHEN name = 'other' THEN $4::uuid ELSE $2::uuid END,
          $3, due::date, CASE WHEN kind = 'SALE' THEN $5::uuid END, CASE WHEN status <> 'NEW' THEN '2026-07-15'::timestamptz END,
          CASE WHEN status <> 'NEW' THEN $2::uuid END,
          CASE WHEN status NOT IN ('NEW','ACCEPTED') THEN '2026-07-16'::timestamptz END,
          CASE WHEN submitted THEN '2026-07-17'::timestamptz END, CASE WHEN submitted THEN $2::uuid END,
          CASE WHEN status = 'REVISION_REQUESTED' THEN '2026-07-18'::timestamptz END,
          CASE WHEN status = 'REVISION_REQUESTED' THEN $3::uuid END,
          CASE WHEN status = 'REVISION_REQUESTED' THEN 'Eksik' END,
          approval::timestamptz, CASE WHEN approval IS NOT NULL THEN $3::uuid END
        FROM (SELECT *, status IN ('WAITING_APPROVAL','REVISION_REQUESTED','COMPLETED') AS submitted FROM fixture) f
        RETURNING title, id`, [organizationId, staff, manager, other, customer]);
      const ids = new Map(rows.rows.map(row => [row.title, row.id]));
      const reports = new PostgresReportsRepository(pool);
      const jobs = new JobCardService(new PostgresJobCardRepository(pool), () => requestTime);
      const actor = { id: manager, organizationId, role: 'MANAGER' as const };
      const query = parseJobCardListQuery({ assignedTo: staff, status: 'openWork' });
      expect((await jobs.list({ ...actor, role: 'STAFF', id: other }, query)).total).toBe(0);
      expect((await jobs.list({ ...actor, organizationId: await insertProofOrg(pool, 'Other') }, query)).total).toBe(0);

      for (const includeSaleCapability of [true, false]) {
        if (!includeSaleCapability) await pool.query('UPDATE users SET is_active = false WHERE id = $1', [staff]);
        const summary = await reports.getOne({ organizationId, staffUserId: staff, requestTime,
          requestedRange: null, includeSaleCapability });
        const cases = [
          ['openJobCards', { status: 'openWork' }, ['new', 'accepted', 'working', ...(includeSaleCapability ? ['sale'] : [])]],
          ['waitingApproval', { status: 'WAITING_APPROVAL' }, ['waiting', 'weekly-wait']],
          ['revisionRequested', { status: 'REVISION_REQUESTED' }, ['revision', 'weekly-revision']],
          ['completedInPeriod', { status: 'completedThisMonth' }, ['first', 'last']],
          ['overdueJobCards', { overdue: 'true' }, ['new', 'waiting', 'revision']],
        ] as const;
        for (const [counter, filter, expected] of cases) {
          expect(summary?.counters[counter]).toBe(expected.length);
          const actual: string[] = [];
          for (let offset = 0; offset < expected.length; offset++) {
            const page = await jobs.list(actor, { ...parseJobCardListQuery({
              assignedTo: staff, ...filter, limit: '1', offset: String(offset),
            }), includeSaleCapability });
            expect(page.total).toBe(summary?.counters[counter]);
            actual.push(...page.items.map(item => item.id));
          }
          expect(actual.sort()).toEqual(expected.map(name => ids.get(name)).sort());
        }
      }
    });
  });
});
