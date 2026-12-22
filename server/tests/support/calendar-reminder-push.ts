import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect } from 'vitest';

import { PostgresCalendarReminderWorkerRepository } from '../../src/modules/calendar/reminder-worker.js';
import { PostgresWebPushRepository } from '../../src/modules/web-push/repository.js';
import { MINUTE_MS, readDbBaseline } from './db-clock-baseline.js';

export async function projectReminderPushes(
  pool: Pool, organizationId: string, staffId: string, jobCardId: string, due: Date,
) {
  // Two devices receive the same reminder. Only one worker takes a lease.
  for (const device of ['a', 'b']) {
    await pool.query(`WITH s AS (
      INSERT INTO sessions(user_id, token_hash, expires_at)
      VALUES ($2, $3, now() + interval '1 day') RETURNING id)
      INSERT INTO web_push_subscriptions
        (organization_id, recipient_user_id, session_id, endpoint, endpoint_hash,
         p256dh, auth, vapid_public_key_fingerprint)
      SELECT $1, $2, s.id, $4, $3, 'test-key', 'test-auth', repeat('c',64) FROM s`,
    [organizationId, staffId, randomBytes(32).toString('hex'), 'https://example.invalid/' + staffId + '/' + device]);
  }
  const reminders = new PostgresCalendarReminderWorkerRepository(pool);
  const claim = (await reminders.claimDue(due, randomUUID(), new Date(+due + MINUTE_MS), 20))
    .find(row => row.jobCardId === jobCardId)!;
  expect(await reminders.project(claim, due, true)).not.toBeNull();
  const pushes = new PostgresWebPushRepository(pool);
  const [push] = await pushes.claimDueDeliveries({ limit: 1, at: await readDbBaseline(pool) });
  expect(push.notification).toMatchObject({ kind: 'calendar.reminder', entityId: jobCardId });
  const deliveries = async () => (await pool.query(
    'SELECT state, last_error_code, lease_token, lease_until FROM web_push_deliveries WHERE notification_id=$1 ORDER BY state',
    [push.notification.id])).rows;

  return deliveries;
}
