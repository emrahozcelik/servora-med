import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { PoolClient } from 'pg';
import { retireStaffIdentity } from '../../people/retire-identity.js';
import { addressDigest, departureNameSql } from '../../people/address-reservation.js';
import { RestorePostgresError } from './postgres.js';

type Exit = {
  id: string; org: string; staff: string; actor: string; at: string;
  metadata: {
    alias: string; addressReservationVersion: number; addressDigest: string;
    responsibilitySummary: Record<string, number>;
  };
  version: number;
  photo: { id: string; at: string; previous: Record<string, unknown> } | null;
};

function invalid(): never {
  throw new RestorePostgresError('Staff recovery checkpoint or reconciliation failed', 'RESTORE_INTEGRITY_FAILED');
}

export function checkpoint(data: string) {
  return createHash('sha256').update(data).digest('hex');
}

// Counts plus ordered row fingerprints cover attribution, dates and totals.
// A restore behind on business operations needs roll-forward, not guessed transfers.
const historyTables = [
  'job_cards', 'job_card_assignment_history', 'job_card_accountability_facts',
  'job_card_activity_logs', 'job_card_sale_items', 'job_card_delivery_items',
  'weekly_reports', 'weekly_report_submissions', 'calendar_events', 'calendar_reminders',
  'job_card_meeting_submissions', 'job_card_meeting_submission_resolutions', 'customers',
] as const;

async function snapshot(client: PoolClient) {
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const history = [];
  const head = (await client.query('SELECT max(version) AS version FROM schema_migrations')).rows[0].version;
  for (const table of historyTables) {
    // Older, separately verified recovery catalogs predate some history tables.
    if (head < '087' && !(await client.query('SELECT to_regclass($1) AS relation', [table])).rows[0].relation) continue;
    const result = await client.query(
      `SELECT count(*) AS count, encode(sha256(convert_to(coalesce(string_agg(
         encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex'), '' ORDER BY t.id), ''), 'UTF8')), 'hex') AS digest
       FROM ${table} t`,
    );
    history.push([table, result.rows[0]]);
  }
  const identities = await client.query(
    `SELECT u.organization_id, u.id, u.role, u.is_active, u.version, u.password_hash = '!offboarded' AS offboarded,
            ${addressDigest('u', 'u.email')} AS fingerprint
       FROM users u ORDER BY u.organization_id, u.id`,
  );
  const exits = await client.query<Exit>(
    `SELECT e.id, e.organization_id AS org, e.subject_id AS staff, e.actor_user_id AS actor,
            e.created_at::text AS at, e.metadata, u.version,
            (SELECT jsonb_build_object('id', a.id, 'at', a.created_at::text, 'previous', a.old_value)
             FROM audit_events a WHERE a.organization_id = e.organization_id
               AND a.subject_type = 'USER' AND a.subject_id = e.subject_id
               AND a.event_type = 'USER_AVATAR_REMOVED' AND a.metadata->>'reason' = 'OFFBOARDING'
               AND a.created_at = e.created_at) AS photo
       FROM audit_events e
       LEFT JOIN users u ON u.organization_id = e.organization_id AND u.id = e.subject_id
      WHERE e.subject_type = 'USER' AND e.event_type = 'USER_OFFBOARDED'
        AND e.metadata ?| ARRAY['addressDigest','alias']
      ORDER BY e.organization_id, e.subject_id, e.id`,
  );
  const allocations = await client.query<{ id: string; org: string; source: string; holder: string }>(
    `SELECT id, organization_id AS org, metadata->>'reassignEmailFromUserId' AS source,
            subject_id AS holder, created_at::text AS at, actor_user_id AS actor
       FROM audit_events WHERE subject_type = 'USER' AND event_type = 'USER_CREATED'
        AND metadata ? 'reassignEmailFromUserId' ORDER BY id`,
  );
  // #739 also wrote !offboarded, but retained the actual address. Legacy
  // identities remain in the comparison above and cannot be replayed or
  // allocated. Every synthetic address still requires a matching exit.
  const retired = head < '081' ? { rows: [], rowCount: 0 } : await client.query(
    `SELECT u.id, u.organization_id AS org, u.email,
            u.name = ${departureNameSql} AND u.last_login_at IS NULL AND NOT u.must_change_password
            AND NOT EXISTS (SELECT FROM sessions WHERE user_id=u.id AND revoked_at IS NULL)
            AND NOT EXISTS (SELECT FROM user_avatars WHERE user_id=u.id)
            AND NOT EXISTS (SELECT FROM staff_profiles WHERE user_id=u.id AND
                 (phone IS NOT NULL OR region IS NOT NULL OR title IS NOT NULL OR manager_user_id IS NOT NULL))
            AND NOT EXISTS (SELECT FROM web_push_subscriptions s
                 LEFT JOIN web_push_deliveries d ON d.subscription_id=s.id
                 WHERE s.recipient_user_id=u.id AND (s.disabled_at IS NULL OR s.auth <> 'removed'
                   OR s.p256dh <> 'removed' OR s.endpoint <> 'removed:' || s.id::text OR d.state IN ('PENDING','CLAIMED')))
            AND NOT EXISTS (SELECT FROM audit_events WHERE subject_type='USER' AND subject_id=u.id
                 AND event_type='USER_CREATED' AND new_value ?| ARRAY['email','name']) AS cleaned
       FROM users u WHERE u.role = 'STAFF' AND NOT u.is_active AND u.password_hash = '!offboarded'
        AND u.email ~ '^retired-[0-9a-f-]{36}@staff[.]invalid$'`,
  );
  const sources = new Map(exits.rows.map(e => [e.staff, e]));
  const claims = new Map(allocations.rows.map(a => [a.source, a]));
  if (sources.size !== exits.rowCount || claims.size !== allocations.rowCount
      || sources.size !== retired.rowCount) invalid();
  for (const row of retired.rows) {
    const exit = sources.get(row.id);
    if (!row.cleaned || !exit || exit.org !== row.org || row.email !== exit.metadata.alias
        || !/^[0-9a-f]{64}$/.test(exit.metadata.addressDigest)
        || exit.version !== exit.metadata.addressReservationVersion + Number(claims.has(row.id))) invalid();
  }
  for (const claim of claims.values()) {
    if (sources.get(claim.source)?.org !== claim.org || claim.source === claim.holder
        || !identities.rows.some(u => u.id === claim.holder && u.organization_id === claim.org)) invalid();
  }
  const attribution = await client.query(
    `SELECT count(*) AS count, encode(sha256(convert_to(coalesce(string_agg(
       concat_ws(':', id, organization_id, subject_id, event_type, actor_user_id, created_at), ',' ORDER BY id), ''), 'UTF8')), 'hex') AS digest
       FROM audit_events WHERE subject_type IN ('USER', 'STAFF_PROFILE')`,
  );
  return JSON.stringify({ format: 1, head, attribution: attribution.rows[0], identities: checkpoint(JSON.stringify(identities.rows)), exits: exits.rows, allocations: allocations.rows, history });
}

// Run independently on a frozen source or trusted recovery replica. A stale
// file must not be able to supply its own expected digest.
export async function capturePeopleLedger(client: PoolClient) {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    return await snapshot(client);
  } finally {
    await client.query('ROLLBACK');
  }
}

export async function reconcilePeople(client: PoolClient, path?: string, expected?: string,
  archive?: () => Promise<{ data: string; expected: string }>) {
  let verified: { data: string; expected: string } | undefined;
  if (archive) {
    if (path || expected) invalid();
    try { verified = await archive(); } catch { invalid(); }
    expected = verified.expected;
  }
  await client.query('BEGIN');
  try {
    if ((!path && !verified) || !expected || !/^[a-f0-9]{64}$/.test(expected)) invalid();
    const data = verified?.data ?? await readFile(path!, 'utf8');
    if (checkpoint(data) !== expected) invalid();
    const ledger = JSON.parse(data) as { format: number; exits: Exit[] };
    if (ledger.format !== 1 || !Array.isArray(ledger.exits)) invalid();
    for (const exit of ledger.exits) {
      const { staff, org, metadata } = exit;
      const current = await client.query(
        `SELECT u.role, u.version, u.is_active, u.email = $3 AS alias_matches,
                ${addressDigest('u', 'u.email')} = $4 AS address_matches
           FROM users u WHERE u.organization_id = $1 AND u.id = $2 FOR UPDATE`,
        [org, staff, metadata.alias, metadata.addressDigest],
      );
      const user = current.rows[0];
      if (!user || user.role !== 'STAFF' || user.version > exit.version
          || !(user.alias_matches || user.address_matches)) invalid();
      await retireStaffIdentity(client, org, staff, new Date(exit.at), { alias: metadata.alias, version: exit.version });
      if (exit.photo) {
        await client.query(
          `INSERT INTO audit_events (id, organization_id, actor_user_id, subject_type, subject_id, event_type,
                                     old_value, metadata, created_at)
           VALUES ($1, $2, $3, 'USER', $4, 'USER_AVATAR_REMOVED', $5, '{"reason":"OFFBOARDING"}', $6)
           ON CONFLICT (id) DO NOTHING`,
          [exit.photo.id, org, exit.actor, staff, exit.photo.previous, exit.photo.at],
        );
      }
      await client.query(
        `INSERT INTO audit_events (id, organization_id, actor_user_id, subject_type, subject_id, event_type,
                                   old_value, new_value, metadata, created_at)
         VALUES ($1, $2, $3, 'USER', $4, 'USER_OFFBOARDED',
                 '{"role":"STAFF","isActive":true}', '{"role":"STAFF","isActive":false}', $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [exit.id, org, exit.actor, staff, metadata, exit.at],
      );
    }
    // Includes holder IDs and fingerprints. Never create an account from a
    // journal, copy credentials or select the current holder by email.
    if (checkpoint(await snapshot(client)) !== expected) invalid();
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    invalid();
  }
}
