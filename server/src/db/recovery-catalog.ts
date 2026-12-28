import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { compareMigrationState, loadMigrationCatalog, type MigrationCatalog } from './migration-catalog.js';

import { matchesProfileHead, parseProfileDefinition, PROFILE_FILE } from './eng-gates.js';
import { PLATFORM_ACCESS_MARKER, platformContractHead } from './platform-access.js';

export function assertRecoveryTestContext(databaseUrl: string): void {
  const url = new URL(databaseUrl);
  const ci = process.env.CI === 'true';
  // The existing local-CI service lives on its isolated Docker network.
  const hostAllowed = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || (ci && url.hostname === 'servora-localci-pg');
  const databaseAllowed = /^\/servora_med_(?:test_|recovery_)[A-Za-z0-9_]+$/.test(url.pathname)
    || (ci && url.pathname === '/servora_med_test');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.password || !hostAllowed || !databaseAllowed) {
    throw new Error('RECOVERY_TEST_CONTEXT_INVALID');
  }
}

/**
 * Releases packaged before the migration inventory fix shipped the source
 * tree's placeholder `.gitkeep` (one newline byte) in the migrations
 * directory. Those installed releases and their content manifests are not
 * rewritten, so recovery accepts exactly that file: bound by its own manifest
 * line, with that exact digest, as a protected regular file. Any other
 * non-SQL entry, changed bytes, a missing or duplicate binding, a symlink or
 * a writable file still fails closed.
 */
const LEGACY_PLACEHOLDER = '.gitkeep';
const LEGACY_PLACEHOLDER_SHA256 = createHash('sha256').update('\n').digest('hex');
const LEGACY_PLACEHOLDER_MANIFEST_LINE =
  `f ./server/dist/db/migrations/${LEGACY_PLACEHOLDER} ${LEGACY_PLACEHOLDER_SHA256}`;

/** Recovery uses the existing root-installed release/content markers, never a
 * manifest head, a SHA-shaped string, or a guessed prefix of today's catalog.
 * This is an operator/host trust boundary, not proof of migration execution order.
 */
export async function loadInstalledRecoveryCatalog(releaseSha: string): Promise<{
  releaseSha: string; artifactSha256: string; catalog: MigrationCatalog; platformAccess: boolean;
  profile?: ReturnType<typeof parseProfileDefinition>;
}> {
  if (!/^[0-9a-f]{40}$/.test(releaseSha)) throw new Error('RECOVERY_RELEASE_INVALID');
  let releasesRoot = '/opt/servora-med/releases';
  let owner = 0;
  // A fixture root is available only in the canonical, isolated test context.
  if (process.env.NODE_ENV === 'test' && process.env.TEST_DATABASE_URL && process.env.RECOVERY_RELEASES_ROOT) {
    assertRecoveryTestContext(process.env.TEST_DATABASE_URL);
    releasesRoot = process.env.RECOVERY_RELEASES_ROOT;
    owner = process.getuid!();
  }
  if (!path.isAbsolute(releasesRoot)) throw new Error('RECOVERY_RELEASE_ROOT_INVALID');
  const release = path.join(releasesRoot, releaseSha);
  async function protectedEntry(file: string, directory: boolean, marker = false) {
    const info = await lstat(file);
    if (info.isSymbolicLink() || info.uid !== owner || (info.mode & 0o022) !== 0
      || (directory ? !info.isDirectory() : !info.isFile())
      || (marker && (info.mode & 0o777) !== 0o600)) throw new Error('RECOVERY_RELEASE_UNTRUSTED');
  }
  if (releasesRoot === '/opt/servora-med/releases') {
    for (const directory of ['/opt', '/opt/servora-med']) await protectedEntry(directory, true);
  }
  // No symlink or writable component below the fixed release root.
  for (const directory of [releasesRoot, release, path.join(release, 'server'),
    path.join(release, 'server/dist'), path.join(release, 'server/dist/db'),
    path.join(release, 'server/dist/db/migrations')]) await protectedEntry(directory, true);
  const artifactMarker = path.join(release, '.servora-release-artifact.sha256');
  const contentMarker = path.join(release, '.servora-release-content.sha256');
  await protectedEntry(artifactMarker, false, true);
  await protectedEntry(contentMarker, false, true);
  const artifactSha256 = await readFile(artifactMarker, 'utf8');
  if (!/^[0-9a-f]{64}\n$/.test(artifactSha256)) throw new Error('RECOVERY_ARTIFACT_BINDING_INVALID');
  const directory = path.join(release, 'server/dist/db/migrations');
  const hashes = new Map<string, string>();
  const content = (await readFile(contentMarker, 'utf8')).split('\n');
  const platformFile = `./server/dist/db/${PLATFORM_ACCESS_MARKER}`;
  const platformPath = path.join(release, platformFile);
  const platformLines = content.filter((line) => line.split(' ')[1] === platformFile);
  const markerPresent = await lstat(platformPath).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (platformLines.length > 1 || markerPresent !== (platformLines.length === 1)) {
    throw new Error('RECOVERY_PLATFORM_ACCESS_BINDING_INVALID');
  }
  let platformHead: string | undefined;
  if (markerPresent) {
    await protectedEntry(platformPath, false);
    const data = await readFile(platformPath, 'utf8');
    const digest = createHash('sha256').update(data).digest('hex');
    platformHead = data.endsWith('\n') ? platformContractHead(data.slice(0, -1)) : undefined;
    if (!platformHead || platformLines[0] !== `f ${platformFile} ${digest}`) {
      throw new Error('RECOVERY_PLATFORM_ACCESS_BINDING_INVALID');
    }
  }
  // Restore authenticates the selected release independently of any live
  // host profile. A missing definition must not downgrade a bound release.
  const profileFile = './server/dist/db/' + PROFILE_FILE;
  const profilePath = path.join(release, profileFile);
  const profileLines = content.filter(line => line.split(' ')[1] === profileFile);
  const info = await lstat(profilePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  let profile: ReturnType<typeof parseProfileDefinition> | undefined;
  if (info || profileLines.length) {
    if (!info || profileLines.length !== 1
      || info.size > 8192 || ![0o640, 0o644].includes(info.mode & 0o7777)) {
      throw new Error('RECOVERY_PROFILE_BINDING_INVALID');
    }
    await protectedEntry(profilePath, false);
    const bytes = await readFile(profilePath);
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (profileLines[0] !== `f ${profileFile} ${digest}`) throw new Error('RECOVERY_PROFILE_BINDING_INVALID');
    profile = parseProfileDefinition(bytes.toString('utf8'));
    if (!matchesProfileHead(profile.profileVersion, platformHead)) throw new Error('RECOVERY_PROFILE_BINDING_INVALID');
  }
  let legacyPlaceholderBound = false;
  for (const line of content) {
    if (!line.includes('./server/dist/db/migrations/')) continue;
    if (line === LEGACY_PLACEHOLDER_MANIFEST_LINE) {
      if (legacyPlaceholderBound) throw new Error('RECOVERY_CATALOG_BINDING_INVALID');
      legacyPlaceholderBound = true;
      continue;
    }
    const match = /^f \.\/server\/dist\/db\/migrations\/([^/\s]+\.sql) ([0-9a-f]{64})$/.exec(line);
    if (!match || hashes.has(match[1]!)) throw new Error('RECOVERY_CATALOG_BINDING_INVALID');
    hashes.set(match[1]!, match[2]!);
  }
  const filenames = await readdir(directory);
  if (filenames.length !== hashes.size + (legacyPlaceholderBound ? 1 : 0)) {
    throw new Error('RECOVERY_CATALOG_BINDING_INVALID');
  }
  for (const filename of filenames) {
    const file = path.join(directory, filename);
    await protectedEntry(file, false);
    const digest = createHash('sha256').update(await readFile(file)).digest('hex');
    if (filename === LEGACY_PLACEHOLDER) {
      if (!legacyPlaceholderBound || digest !== LEGACY_PLACEHOLDER_SHA256) {
        throw new Error('RECOVERY_CATALOG_BINDING_INVALID');
      }
      continue;
    }
    if (hashes.get(filename) !== digest) throw new Error('RECOVERY_CATALOG_BINDING_INVALID');
  }
  const catalog = await loadMigrationCatalog(directory);
  if (!catalog.head) throw new Error('RECOVERY_CATALOG_EMPTY');
  if (platformHead !== undefined && catalog.head.version !== platformHead) {
    throw new Error('RECOVERY_PLATFORM_ACCESS_BINDING_INVALID');
  }
  return { releaseSha, artifactSha256: artifactSha256.trim(), catalog, platformAccess: markerPresent, profile };
}

export function assertExactRecoveryVersions(versions: readonly string[], catalog: MigrationCatalog, expectedHead: string): string {
  if (!catalog.head || catalog.head.version !== expectedHead) throw new Error('RECOVERY_CATALOG_HEAD_MISMATCH');
  const state = compareMigrationState(catalog, versions);
  if (state.status !== 'COMPATIBLE') throw new Error(`RECOVERY_HISTORY_${state.status}`);
  return catalog.head.version;
}

export async function assertExactRecoveryHistory(pool: Pick<Pool, 'query'>, catalog: MigrationCatalog, expectedHead: string): Promise<string> {
  const history = await pool.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version ASC');
  return assertExactRecoveryVersions(history.rows.map((row) => row.version), catalog, expectedHead);
}
