// MOD-008. Only the separately reviewed wrapper runs this staged module.
// The candidate guard and OPS-DEPLOY-002 module are pinned before import.
import * as fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createBootstrapFenceGuard, readBootstrapTrustedFile as read } from './bootstrap-fence.mjs';
import {
  BOOTSTRAP, LIB, PROFILE, RECORDS, STATE, TOOLS, envelope, resealRecords,
} from './normal-deploy-transition.mjs';

const archive = STATE + '/mod008-original.json';
const guards = ['bootstrap-fence.mjs', 'bootstrap-fence'];
const entries = [
  ...guards.map(name => ({ name, path: LIB + '/' + name, mode: TOOLS[name].mode })),
  ...RECORDS.map(name => ({ name, path: BOOTSTRAP + '/' + name, mode: 0o600 })),
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = code => { throw new Error('MOD008_' + code); };
const snapshot = () => entries.map(({ path, mode }) => read(path, mode));

function originalBytes(live, profile) {
  let bytes;
  try { bytes = read(archive, 0o600); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const { record } = JSON.parse(bytes);
  if (record?.kind !== 'MOD008_ORIGINAL' || envelope(record) !== bytes.toString()
    || record.profileSha256 !== hash(profile) || !Array.isArray(record.files)
    || record.files.length !== live.length) fail('ARCHIVE_INVALID');
  return record.files.map(value => Buffer.from(value, 'base64'));
}

// The module goes first and the release record last. Reversing that order
// on rollback leaves every crash point a prefix of the same transition.
export function progress(live, original, target) {
  let position = 0;
  while (position < live.length && live[position].equals(target[position])) position++;
  for (let i = position; i < live.length; i++) {
    if (!live[i].equals(original[i])) fail('FOREIGN_STATE');
  }
  return position;
}

function project(original, profile) {
  const tools = {};
  const staged = guards.map((name, i) => {
    const old = TOOLS[name].new;
    if (hash(original[i]) !== old) fail('PREDECESSOR_MISMATCH');
    const source = name === 'bootstrap-fence' ? 'bootstrap-fence.sh' : name;
    const bytes = read(fileURLToPath(new URL(source, import.meta.url)), TOOLS[name].mode);
    tools[name] = { mode: TOOLS[name].mode, old, new: hash(bytes) };
    return bytes;
  });
  // Reuse the existing record encoding and require the unchanged helper.
  const helper = TOOLS['deploy-production-host'];
  tools['deploy-production-host'] = { ...helper, old: helper.new };
  const [manifest, closed, verification, authorization] =
    original.slice(guards.length).map(bytes => JSON.parse(bytes).record);
  const next = resealRecords({ manifest, closed, verification, authorization,
    profile: JSON.parse(profile) }, tools);
  if (!profile.equals(Buffer.from(next.profile))) fail('PROFILE_CHANGE_REFUSED');
  return [...staged, ...RECORDS.map(name => Buffer.from(next[name]))];
}

function checkProjection(files, lock, nodeDigest) {
  const overlay = new Map(entries.map(({ path }, i) => [path, files[i]]));
  const guard = createBootstrapFenceGuard({
    assertRoot: () => { if (process.getuid() !== 0) fail('ROOT_REQUIRED'); },
    readTrusted: (path, mode) => overlay.get(path) ?? read(path, mode),
    list: directory => fs.readdirSync(directory),
    lockIdentity: () => ({ device: String(lock.dev), inode: String(lock.ino) }),
    machineId: () => {
      const mode = fs.lstatSync('/etc/machine-id').mode & 0o7777;
      if (![0o444, 0o644].includes(mode)) fail('MACHINE_ID_UNTRUSTED');
      return read('/etc/machine-id', mode).toString().trim();
    },
    nodeDigest: () => nodeDigest,
  });
  guard('deploy');
  guard('rollback');
}

function syncDirectory(directory) {
  const fd = fs.openSync(directory, fs.constants.O_DIRECTORY | fs.constants.O_RDONLY);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function publish(path, bytes, mode) {
  // A crash must never leave an extra directory entry in the strict bootstrap inventory.
  const directory = dirname(path);
  const scratch = directory === BOOTSTRAP ? STATE : directory;
  const temp = scratch + '/.mod008-' + randomUUID();
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(temp, path);
  syncDirectory(directory);
  if (scratch !== directory) syncDirectory(scratch);
}

function transition(action) {
  if (process.platform !== 'linux' || process.getuid() !== 0) fail('ROOT_REQUIRED');
  if (!['--check', '--apply', '--check-rollback', '--rollback'].includes(action)) fail('ARGUMENTS_INVALID');
  const reverse = action.endsWith('rollback');
  const check = action.startsWith('--check');
  const lock = fs.lstatSync(STATE + '/host.lock', { bigint: true });
  const held = fs.fstatSync(9, { bigint: true });
  if (lock.dev !== held.dev || lock.ino !== held.ino || read(STATE + '/host.lock', 0o600).length) {
    fail('LOCK_CHANGED');
  }
  // Reacquire on the inherited open file description, never a new inode.
  execFileSync('/usr/bin/flock', ['-n', '3'], { stdio: ['ignore', 'pipe', 'pipe', 9] });
  const nodeDigest = execFileSync('/usr/bin/sha256sum', [process.execPath], { encoding: 'utf8' }).split(' ')[0];
  if (fs.statSync(STATE).dev !== fs.statSync(BOOTSTRAP).dev) fail('CROSS_DEVICE');
  const profile = read(PROFILE, 0o600);
  const live = snapshot();
  const archived = originalBytes(live, profile);
  if (!archived && reverse) fail('ARCHIVE_REQUIRED');
  const original = archived ?? live;
  checkProjection(original, lock, nodeDigest);
  const target = project(original, profile);
  checkProjection(target, lock, nodeDigest);
  const position = progress(live, original, target);
  const goal = reverse ? 0 : entries.length;
  const summary = { action, position, goal, writes: 0 };
  if (check) return summary;

  if (!archived) {
    const bytes = Buffer.from(envelope({ kind: 'MOD008_ORIGINAL', profileSha256: hash(profile),
      files: original.map(value => value.toString('base64')) }));
    if (bytes.length > 4 * 1024 * 1024) fail('ARCHIVE_TOO_LARGE');
    publish(archive, bytes, 0o600);
    if (!read(archive, 0o600).equals(bytes)) fail('ARCHIVE_READBACK');
    summary.writes++;
  }
  const destination = reverse ? original : target;
  for (let step = position; step !== goal; step += reverse ? -1 : 1) {
    const i = reverse ? step - 1 : step;
    const { path, mode } = entries[i];
    if (!read(path, mode).equals(live[i])) fail('FOREIGN_STATE');
    publish(path, destination[i], mode);
    summary.writes++;
  }
  if (!read(PROFILE, 0o600).equals(profile)
    || !snapshot().every((value, i) => value.equals(destination[i]))) fail('READBACK');
  const result = JSON.parse(execFileSync(LIB + '/bootstrap-fence', ['deploy'], {
    encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
  }));
  if (result.state !== 'RELEASED' || (reverse ? result.fileContracts !== undefined : result.fileContracts !== 'PASS')) {
    fail('PROBE_FAILED');
  }
  return { ...summary, verified: true };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) fail('ARGUMENTS_INVALID');
    console.log(JSON.stringify(transition(process.argv[2])));
  } catch (error) {
    console.error(/^(MOD008_|BOOTSTRAP_FENCE_)[a-zA-Z0-9_]+$/.test(error.message)
      ? error.message : 'MOD008_TRANSITION_FAILED');
    process.exitCode = 1;
  }
}
