import type { PoolClient } from 'pg';

// SQL expressions below are fixed identifiers or bind slots. Never interpolate input values.
export const departureNameSql = `'Ayrılan personel · ' || left(encode(sha256(uuid_send(organization_id) || uuid_send(id)), 'hex'), 12)`;

export function addressDigest(user: 'u' | 'users', email: 'email' | '$3' | 'candidate.email' | 'u.email') {
  return `encode(sha256(uuid_send(${user}.id) || convert_to(lower(${email}), 'UTF8')), 'hex')`;
}

// One statement sees either the original owner, the committed reservation or
// the replacement owner. A source with no STAFF departure marker cannot allocate.
export const matchesAddress = `(lower(u.email) = candidate.email OR (
  u.role = 'STAFF' AND NOT u.is_active AND EXISTS (
    SELECT FROM audit_events departure
     WHERE departure.organization_id = u.organization_id
       AND departure.subject_type = 'USER' AND departure.subject_id = u.id
       AND departure.event_type = 'USER_OFFBOARDED'
       AND NOT EXISTS (
         SELECT FROM audit_events claim WHERE claim.organization_id = u.organization_id
           AND claim.subject_type = 'USER' AND claim.event_type = 'USER_CREATED'
           AND claim.metadata->>'reassignEmailFromUserId' = u.id::text
       )
       AND departure.metadata->>'addressDigest' = ${addressDigest('u', 'candidate.email')}
  )
))`;

// Serialize ordinary creators across tenants, including concurrent imports.
// Lock in stable order before taking the lookup snapshot. The existing unique
// index remains authoritative for actual addresses.
export async function lockCreationAddresses(client: PoolClient, emails: string[]) {
  await client.query(
    `SELECT pg_advisory_xact_lock(key) FROM (
       SELECT DISTINCT hashtextextended('people-email:' || lower(email), 0) AS key
       FROM unnest($1::text[]) AS candidate(email) ORDER BY key
     ) keys`, [emails],
  );
}

// Retain event IDs, dates, attribution and allocation links. Only the known
// identity fields are removed, never free text or customer evidence.
export async function scrubCreationIdentity(client: PoolClient, organizationId: string, userId: string) {
  await client.query(
    `UPDATE audit_events SET new_value = new_value - 'email' - 'name'
      WHERE organization_id = $1 AND subject_type = 'USER' AND subject_id = $2
        AND event_type = 'USER_CREATED' AND new_value ?| ARRAY['email','name']`,
    [organizationId, userId],
  );
}
