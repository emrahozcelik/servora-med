import {
  closeSync, constants, fchmodSync, fchownSync, fsyncSync, linkSync, lstatSync, openSync,
  readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLATFORM_ACCESS_MARKER } from './platform-access.js';
import { type HostRecord, parseHostRecord, PROFILE_FILE, resolveRelease, sha256 } from './eng-gates.js';

const directory = '/var/lib/servora-med-platform';
const live = join(directory, 'profile.json');
const releases = '/opt/servora-med/releases';
const db = dirname(fileURLToPath(import.meta.url));

function trustedDirectory(path: string) {
  if (path !== '/') trustedDirectory(dirname(path));
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== 0 || (info.mode & 0o022)) throw new Error('ENG_DIRECTORY_UNTRUSTED');
}

function protectedFile(path: string, host = false) {
  trustedDirectory(dirname(path));
  const stat = lstatSync(path);
  const mode = stat.mode & 0o7777;
  if (!stat.isFile() || stat.uid !== 0 || stat.size > 8192
    || (host ? mode !== 0o644 || stat.gid !== 0 : ![0o640, 0o644].includes(mode))) {
    throw new Error('ENG_FILE_UNTRUSTED');
  }
  return readFileSync(path, 'utf8');
}

function present(path: string) {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

export function installedRelease(purpose: 'runtime' | 'migration' = 'runtime') {
  const marker = join(db, PLATFORM_ACCESS_MARKER);
  const definition = join(db, PROFILE_FILE);
  if (present(directory)) trustedDirectory(directory);
  const root = realpathSync(join(db, '../../..'));
  return resolveRelease({
    marker: present(marker) ? protectedFile(marker) : undefined,
    definition: present(definition) ? protectedFile(definition) : undefined,
    host: present(live) ? protectedFile(live, true) : undefined,
    installedSha: dirname(root) === releases && db === join(root, 'server/dist/db') ? basename(root) : undefined,
    releaseSha: process.env.SERVORA_RELEASE_SHA,
  }, purpose);
}

function syncDirectory(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

// Only the root coordinator can read the release sidecars. Never give the
// runtime or isolated migration user access to these 0600 files.
function verifySidecars(record: HostRecord) {
  const root = join(releases, record.releaseSha);
  trustedDirectory(root);
  function sidecar(name: string) {
    const path = join(root, '.servora-release-' + name + '.sha256');
    const info = lstatSync(path);
    if (!info.isFile() || info.uid !== 0 || info.gid !== 0 || (info.mode & 0o7777) !== 0o600) {
      throw new Error('ENG_SIDECAR_UNTRUSTED');
    }
    return readFileSync(path, 'utf8');
  }
  if (sidecar('artifact') !== record.artifactSha256 + '\n') throw new Error('ENG_ARTIFACT_MISMATCH');
  const manifest = sidecar('content').split('\n');
  function bound(name: string) {
    const relative = './server/dist/db/' + name;
    const bytes = protectedFile(join(root, relative));
    const lines = manifest.filter(line => line.split(' ')[1] === relative);
    if (lines.length !== 1 || lines[0] !== 'f ' + relative + ' ' + sha256(bytes)) {
      throw new Error('ENG_CONTENT_MISMATCH');
    }
    return bytes;
  }
  resolveRelease({ marker: bound(PLATFORM_ACCESS_MARKER), definition: bound(PROFILE_FILE),
    installedSha: record.releaseSha, releaseSha: record.releaseSha, host: JSON.stringify(record) },
  record.status === 'pending' ? 'migration' : 'runtime');
}

// No runtime entry point calls this. The root coordinator holds the host lock.
export function writeHostRecord(input: HostRecord) {
  if (process.geteuid?.() !== 0) throw new Error('ENG_ROOT_REQUIRED');
  const record = parseHostRecord(JSON.stringify(input));
  const evidence = join(directory, 'evidence');
  trustedDirectory(evidence);
  verifySidecars(record);
  if (present(live)) {
    const previous = parseHostRecord(protectedFile(live, true));
    linkSync(live, join(evidence, previous.invocationId + '-' + randomUUID() + '.json'));
    syncDirectory(evidence);
  }
  const temp = join(directory, '.' + randomUUID() + '.tmp');
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(record) + '\n');
      fchownSync(fd, 0, 0);
      fchmodSync(fd, 0o644);
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(temp, live);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
  syncDirectory(directory);
}
