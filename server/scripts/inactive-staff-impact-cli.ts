import { Pool } from 'pg';
import { inactiveStaffImpact } from './inactive-staff-impact.js';
import {
  parseTestDatabaseUrl, validateTestDatabaseCredentials, validateTestDatabaseHost,
  validateTestDatabaseIdentity, normalizeHostname,
} from './test-env-contract.js';

async function main() {
  if (process.argv.length !== 2) throw new Error('No arguments accepted');
  const db = parseTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  validateTestDatabaseHost(db, { ci: false });
  validateTestDatabaseIdentity(db, { ci: false });
  validateTestDatabaseCredentials(db);
  if (new URL(db.raw).search) throw new Error('No connection overrides');
  const pool = new Pool({
    host: normalizeHostname(db.host), port: Number(db.port), database: db.databaseName,
    user: db.username, password: db.password, max: 1, connectionTimeoutMillis: 5000,
    options: '-c default_transaction_read_only=on -c search_path=public',
  });
  try {
    process.stdout.write(JSON.stringify(await inactiveStaffImpact(pool)) + '\n');
  } finally { await pool.end(); }
}

main().catch(() => {
  process.stderr.write('Inactive Staff impact unavailable. Check the isolated test database and schema.\n');
  process.exitCode = 1;
});
