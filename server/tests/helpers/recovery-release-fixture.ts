import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PLATFORM_ACCESS_MARKER, platformContractMarker } from '../../src/db/platform-access.js';
import type { MigrationCatalog } from '../../src/db/migration-catalog.js';

/** Synthetic operator-installed catalog fixture; not production authenticity evidence. */
export function createRecoveryReleaseFixture(root: string, sha: string, entries: MigrationCatalog['entries'], platformAccess = false) {
  const release = path.join(root, sha);
  const directory = path.join(release, 'server/dist/db/migrations');
  // A developer's umask must not accidentally make the synthetic release
  // group-writable and bypass the fixture's intended trust checks.
  for (const dir of [root, release, path.join(release, 'server'), path.join(release, 'server/dist'),
    path.join(release, 'server/dist/db'), directory]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const lines: string[] = [];
  for (const entry of entries) {
    const bytes = readFileSync(entry.path); writeFileSync(path.join(directory, entry.filename), bytes, { mode: 0o644 });
    lines.push(`f ./server/dist/db/migrations/${entry.filename} ${createHash('sha256').update(bytes).digest('hex')}`);
  }
  if (platformAccess) {
    const version = platformContractMarker(entries.at(-1)?.version);
    if (!version) throw new Error('Synthetic release requires a reviewed platform contract');
    const marker = version + '\n';
    writeFileSync(path.join(directory, '..', PLATFORM_ACCESS_MARKER), marker, { mode: 0o644 });
    lines.push(`f ./server/dist/db/${PLATFORM_ACCESS_MARKER} ${createHash('sha256').update(marker).digest('hex')}`);
  }
  for (const name of ['.servora-release-content.sha256', '.servora-release-artifact.sha256']) {
    writeFileSync(path.join(release, name), name.includes('content') ? lines.join('\n') + '\n' : 'b'.repeat(64) + '\n');
    chmodSync(path.join(release, name), 0o600);
  }
  return directory;
}
