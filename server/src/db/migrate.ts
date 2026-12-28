import { userInfo } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

import { readDatabaseUrl } from '../config.js';
import { PostgresMigrationStore } from './index.js';
import { runMigrations } from './migrate-runner.js';
import { provisionFreshInstallation } from './fresh-install.js';
import { installedRelease } from './eng-host.js';
import { loadMigrationCatalog } from './migration-catalog.js';
import { assertReleaseCatalog, migrationIdentity } from './eng-gates.js';

const release = installedRelease('migration');
const account = release.kind === 'legacy' ? undefined : userInfo();
if (account && (account.uid === 0 || account.uid !== process.getuid?.())) throw new Error('MIGRATION_OS_USER_INVALID');
const identity = migrationIdentity(release, process.env, account?.username ?? '');
const controlled = Boolean(identity);
const { DATABASE_URL, MIGRATION_DATABASE_URL } = process.env;
const pool = new Pool({
  connectionString: readDatabaseUrl(controlled ? MIGRATION_DATABASE_URL : DATABASE_URL),
  max: 1,
  connectionTimeoutMillis: 5_000,
  application_name: 'servora-med-migration',
});

try {
  const migrationsDirectory = fileURLToPath(new URL('./migrations/', import.meta.url));
  if (controlled) {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    assertReleaseCatalog(release, catalog.entries.map(entry => entry.version));
  }
  const store = new PostgresMigrationStore(pool, identity, () => {
    if (!isDeepStrictEqual(release, installedRelease('migration'))) throw new Error('ENG_MIGRATION_PROFILE_CHANGED');
  });
  if (process.argv.includes('--fresh-install')) {
    if (process.argv.length !== 3) throw new Error('FRESH_INSTALL_INVALID_ARGUMENTS');
    await provisionFreshInstallation(store, migrationsDirectory, process.env);
  } else {
    await runMigrations({ migrationsDirectory, store, requireOrderedPrefix: controlled });
  }
} finally {
  await pool.end();
}
