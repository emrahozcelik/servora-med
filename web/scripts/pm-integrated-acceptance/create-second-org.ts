/**
 * Creates a second isolated organization with its own MANAGER and STAFF users
 * for multi-organization isolation negative tests.
 *
 * Note: `PostgresSetupRepository.createOrganizationWithUsers` in
 * `server/src/modules/auth/setup.ts` enforces `COUNT(*) FROM users == 0`
 * (single-tenant initial bootstrap guard), so this helper creates Org 2
 * directly in a single transaction with the same table layout (`organizations`,
 * `users`, `staff_profiles`) using `hashPassword` / `validateNewPassword` from
 * `server/src/modules/auth/crypto.ts`.
 *
 * Idempotent: if `org2ManagerEmail` and `org2StaffEmail` already exist, returns
 * their existing organization and user IDs without modifying credentials.
 */
import { createRequire } from 'node:module';
import { hashPassword, validateNewPassword } from '../../../server/src/modules/auth/crypto.js';

const require = createRequire(import.meta.url);
const { Pool } = require('../../../server/node_modules/pg') as typeof import('pg');

type Org2Input = {
  organizationName: string;
  managerName: string;
  managerEmail: string;
  managerPassword: string;
  staffName: string;
  staffEmail: string;
  staffPassword: string;
};

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function main() {
  const databaseUrl = requireEnv('DATABASE_URL');
  const input: Org2Input = {
    organizationName: process.env.ORG2_NAME?.trim() || 'İkinci Diş Deposu (Acceptance Org 2)',
    managerName: process.env.ORG2_MANAGER_NAME?.trim() || 'Org2 Müdür',
    managerEmail: requireEnv('ORG2_MANAGER_EMAIL').toLowerCase(),
    managerPassword: requireEnv('ORG2_MANAGER_PASSWORD'),
    staffName: process.env.ORG2_STAFF_NAME?.trim() || 'Org2 Saha Personeli',
    staffEmail: requireEnv('ORG2_STAFF_EMAIL').toLowerCase(),
    staffPassword: requireEnv('ORG2_STAFF_PASSWORD'),
  };

  validateNewPassword(input.managerPassword);
  validateNewPassword(input.staffPassword);

  const pool = new Pool({ connectionString: databaseUrl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Defence in depth: the caller already ran guardAcceptanceTarget(); refuse
    // direct inserts unless this connection is the marked acceptance database.
    const token = requireEnv('PM_ACCEPTANCE_TOKEN');
    const marker = await client.query<{ comment: string | null; port: number }>(
      `SELECT shobj_description(d.oid, 'pg_database') AS comment, inet_server_port() AS port
         FROM pg_database d WHERE d.datname = current_database()`,
    );
    if (marker.rows[0]?.comment !== `servora-pm-acceptance:${token}` || marker.rows[0]?.port === 5432) {
      throw new Error('ACCEPTANCE_DB_IDENTITY: refusing to create an organization outside the acceptance database');
    }
    const existing = await client.query<{ id: string; organization_id: string; role: string; email: string }>(
      `SELECT id, organization_id, role, email
         FROM users
        WHERE lower(email) = ANY($1::text[])`,
      [[input.managerEmail, input.staffEmail]],
    );
    if (existing.rows.length > 0) {
      const mgr = existing.rows.find((r) => r.email.toLowerCase() === input.managerEmail);
      const stf = existing.rows.find((r) => r.email.toLowerCase() === input.staffEmail);
      if (!mgr || !stf || mgr.organization_id !== stf.organization_id) {
        throw new Error('Existing Org 2 users are in an inconsistent state.');
      }
      await client.query('COMMIT');
      console.log(JSON.stringify({
        created: false,
        organizationId: mgr.organization_id,
        managerId: mgr.id,
        staffId: stf.id,
      }));
      return;
    }

    const [managerHash, staffHash] = await Promise.all([
      hashPassword(input.managerPassword),
      hashPassword(input.staffPassword),
    ]);

    const orgRes = await client.query<{ id: string }>(
      `INSERT INTO organizations (name, timezone)
       VALUES ($1, 'Europe/Istanbul')
       RETURNING id`,
      [input.organizationName],
    );
    const organizationId = orgRes.rows[0]!.id;

    const mgrRes = await client.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role, must_change_password)
       VALUES ($1, $2, $3, $4, 'MANAGER', false)
       RETURNING id`,
      [organizationId, input.managerName, input.managerEmail, managerHash],
    );
    const managerId = mgrRes.rows[0]!.id;

    const stfRes = await client.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role, must_change_password)
       VALUES ($1, $2, $3, $4, 'STAFF', false)
       RETURNING id`,
      [organizationId, input.staffName, input.staffEmail, staffHash],
    );
    const staffId = stfRes.rows[0]!.id;

    await client.query(
      `INSERT INTO staff_profiles (organization_id, user_id, title, phone, region, manager_user_id)
       VALUES ($1, $2, 'Org2 Saha Personeli', NULL, NULL, $3)`,
      [organizationId, staffId, managerId],
    );

    await client.query('COMMIT');
    console.log(JSON.stringify({
      created: true,
      organizationId,
      managerId,
      staffId,
    }));
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
