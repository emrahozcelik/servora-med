import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inactiveStaffImpact } from '../scripts/inactive-staff-impact.js';
import { capturePeopleLedger } from '../src/modules/backup/restore/people.js';
import { matchesAddress } from '../src/modules/people/address-reservation.js';
import { withIntentSchema } from './support/lifecycle-intent-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const asOf = '2026-12-18T12:00:00+03:00';
const fixture = (file: string) => readFileSync(new URL('./support/pl-d6/' + file, import.meta.url), 'utf8');
const external = new Set(['S4-error', 'S4-security', 'S5', 'S7']);

describe.skipIf(!databaseUrl)('PL-D6 draft retention impact', () => {
  it('repeats the S1–S7 projection without losing history, live reservations or BR7 evidence', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const client = await pool.connect();
      try {
        const cases: { kind: string; result: string }[] = JSON.parse(fixture('cases.json'));
        expect(cases).toHaveLength(84);
        // Freeze the original simulation as an independent oracle. Never load expected decisions into SQL.
        const inputs = cases.map(({ result, ...input }) => input);
        await client.query(`
          CREATE TABLE fixture AS
          SELECT md5(n::text)::uuid id, n, v->>'kind' k, (v->>'start')::timestamptz t,
                 v->>'classification' cls, (v->>'hold_end')::timestamptz until_at,
                 v->>'dependency' dep, (v->>'document')::timestamptz doc
            FROM jsonb_array_elements($1) WITH ORDINALITY e(v,n)`, [JSON.stringify(inputs)]);
        await client.query(fixture('seed.sql'));
        const impact = await inactiveStaffImpact(pool);
        expect(impact).toMatchObject({
          identityChanges: 0, expectedWorkTotalDelta: 0, releasedByCleanup: 0, linked: { completedJobs: 8 },
        });
        const before = await capturePeopleLedger(client);
        const { exits, allocations } = JSON.parse(before);
        expect(exits).toHaveLength(2);
        expect(allocations).toHaveLength(1);
        const project = async () => {
          await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
          try {
            await client.query("SET LOCAL TIME ZONE 'Europe/Istanbul'");
            return (await client.query(fixture('impact.sql'), [asOf])).rows;
          } finally {
            await client.query('ROLLBACK');
          }
        };
        const rows = await project();
        expect(await project()).toEqual(rows);
        expect(rows.map(({ n, k, native, decision }) => ({ n, k, native, decision }))).toEqual(
          cases.map(({ kind, result }, i) => ({ n: i + 1, k: kind, native: !external.has(kind), decision: result })),
        );

        const retryMask = rows.filter(r => r.k === 'S4-retry' && r.decision === 'Alan ayıkla').map(r => r.id);
        expect(retryMask).toHaveLength(2);
        const retries = await client.query(`
          WITH projected AS (
            SELECT organization_id, user_id, client_action_id, operation_key, response_body - 'label' AS body
            FROM processed_actions WHERE id = ANY($1::uuid[])
          )
          SELECT body FROM projected JOIN processed_actions
          USING (organization_id, user_id, client_action_id, operation_key)
          WHERE status = 'completed' AND response_body ? 'label'`, [retryMask]);
        expect(retries.rows).toEqual([{ body: { result: 'ok' } }, { body: { result: 'ok' } }]);

        // Shadow only this connection's audit table. The application must still see the departure.
        const mask = rows.filter(r => r.k === 'S3' && r.decision === 'Alan ayıkla').map(r => r.id);
        expect(mask).toHaveLength(3);
        const reserved = exits.find((e: { staff: string }) => e.staff !== allocations[0].source);
        for (const { id } of [reserved, allocations[0]]) {
          expect(rows).toContainEqual(expect.objectContaining({ id, native: true, decision: 'Korumalı' }));
          expect(mask).not.toContain(id);
        }
        await client.query('CREATE TEMP TABLE mask AS SELECT unnest($1::uuid[]) AS id', [mask]);
        await client.query('CREATE TEMP VIEW original_audit AS SELECT * FROM audit_events');
        await client.query(`CREATE TEMP VIEW audit_events AS
          SELECT id, organization_id, actor_user_id, subject_type, subject_id, event_type, old_value, new_value,
                 CASE WHEN id IN (SELECT id FROM mask) THEN metadata - 'label' ELSE metadata END AS metadata,
                 created_at, actor_user_id_snapshot FROM original_audit`);
        expect((await client.query(`SELECT count(*)::int AS masked FROM audit_events
          WHERE id IN (SELECT id FROM mask) AND metadata = '{}'::jsonb`)).rows).toEqual([{ masked: 3 }]);
        const addresses = await client.query(`
          SELECT candidate.email FROM users u
          CROSS JOIN (VALUES ('reserved@example.test'), ('free@example.test')) candidate(email)
          WHERE ${matchesAddress}`);
        expect(addresses.rows).toEqual([{ email: 'reserved@example.test' }]);
        expect(await capturePeopleLedger(client)).toBe(before);
        await client.query(`CREATE OR REPLACE TEMP VIEW audit_events AS
          SELECT * FROM original_audit WHERE event_type <> 'USER_OFFBOARDED'`);
        await expect(capturePeopleLedger(client)).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
      } finally {
        client.release(true);
      }
    });
  }, 20_000);
});
