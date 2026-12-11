// Root-only PM flag activation and rollback with an R4 host-profile re-seal.
//
// PAST_MEETING_RECOVERY_ENABLED lives in /etc/servora-med/servora-med.env. Its
// line changes the R4 environment baseline (profile.envBaselineSha256), which
// attempt-bound recovery and forward routes verify. The profile bytes in turn
// are bound by the B1-01 fence (verification/release-authorization/released),
// which every normal deploy verifies. This tool changes exactly those six
// things together, under the host lock, from archived bytes, so that neither
// the normal deploy nor the R4 path is left unusable:
//
//   env:     append or remove the single line PAST_MEETING_RECOVERY_ENABLED=true
//   profile: envBaselineSha256 only (every other field and contract unchanged)
//   fence:   profileSha256 (+ dependent hashes) in the three release records
//
// It never restarts the service, touches the database, a release, a tool or
// any other env line. Not part of the release artifact; never add it to
// deploy sudoers. The CLI accepts no path, force or recovery selector.
import {createHash, randomUUID} from 'node:crypto';
import fsDefault from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const FLAG_KEY = 'PAST_MEETING_RECOVERY_ENABLED';
export const FLAG_LINE = FLAG_KEY + '=true';
export const DIRECTIONS = Object.freeze(['enable', 'disable']);
export const PROFILE_KEYS = Object.freeze(['formatVersion', 'machineId', 'fqdn', 'databaseIdentity',
  'envBaselineSha256', 'contracts']);
export const RESEALED_RECORDS = Object.freeze(['verification.json', 'release-authorization.json', 'released.json']);
export const FIXED_RECORDS = Object.freeze(['manifest.json', 'closed.json']);
const TEMP_PREFIX = '.pm-recovery-activation-';
const HEX64 = /^[0-9a-f]{64}$/;
const KEY_LINE = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${FLAG_KEY}[ \\t]*=`);

const STATE = '/var/lib/servora-med/deploy';
const LIB = '/usr/local/libexec/servora-med';
export const PRODUCTION_PATHS = Object.freeze({
  stateRoot: STATE,
  bootstrapDir: STATE + '/bootstrap',
  profileFile: STATE + '/profile.json',
  envFile: '/etc/servora-med/servora-med.env',
  machineIdFile: '/etc/machine-id',
  lockFile: STATE + '/host.lock',
  transitionsDir: STATE + '/transitions/pm-recovery-flag',
  installedDir: LIB,
  trustedAnchor: '/',
  pendingMarkers: Object.freeze([STATE + '/active.json', STATE + '/activation.block',
    '/run/servora-med-recovery/start.permit',
    '/etc/systemd/system/servora-med.service.d/90-servora-recovery.conf']),
  initializationsDir: STATE + '/initializations',
  // The nine contracts exactly as deployment-controller verifyHostProfile()
  // measures them. The re-seal carries verification.checks.profileContracts
  // forward, so any drift must stop instead of being re-signed.
  contractSpecs: Object.freeze([
    {key: 'helperSha256', path: LIB + '/deploy-production-host', mode: 0o755},
    {key: 'nodeSha256', path: '/usr/bin/node', mode: 0o755, realpath: true},
    {key: 'unitSha256', path: '/etc/systemd/system/servora-med.service', mode: 0o644},
    {key: 'attemptModuleSha256', path: LIB + '/deployment-attempt.mjs', mode: 0o644},
    {key: 'dbGuardModuleSha256', path: LIB + '/deployment-db-guard.mjs', mode: 0o644},
    {key: 'reconciliationModuleSha256', path: LIB + '/migration-reconciliation.mjs', mode: 0o644},
    {key: 'controllerModuleSha256', path: LIB + '/deployment-controller.mjs', mode: 0o644},
    {key: 'timeModuleSha256', path: LIB + '/trusted-time.mjs', mode: 0o644},
    {key: 'timeConfigSha256', path: '/etc/chrony/chrony.conf', mode: 0o644},
  ]),
});

const fail = code => { throw new Error('PM_RECOVERY_ACTIVATION_' + code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value) + '\n';
export const envelope = record => canonical({record, sha256: sha(canonical(record))});

/** Only accepted shapes. Apply binds the full old and candidate profile hashes
 * measured and reviewed with --check. */
export function parseArguments(argv) {
  if (!Array.isArray(argv)) fail('ARGUMENTS_INVALID');
  if (argv.length === 1 && argv[0] === '--status') return {mode: 'status'};
  if (argv.length === 2 && argv[0] === '--check' && DIRECTIONS.includes(argv[1])) {
    return {mode: 'check', direction: argv[1]};
  }
  if (argv.length === 6 && argv[0] === '--apply' && DIRECTIONS.includes(argv[1])
    && argv[2] === '--expected-profile' && HEX64.test(argv[3])
    && argv[4] === '--expected-next-profile' && HEX64.test(argv[5])) {
    return {mode: 'apply', direction: argv[1], expectedProfile: argv[3], expectedNextProfile: argv[5]};
  }
  fail('ARGUMENTS_INVALID');
}

/** Pure: the env bytes after the change. Enable requires no line for the key
 * in any spelling; disable requires exactly one line and that it is the exact
 * enable line. Nothing else in the file may change. */
export function nextEnvText(text, direction) {
  if (typeof text !== 'string' || !text.endsWith('\n') || text.includes('\r') || text.includes('\0')) {
    fail('ENV_INVALID');
  }
  const lines = text.slice(0, -1).split('\n');
  const matches = lines.map((line, index) => KEY_LINE.test(line) ? index : -1).filter(index => index >= 0);
  if (direction === 'enable') {
    if (matches.length !== 0) fail('ENV_UNEXPECTED');
    return text + FLAG_LINE + '\n';
  }
  if (direction === 'disable') {
    if (matches.length !== 1 || lines[matches[0]] !== FLAG_LINE) fail('ENV_UNEXPECTED');
    const kept = lines.filter((_, index) => index !== matches[0]);
    return kept.length ? kept.join('\n') + '\n' : fail('ENV_INVALID');
  }
  fail('ARGUMENTS_INVALID');
}

/** Pure: current flag state of an env text. */
export function flagState(text) {
  const lines = text.slice(0, -1).split('\n').filter(line => KEY_LINE.test(line));
  if (lines.length === 0) return 'ABSENT';
  if (lines.length === 1 && lines[0] === FLAG_LINE) return 'ENABLED';
  return 'UNEXPECTED';
}

function parseProfile(bytes) {
  let record;
  try { record = JSON.parse(bytes.toString('utf8')); } catch { fail('PROFILE_INVALID'); }
  if (!record || typeof record !== 'object' || Array.isArray(record)
    || canonical(record) !== bytes.toString('utf8')
    || Object.keys(record).length !== PROFILE_KEYS.length
    || PROFILE_KEYS.some((key, index) => Object.keys(record)[index] !== key)
    || !HEX64.test(record.envBaselineSha256 ?? '')) fail('PROFILE_INVALID');
  return record;
}

function parseEnvelope(bytes) {
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { fail('RECORD_INVALID'); }
  if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).join() !== 'record,sha256'
    || envelope(parsed.record) !== bytes.toString('utf8')) fail('RECORD_INVALID');
  return parsed.record;
}

/** Pure plan. Inputs are the live (or archived) bytes; output is every changed
 * file's exact new bytes. Requires a consistent starting host: the env
 * baseline equals the profile and the fence release binds this profile. */
export function planActivation({direction, env, profile, records, environmentBaseline}) {
  if (!DIRECTIONS.includes(direction)) fail('ARGUMENTS_INVALID');
  const envText = env.toString('utf8');
  const profileRecord = parseProfile(profile);
  let baseline;
  try { baseline = environmentBaseline(envText); } catch { fail('ENV_INVALID'); }
  if (baseline !== profileRecord.envBaselineSha256) fail('ENV_BASELINE_MISMATCH');
  const nextEnv = nextEnvText(envText, direction);
  let nextBaseline;
  try { nextBaseline = environmentBaseline(nextEnv); } catch { fail('ENV_INVALID'); }
  if (nextBaseline === baseline) fail('ENV_INVALID');
  const nextProfile = canonical({...profileRecord, envBaselineSha256: nextBaseline});

  const profileSha256 = sha(profile), nextProfileSha256 = sha(nextProfile);
  const verification = parseEnvelope(records['verification.json']);
  const authorization = parseEnvelope(records['release-authorization.json']);
  const released = parseEnvelope(records['released.json']);
  if (verification.kind !== 'BOOTSTRAP_RELEASE_VERIFICATION'
    || authorization.kind !== 'BOOTSTRAP_RELEASE_AUTHORIZATION' || released.kind !== 'BOOTSTRAP_FENCE_RELEASED'
    || verification.profileSha256 !== profileSha256 || authorization.profileSha256 !== profileSha256
    || authorization.verificationSha256 !== sha(records['verification.json'])
    || released.verificationSha256 !== sha(records['verification.json'])
    || released.authorizationSha256 !== sha(records['release-authorization.json'])) fail('FENCE_UNEXPECTED');
  const nextVerification = envelope({...verification, profileSha256: nextProfileSha256});
  const nextAuthorization = envelope({...authorization, profileSha256: nextProfileSha256,
    verificationSha256: sha(nextVerification)});
  const nextReleased = envelope({...released, authorizationSha256: sha(nextAuthorization),
    verificationSha256: sha(nextVerification)});
  return {
    old: {env, profile, ...Object.fromEntries([...RESEALED_RECORDS, ...FIXED_RECORDS]
      .map(name => [name, records[name]]))},
    next: {env: Buffer.from(nextEnv), profile: Buffer.from(nextProfile),
      'verification.json': Buffer.from(nextVerification),
      'release-authorization.json': Buffer.from(nextAuthorization),
      'released.json': Buffer.from(nextReleased)},
    profileSha256, nextProfileSha256, envBaselineSha256: baseline, nextEnvBaselineSha256: nextBaseline,
  };
}

// Write order. The profile goes first: from the first durable change a normal
// deploy stops closed at the fence (PROFILE_DRIFT) and an R4 attempt stops at
// the env baseline, so nothing else can move these files until the plan is
// finished.
const TARGETS = ['profile', 'env', ...RESEALED_RECORDS];
const statEqual = (a, b) => a.dev === b.dev && a.ino === b.ino && a.size === b.size
  && a.mtimeNs === b.mtimeNs && a.mode === b.mode && a.nlink === b.nlink && a.uid === b.uid && a.gid === b.gid;

/** Root-owned, non-writable parents up to the trusted anchor (`/` in
 * production; a synthetic root in tests). */
function trustedParents(file, {uid, fs, anchor = '/'}) {
  const relative = path.relative(anchor, path.dirname(file));
  if (relative.startsWith('..') || path.isAbsolute(relative)) fail('PATH_UNTRUSTED');
  let directory = path.dirname(file);
  for (;;) {
    let info;
    try { info = fs.lstatSync(directory); } catch { fail('PATH_UNTRUSTED'); }
    if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== uid || (info.mode & 0o022) !== 0) fail('PATH_UNTRUSTED');
    if (directory === anchor || directory === path.dirname(directory)) return;
    directory = path.dirname(directory);
  }
}

/** O_NOFOLLOW read with exact owner/mode/link checks and before/after identity. */
function trustedRead(file, {uid, gid = null, mode, fs, anchor, error = 'FILE_UNTRUSTED', maxBytes = 1024n * 1024n}) {
  trustedParents(file, {uid, fs, anchor});
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const before = fs.fstatSync(fd, {bigint: true});
    if (!before.isFile() || before.uid !== BigInt(uid) || before.nlink !== 1n
      || (gid !== null && before.gid !== BigInt(gid)) || (before.mode & 0o7777n) !== BigInt(mode)
      || before.size > maxBytes) fail(error);
    const bytes = fs.readFileSync(fd);
    const after = fs.fstatSync(fd, {bigint: true});
    if (!statEqual(before, after) || BigInt(bytes.length) !== before.size) fail(error);
    return {bytes, gid: Number(before.gid)};
  } catch (caught) {
    if (/^PM_RECOVERY_ACTIVATION_/.test(caught.message)) throw caught;
    fail(error);
  } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch {} } }
}

function writeAtomic(file, bytes, {mode, uid, gid, fs}) {
  const temp = path.join(path.dirname(file), TEMP_PREFIX + path.basename(file) + '.' + randomUUID());
  let fd, renamed = false;
  try {
    fd = fs.openSync(temp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL
      | fs.constants.O_NOFOLLOW, 0o600);
    fs.writeFileSync(fd, bytes);
    if (process.getuid?.() === 0) fs.fchownSync(fd, uid, gid);
    fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(temp, file);
    renamed = true;
    const directory = fs.openSync(path.dirname(file), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
    try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    if (!renamed) { try { fs.unlinkSync(temp); } catch {} }
  }
}

function assertNoPendingState(paths, {uid, fs}) {
  for (const marker of paths.pendingMarkers) {
    try { fs.lstatSync(marker); } catch (error) { if (error?.code === 'ENOENT') continue; fail('RECOVERY_ATTEMPT_PENDING'); }
    fail('RECOVERY_ATTEMPT_PENDING');
  }
  let info;
  try { info = fs.lstatSync(paths.initializationsDir); } catch (error) {
    if (error?.code === 'ENOENT') return;
    fail('RECOVERY_ATTEMPT_PENDING');
  }
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== uid || (info.mode & 0o7777) !== 0o700
    || fs.readdirSync(paths.initializationsDir).length) fail('RECOVERY_ATTEMPT_PENDING');
}

/** Paths and modes of the six files this tool may read or replace. */
function targetFiles(paths) {
  return {
    env: {file: paths.envFile, mode: 0o640},
    profile: {file: paths.profileFile, mode: 0o600, gid: 0},
    ...Object.fromEntries([...RESEALED_RECORDS, ...FIXED_RECORDS].map(name =>
      [name, {file: path.join(paths.bootstrapDir, name), mode: 0o600, gid: 0}])),
  };
}

function readLive(paths, {uid, fs}) {
  const files = targetFiles(paths);
  const live = {};
  let envGid;
  for (const [name, spec] of Object.entries(files)) {
    // Production (uid 0) binds root:root for the profile and fence records; the
    // env keeps its live group (servora-med), which the plan records.
    const read = trustedRead(spec.file, {anchor: paths.trustedAnchor, uid, gid: spec.gid === 0 && uid === 0 ? 0 : null, mode: spec.mode, fs});
    live[name] = read.bytes;
    if (name === 'env') envGid = read.gid;
  }
  return {live, envGid};
}

function measureContracts(paths, {uid, fs}) {
  const measured = {};
  for (const spec of paths.contractSpecs) {
    const file = spec.realpath ? fs.realpathSync(spec.path) : spec.path;
    measured[spec.key] = sha(trustedRead(file, {anchor: paths.trustedAnchor, uid, mode: spec.mode, fs,
      error: 'HOST_CONTRACT_UNTRUSTED', maxBytes: 512n * 1024n * 1024n}).bytes);
  }
  return measured;
}

function assertHostConsistent(paths, profileBytes, {uid, fs}) {
  const profile = parseProfile(profileBytes);
  const measured = measureContracts(paths, {uid, fs});
  const keys = Object.keys(profile.contracts ?? {});
  if (keys.length !== paths.contractSpecs.length
    || paths.contractSpecs.some(spec => profile.contracts[spec.key] !== measured[spec.key])) fail('HOST_CONTRACT_MISMATCH');
  const machine = fs.readFileSync(paths.machineIdFile, 'utf8').trim();
  if (machine !== profile.machineId) fail('MACHINE_MISMATCH');
}

/** The fence probes a normal deploy relies on, evaluated by the installed
 * fence module. `overlay` substitutes not-yet-written bytes (check mode). */
function fenceProbes(createFence, overlay) {
  const guard = createFence(overlay);
  const probe = (operation, attempt) => { try { guard(operation, attempt); return 'ALLOWED'; } catch (error) { return error.message; } };
  const probes = {deploy: probe('deploy'), postdeploy: probe('postdeploy'), rollback: probe('rollback'),
    forwardRecoveryWithoutAttempt: probe('forward-recovery')};
  if (probes.deploy !== 'ALLOWED' || probes.postdeploy !== 'ALLOWED' || probes.rollback !== 'ALLOWED'
    || !/ATTEMPT_REQUIRED/.test(probes.forwardRecoveryWithoutAttempt)) {
    return {probes, ok: false};
  }
  return {probes, ok: true};
}

function cleanTemps(paths, fs) {
  for (const directory of [path.dirname(paths.envFile), paths.stateRoot, paths.bootstrapDir]) {
    for (const name of fs.readdirSync(directory)) {
      if (name.startsWith(TEMP_PREFIX)) fs.unlinkSync(path.join(directory, name));
    }
  }
}

const pendingDir = paths => path.join(paths.transitionsDir, 'pending');

function readPlanArchive(paths, {uid, fs}) {
  const directory = pendingDir(paths);
  const plan = JSON.parse(trustedRead(path.join(directory, 'plan.json'), {anchor: paths.trustedAnchor, uid, mode: 0o600, fs,
    error: 'ARCHIVE_INVALID'}).bytes.toString('utf8'));
  const old = {}, next = {};
  for (const name of TARGETS) {
    old[name] = trustedRead(path.join(directory, 'old-' + name), {anchor: paths.trustedAnchor, uid, mode: 0o600, fs, error: 'ARCHIVE_INVALID'}).bytes;
    next[name] = trustedRead(path.join(directory, 'next-' + name), {anchor: paths.trustedAnchor, uid, mode: 0o600, fs, error: 'ARCHIVE_INVALID'}).bytes;
    if (sha(old[name]) !== plan.files?.[name]?.old || sha(next[name]) !== plan.files?.[name]?.new) fail('ARCHIVE_INVALID');
  }
  return {plan, old, next};
}

function writePlanArchive(paths, plan, {uid, fs, direction, envGid}) {
  fs.mkdirSync(path.dirname(paths.transitionsDir), {recursive: true, mode: 0o700});
  try { fs.mkdirSync(paths.transitionsDir, {mode: 0o700}); } catch (error) { if (error?.code !== 'EEXIST') throw error; }
  trustedParents(path.join(paths.transitionsDir, 'x'), {uid, fs, anchor: paths.trustedAnchor});
  const staging = path.join(paths.transitionsDir, '.staging-' + randomUUID());
  fs.mkdirSync(staging, {mode: 0o700});
  const record = {formatVersion: 1, kind: 'PM_RECOVERY_ACTIVATION_PLAN', direction, envGid,
    fixed: Object.fromEntries(FIXED_RECORDS.map(name => [name, sha(plan.old[name])])),
    profileSha256: plan.profileSha256, nextProfileSha256: plan.nextProfileSha256,
    envBaselineSha256: plan.envBaselineSha256, nextEnvBaselineSha256: plan.nextEnvBaselineSha256,
    files: Object.fromEntries(TARGETS.map(name => [name, {old: sha(plan.old[name]), new: sha(plan.next[name])}]))};
  for (const name of TARGETS) {
    writeAtomic(path.join(staging, 'old-' + name), plan.old[name], {mode: 0o600, uid, gid: 0, fs});
    writeAtomic(path.join(staging, 'next-' + name), plan.next[name], {mode: 0o600, uid, gid: 0, fs});
  }
  writeAtomic(path.join(staging, 'plan.json'), canonical(record), {mode: 0o600, uid, gid: 0, fs});
  fs.renameSync(staging, pendingDir(paths));
  const directory = fs.openSync(paths.transitionsDir, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  return record;
}

/** status: read-only state report (no lock-bound write, no plan). */
function status(paths, deps) {
  const {uid, fs} = deps;
  const {live} = readLive(paths, {uid, fs});
  const profile = parseProfile(live.profile);
  let baseline = null;
  try { baseline = deps.environmentBaseline(live.env.toString('utf8')); } catch {}
  const {probes, ok} = fenceProbes(deps.createFence, new Map());
  let pending = false;
  try { fs.lstatSync(pendingDir(paths)); pending = true; } catch {}
  return {status: 'STATUS', flag: flagState(live.env.toString('utf8')),
    envBaselineMatchesProfile: baseline === profile.envBaselineSha256,
    fenceAllowsNormalDeploy: ok, probes, pendingActivation: pending, profileSha256: sha(live.profile)};
}

/** check (read-only) / apply (archived, CAS-bound, resumable). */
export function runActivation({mode, direction, expectedProfile, expectedNextProfile, paths = PRODUCTION_PATHS, deps}) {
  if (!deps || typeof deps !== 'object') fail('DEPENDENCIES_REQUIRED');
  if (!['status', 'check', 'apply'].includes(mode)) fail('ARGUMENTS_INVALID');
  if (mode !== 'status' && !DIRECTIONS.includes(direction)) fail('ARGUMENTS_INVALID');
  if (mode === 'apply' && (!HEX64.test(expectedProfile ?? '') || !HEX64.test(expectedNextProfile ?? ''))) fail('ARGUMENTS_INVALID');
  const uid = deps.uid, fs = deps.fs ?? fsDefault;
  if ((deps.getuid ?? process.getuid)() !== uid) fail('ROOT_REQUIRED');
  if (deps.assertLock) deps.assertLock(paths);
  assertNoPendingState(paths, {uid, fs});
  const context = {...deps, uid, fs};
  if (mode === 'status') return status(paths, context);

  let pendingExists = false;
  try { fs.lstatSync(pendingDir(paths)); pendingExists = true; } catch (error) { if (error?.code !== 'ENOENT') fail('ARCHIVE_INVALID'); }

  if (mode === 'check') {
    if (pendingExists) fail('PENDING_ACTIVATION_EXISTS');
    const {live} = readLive(paths, {uid, fs});
    assertHostConsistent(paths, live.profile, {uid, fs});
    const before = fenceProbes(deps.createFence, new Map());
    if (!before.ok) fail('CURRENT_FENCE_NOT_RELEASED');
    const plan = planActivation({direction, env: live.env, profile: live.profile,
      records: live, environmentBaseline: deps.environmentBaseline});
    const after = fenceProbes(deps.createFence, new Map([['profile', plan.next.profile],
      ...RESEALED_RECORDS.map(name => [name, plan.next[name]])]));
    if (!after.ok) fail('CHECK_FENCE_UNEXPECTED');
    return {status: 'CHECK_OK', writes: 0, direction, flag: flagState(live.env.toString('utf8')),
      profileSha256: plan.profileSha256, nextProfileSha256: plan.nextProfileSha256,
      envBaselineSha256: plan.envBaselineSha256, nextEnvBaselineSha256: plan.nextEnvBaselineSha256,
      envSha256: sha(live.env), nextEnvSha256: sha(plan.next.env), probesAfter: after.probes};
  }

  cleanTemps(paths, fs);
  let archive, resumed = pendingExists, replanned = false;
  if (pendingExists) {
    archive = readPlanArchive(paths, {uid, fs});
    if (archive.plan.direction !== direction) fail('PENDING_DIRECTION_MISMATCH');
    if (archive.plan.profileSha256 !== expectedProfile) fail('OLD_PROFILE_MISMATCH');
    if (archive.plan.nextProfileSha256 !== expectedNextProfile) fail('NEXT_PROFILE_MISMATCH');
    const current = readLive(paths, {uid, fs}).live;
    if (current.profile.equals(archive.old.profile)) {
      // Stopped before the first write: the host is unchanged, so the plan may
      // be stale (a deploy may have moved SERVORA_RELEASE_SHA since). Retire it
      // and plan again from the live host under the same CAS.
      const abandoned = path.join(paths.transitionsDir, 'abandoned');
      try { fs.mkdirSync(abandoned, {mode: 0o700}); } catch (error) { if (error?.code !== 'EEXIST') throw error; }
      fs.renameSync(pendingDir(paths), path.join(abandoned, new Date().toISOString().replace(/[:.]/g, '') + '-' + direction));
      pendingExists = false; resumed = false; replanned = true; archive = undefined;
    } else {
      // Resume only on the same host: machine id and the nine live contracts
      // must still equal the archived profile before anything else is written.
      assertHostConsistent(paths, archive.old.profile, {uid, fs});
    }
  }
  if (!archive) {
    const {live, envGid} = readLive(paths, {uid, fs});
    assertHostConsistent(paths, live.profile, {uid, fs});
    if (!fenceProbes(deps.createFence, new Map()).ok) fail('CURRENT_FENCE_NOT_RELEASED');
    const plan = planActivation({direction, env: live.env, profile: live.profile,
      records: live, environmentBaseline: deps.environmentBaseline});
    if (plan.profileSha256 !== expectedProfile) fail('OLD_PROFILE_MISMATCH');
    if (plan.nextProfileSha256 !== expectedNextProfile) fail('NEXT_PROFILE_MISMATCH');
    deps.hooks?.beforeArchive?.();
    const record = writePlanArchive(paths, plan, {uid, fs, direction, envGid});
    archive = {plan: record, old: plan.old, next: plan.next};
  }
  if (archive.plan.profileSha256 !== expectedProfile) fail('OLD_PROFILE_MISMATCH');
  if (archive.plan.nextProfileSha256 !== expectedNextProfile) fail('NEXT_PROFILE_MISMATCH');

  // A resume may only finish this plan: every live target is still either its
  // archived old bytes or its planned new bytes; anything else is a STOP.
  const files = targetFiles(paths);
  const {live, envGid} = readLive(paths, {uid, fs});
  if (envGid !== archive.plan.envGid) fail('LIVE_STATE_UNEXPECTED');
  // Finalize-only: every target was written and the fence is released again,
  // so a deploy may have moved the release lines of the env since. Its
  // baseline (which excludes those lines) and flag state must still be the
  // planned ones; the env is then never rewritten from the archive.
  const envText = live.env.toString('utf8');
  let liveEnvBaseline = null;
  try { liveEnvBaseline = deps.environmentBaseline(envText); } catch {}
  const written = ['profile', ...RESEALED_RECORDS].every(name => live[name].equals(archive.next[name]));
  const finalizeOnly = resumed && written && liveEnvBaseline === archive.plan.nextEnvBaselineSha256
    && flagState(envText) === (direction === 'enable' ? 'ENABLED' : 'ABSENT');
  for (const name of TARGETS) {
    if (name === 'env' && finalizeOnly) continue;
    if (!live[name].equals(archive.old[name]) && !live[name].equals(archive.next[name])) fail('LIVE_STATE_UNEXPECTED');
  }
  for (const name of FIXED_RECORDS) {
    // manifest/closed are never written; they must still be what the plan sealed against.
    if (sha(live[name]) !== archive.plan.fixed?.[name]) fail('LIVE_STATE_UNEXPECTED');
  }
  // Order: profile, env, then the fence records (TARGETS). Until the last
  // record is written a normal deploy stops at the fence (PROFILE_DRIFT);
  // rerunning --apply with the same hashes finishes the plan.
  for (const name of TARGETS) {
    if (live[name].equals(archive.next[name]) || (name === 'env' && finalizeOnly)) continue;
    deps.hooks?.beforeWrite?.(name);
    const spec = files[name];
    writeAtomic(spec.file, archive.next[name], {mode: spec.mode, uid,
      gid: name === 'env' ? archive.plan.envGid : 0, fs});
  }

  const after = readLive(paths, {uid, fs});
  for (const name of TARGETS) {
    if (name === 'env' && finalizeOnly) continue;
    if (!after.live[name].equals(archive.next[name])) fail('READBACK_INVALID');
  }
  const profile = parseProfile(after.live.profile);
  if (deps.environmentBaseline(after.live.env.toString('utf8')) !== profile.envBaselineSha256) fail('READBACK_INVALID');
  assertHostConsistent(paths, after.live.profile, {uid, fs});
  const fence = fenceProbes(deps.createFence, new Map());
  if (!fence.ok) fail('POST_ACTIVATION_FENCE_UNEXPECTED');
  deps.hooks?.beforeFinalize?.();

  const receipt = {formatVersion: 1, kind: 'PM_RECOVERY_ACTIVATION', direction, resumed, replanned, finalizeOnly,
    completedAtUTC: new Date().toISOString(), flag: flagState(after.live.env.toString('utf8')),
    profileSha256: archive.plan.profileSha256, newProfileSha256: archive.plan.nextProfileSha256,
    envBaselineSha256: archive.plan.envBaselineSha256, newEnvBaselineSha256: archive.plan.nextEnvBaselineSha256,
    envSha256: archive.plan.files.env.old, newEnvSha256: archive.plan.files.env.new,
    releasedSha256: sha(after.live['released.json']), probes: fence.probes,
    next: 'SERVICE_RESTART_REQUIRED'};
  const pending = pendingDir(paths);
  writeAtomic(path.join(pending, 'receipt.json'), canonical(receipt), {mode: 0o600, uid, gid: 0, fs});
  const completedDir = path.join(paths.transitionsDir, 'completed');
  try { fs.mkdirSync(completedDir, {mode: 0o700}); } catch (error) { if (error?.code !== 'EEXIST') throw error; }
  fs.renameSync(pending, path.join(completedDir, receipt.completedAtUTC.replace(/[:.]/g, '') + '-' + direction));
  const directory = fs.openSync(paths.transitionsDir, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  return {status: 'ACTIVATION_APPLIED', ...receipt};
}

/** Production adapters from the installed modules at fixed paths. The
 * controller is imported only after its bytes equal the sealed B1-01 manifest
 * entry. This does not require a released fence, so an interrupted apply (fence
 * temporarily at PROFILE_DRIFT) can still be resumed. */
export async function productionDeps() {
  const fence = await import(pathToFileURL(LIB + '/bootstrap-fence.mjs').href);
  const manifestBytes = fence.readBootstrapTrustedFile(PRODUCTION_PATHS.bootstrapDir + '/manifest.json', 0o600);
  const manifest = parseEnvelope(manifestBytes);
  const controllerPath = LIB + '/deployment-controller.mjs';
  const entry = manifest.files?.find?.(file => file.path === controllerPath);
  if (!entry || sha(fence.readBootstrapTrustedFile(controllerPath, 0o644)) !== entry.sha256
    || sha(fence.readBootstrapTrustedFile(LIB + '/bootstrap-fence.mjs', 0o644))
      !== manifest.files.find(file => file.path === LIB + '/bootstrap-fence.mjs')?.sha256) fail('TOOL_UNTRUSTED');
  const lockIdentity = () => {
    const info = fsDefault.lstatSync(PRODUCTION_PATHS.lockFile, {bigint: true});
    return {device: String(info.dev), inode: String(info.ino)};
  };
  const logical = {profile: PRODUCTION_PATHS.profileFile,
    ...Object.fromEntries(RESEALED_RECORDS.map(name => [name, PRODUCTION_PATHS.bootstrapDir + '/' + name]))};
  const createFence = overlay => {
    const byPath = new Map([...overlay].map(([name, bytes]) => [logical[name], bytes]));
    return fence.createBootstrapFenceGuard({
      assertRoot: () => { if (process.platform !== 'linux' || process.getuid?.() !== 0) fail('ROOT_REQUIRED'); },
      readTrusted: (file, mode) => byPath.has(file) ? Buffer.from(byPath.get(file)) : fence.readBootstrapTrustedFile(file, mode),
      list: directory => fsDefault.readdirSync(directory),
      lockIdentity,
      machineId: () => fsDefault.readFileSync('/etc/machine-id', 'utf8').trim(),
    });
  };
  const controller = await import(pathToFileURL(LIB + '/deployment-controller.mjs').href);
  return {uid: 0, environmentBaseline: controller.environmentBaseline, createFence,
    assertLock: () => {
      const held = fsDefault.fstatSync(9, {bigint: true});
      const named = fsDefault.lstatSync(PRODUCTION_PATHS.lockFile, {bigint: true});
      if (held.dev !== named.dev || held.ino !== named.ino) fail('HOST_LOCK_REQUIRED');
    }};
}

export async function runCli(argv) {
  const options = parseArguments(argv);
  if (process.platform !== 'linux' || process.getuid?.() !== 0) fail('ROOT_REQUIRED');
  const paths = {...PRODUCTION_PATHS};
  return runActivation({...options, paths, deps: await productionDeps()});
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli(process.argv.slice(2)).then(result => {
    process.stdout.write(canonical(result));
  }).catch(error => {
    process.stderr.write((/^PM_RECOVERY_ACTIVATION_[A-Z_]+$/.test(error?.message ?? '')
      ? error.message : 'PM_RECOVERY_ACTIVATION_FAILED') + '\n');
    process.exitCode = 1;
  });
}
