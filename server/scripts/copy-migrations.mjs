import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** Same convention as MigrationCatalog (`NNN_description.sql`). */
const CANONICAL_MIGRATION = /^\d{3}_[A-Za-z0-9_]+\.sql$/;

/**
 * Copies exactly the canonical SQL migrations into dist. The source may hold
 * nothing else, a reused dist never keeps a removed or renamed migration, and
 * the copied inventory must equal the source by name and bytes. A release's
 * migrations directory is bound file by file by the BR7 recovery catalog, so
 * a stray entry here would make every installed release unrecoverable.
 */
export async function copyMigrations(sourceDirectory, destinationDirectory) {
  const entries = await readdir(sourceDirectory, { withFileTypes: true });
  const invalid = entries
    .filter((entry) => !entry.isFile() || !CANONICAL_MIGRATION.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  if (invalid.length > 0) {
    throw new Error(`MIGRATION_SOURCE_INVALID: ${invalid.join(', ')}`);
  }
  const names = entries.map((entry) => entry.name).sort();
  await rm(destinationDirectory, { recursive: true, force: true });
  await mkdir(destinationDirectory, { recursive: true });
  for (const name of names) {
    await copyFile(`${sourceDirectory}/${name}`, `${destinationDirectory}/${name}`);
  }
  const copied = (await readdir(destinationDirectory)).sort();
  if (copied.length !== names.length || copied.some((name, index) => name !== names[index])) {
    throw new Error('MIGRATION_INVENTORY_MISMATCH');
  }
  for (const name of names) {
    const [source, destination] = await Promise.all([
      readFile(`${sourceDirectory}/${name}`),
      readFile(`${destinationDirectory}/${name}`),
    ]);
    if (!source.equals(destination)) throw new Error(`MIGRATION_INVENTORY_MISMATCH: ${name}`);
  }
  return names;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { PLATFORM_ACCESS_MARKER } = await import('../dist/db/platform-access.js');
  const { PROFILE_FILE } = await import('../dist/db/eng-gates.js');
  await rm(new URL(`../dist/db/${PROFILE_FILE}`, import.meta.url), { force: true });
  // A preparation release never carries an activation marker, including in a reused dist.
  await rm(new URL(`../dist/db/${PLATFORM_ACCESS_MARKER}`, import.meta.url), { force: true });
  await copyMigrations(
    fileURLToPath(new URL('../src/db/migrations', import.meta.url)),
    fileURLToPath(new URL('../dist/db/migrations', import.meta.url)),
  );
}
