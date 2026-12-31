import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadMigrationCatalog } from '../../src/db/migration-catalog.js';

// Historical fixtures install their own ledger. Current scenarios must run the
// actual numbered migration, never the pending DDL on top of it.
export async function withEngCatalog(profile: string, run: (directory: string) => Promise<void>) {
  const migrations = fileURLToPath(new URL('../../src/db/migrations/', import.meta.url));
  if (profile === 'current') return run(migrations);
  const directory = await mkdtemp(join(tmpdir(), 'eng-089-'));
  try {
    const catalog = await loadMigrationCatalog(migrations);
    for (const entry of catalog.entries.slice(0, 89)) await copyFile(entry.path, join(directory, entry.filename));
    await run(directory);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
