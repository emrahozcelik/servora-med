import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

import { readDatabaseUrl } from '../config.js';
import { PostgresMigrationStore } from './index.js';
import { runMigrations } from './migrate-runner.js';
import { provisionFreshInstallation } from './fresh-install.js';
import { assertPreparationRelease } from './platform-access.js';

assertPreparationRelease();

const {
  DATABASE_URL, MIGRATION_DATABASE_URL, MIGRATION_EXPECTED_DATABASE,
  MIGRATION_EXPECTED_LOGIN, MIGRATION_OWNER_ROLE, MIGRATION_EXPECTED_IDENTITY,
} = process.env;
const identityFields = [MIGRATION_DATABASE_URL, MIGRATION_EXPECTED_DATABASE, MIGRATION_EXPECTED_LOGIN, MIGRATION_OWNER_ROLE, MIGRATION_EXPECTED_IDENTITY];
const controlled = process.env.SERVORA_CONTROLLED_MIGRATION === '1'
  || identityFields.some((value) => value !== undefined);
if (controlled && identityFields.some((value) => !value)) throw new Error('MIGRATION_IDENTITY_CONFIGURATION_INCOMPLETE');

const identity = controlled ? {
  database: MIGRATION_EXPECTED_DATABASE!,
  login: MIGRATION_EXPECTED_LOGIN!,
  owner: MIGRATION_OWNER_ROLE!,
  target: MIGRATION_EXPECTED_IDENTITY!,
} : undefined;
const pool = new Pool({
  connectionString: readDatabaseUrl(controlled ? MIGRATION_DATABASE_URL : DATABASE_URL),
  max: 1,
  connectionTimeoutMillis: 5_000,
  application_name: 'servora-med-migration',
});

try {
  const migrationsDirectory = fileURLToPath(new URL('./migrations/', import.meta.url));
  const store = new PostgresMigrationStore(pool, identity);
  if (process.argv.includes('--fresh-install')) {
    if (process.argv.length !== 3) throw new Error('FRESH_INSTALL_INVALID_ARGUMENTS');
    await provisionFreshInstallation(store, migrationsDirectory, process.env);
  } else {
    await runMigrations({ migrationsDirectory, store, requireOrderedPrefix: controlled });
  }
} finally {
  await pool.end();
}
