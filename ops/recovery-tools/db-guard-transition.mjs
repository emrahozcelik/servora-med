/** R1 one-time root host transition for the installed deployment DB guard.
 *
 * Replaces exactly one reviewed management file, deployment-db-guard.mjs, with
 * the pinned R1 bytes, archives every record it supersedes, and re-seals
 * manifest -> closed -> verification -> authorization -> released plus the
 * profile dbGuardModuleSha256 contract. It also re-seals one contract-only
 * profile value, nodeSha256, from the stale pre-patch measurement to the
 * measured, legitimately patched /usr/bin/node (see CONTRACT_UPDATES): Node is
 * installed and upgraded by the OS package manager, so this transition installs
 * no file for it and the bootstrap manifest must stay unchanged. It never
 * touches attempts, approvals, backups, releases, the database or the service.
 *
 * Root deliberately changing host policy is outside the B1-01 fence threat
 * model; this tool makes that change bounded, pinned and auditable. Run only
 * through the hash-pinning `db-guard-transition` wrapper, which holds the host
 * lock and has already refused any pending attempt.
 *
 * The module is self-contained (node: builtins only) so the wrapper pins a
 * single reviewed file.
 */
import * as fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const LIB = '/usr/local/libexec/servora-med';
export const STATE = '/var/lib/servora-med/deploy';
export const BOOTSTRAP = STATE + '/bootstrap';
export const PROFILE = STATE + '/profile.json';
export const ARCHIVE = STATE + '/transitions/r1-db-guard';
export const TEMP_PREFIX = '.r1-db-guard-';
export const RECORDS = ['manifest.json', 'closed.json', 'verification.json', 'release-authorization.json', 'released.json'];
/** Installed fence module bytes (unchanged by this transition); --check imports it in-process. */
export const FENCE_MODULE_SHA256 = '7142119e49d25b8b28050dab9251879353ad4da40b37292556272f860d682926';

/** The nine profile contracts and their live sources, exactly as
 * deployment-controller.mjs verifyHostProfile() measures them. */
export const CONTRACT_SOURCES = Object.freeze({
  helperSha256: [LIB + '/deploy-production-host', 0o755],
  nodeSha256: ['/usr/bin/node', 0o755, {realpath: true}],
  unitSha256: ['/etc/systemd/system/servora-med.service', 0o644],
  attemptModuleSha256: [LIB + '/deployment-attempt.mjs', 0o644],
  dbGuardModuleSha256: [LIB + '/deployment-db-guard.mjs', 0o644],
  reconciliationModuleSha256: [LIB + '/migration-reconciliation.mjs', 0o644],
  controllerModuleSha256: [LIB + '/deployment-controller.mjs', 0o644],
  timeModuleSha256: [LIB + '/trusted-time.mjs', 0o644],
  timeConfigSha256: ['/etc/chrony/chrony.conf', 0o644],
});

/** name -> mode, profile contract key, pre-transition (2026-12-09 host) and R1 bytes. */
export const TOOLS = Object.freeze({
  'deployment-db-guard.mjs': Object.freeze({mode: 0o644, contract: 'dbGuardModuleSha256',
    old: '3ea5931537ff6d1cb71bf02633ca77ae66ba1aa4aafabb16943c062648284552',
    new: 'abf4f3bfe76223c405bee85938eefc4d8103225f44413f8b810948c9121d8d76'}),
});

/** contract key -> pre-transition and current measured value, for values the
 * OS package manager owns rather than the bootstrap manifest.
 *
 * nodeSha256 is contract-only: /usr/bin/node (Node 22.23.5-1nodesource1, from
 * the signed apt index) is installed and patched by apt, never by this
 * project's tooling, so there is no manifest entry and no staged/installed file
 * to replace. The sealed profile still carries the pre-patch Node 22.23.2 hash;
 * the transition only re-seals that one contract to the binary actually
 * installed now. Both values are full SHA-256 hex and must differ. */
export const CONTRACT_UPDATES = Object.freeze({
  nodeSha256: Object.freeze({
    old: '3517c2df0b2f8cd7f422b4b8450ef81c6889f08eb03e281d6de9079b15e6a327',
    new: '2f822d544601dfff107f57d945b649d15c5bf6302595735a6bd9cdc7ee9669bd',
  }),
});

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value) + '\n';
const fail = code => { throw new Error('OPS_R1_DB_GUARD_' + code); };
export const envelope = record => canonical({record, sha256: sha(canonical(record))});

/** Pure re-seal of the B1-01 chain. Inputs are the archived (pre-transition)
 * record bodies and profile; output is every file's exact new bytes.
 * Only each tool's manifest sha256 and its profile contract change, plus each
 * contract-only update's profile value; every other manifest entry, profile
 * field and contract is copied unchanged. Updates never touch the manifest. */
export function resealRecords({manifest, closed, verification, authorization, profile},
  tools = TOOLS, updates = CONTRACT_UPDATES) {
  const paths = Object.fromEntries(Object.entries(tools).map(([name, tool]) => [`${LIB}/${name}`, tool]));
  const covered = new Set();
  const files = manifest.files.map(entry => {
    const tool = paths[entry.path];
    if (!tool) return entry;
    if (entry.mode !== tool.mode || ![tool.old, tool.new].includes(entry.sha256)) fail('MANIFEST_UNEXPECTED');
    covered.add(entry.path);
    return {...entry, sha256: tool.new};
  });
  if (covered.size !== Object.keys(tools).length) fail('MANIFEST_UNEXPECTED');
  const contracts = profile?.contracts;
  if (!contracts || typeof contracts !== 'object' || Array.isArray(contracts)) fail('PROFILE_UNEXPECTED');
  const nextContracts = {...contracts};
  for (const tool of Object.values(tools)) {
    if (![tool.old, tool.new].includes(contracts[tool.contract])) fail('PROFILE_UNEXPECTED');
    nextContracts[tool.contract] = tool.new;
  }
  for (const [key, update] of Object.entries(updates)) {
    if (![update.old, update.new].includes(contracts[key])) fail('PROFILE_UNEXPECTED');
    nextContracts[key] = update.new;
  }
  const profileBytes = canonical({...profile, contracts: nextContracts});
  const manifestBytes = envelope({...manifest, files});
  const closedBytes = envelope({...closed, manifestSha256: sha(manifestBytes)});
  const common = {fenceSha256: sha(closedBytes), manifestSha256: sha(manifestBytes), profileSha256: sha(profileBytes)};
  const verificationBytes = envelope({...verification, ...common});
  const authorizationBytes = envelope({...authorization, ...common, verificationSha256: sha(verificationBytes)});
  const releasedBytes = envelope({formatVersion: 1, kind: 'BOOTSTRAP_FENCE_RELEASED', fenceSha256: common.fenceSha256,
    authorizationSha256: sha(authorizationBytes), verificationSha256: sha(verificationBytes)});
  return {profile: profileBytes, 'manifest.json': manifestBytes, 'closed.json': closedBytes,
    'verification.json': verificationBytes, 'release-authorization.json': authorizationBytes, 'released.json': releasedBytes};
}

/** Pure: every measured contract must equal the live profile contract, except
 * the transitioned tools, whose contract may be old or new, and the
 * contract-only updates, whose measured value must already be `new` (the old
 * binary or file no longer exists) while the profile may still be old or new.
 * The re-seal carries verification.checks (profileContracts: true) forward, so
 * a contract that has drifted since the last seal must stop the transition
 * instead of being re-signed. */
export function assertContractsMeasured(measured, contracts, tools = TOOLS, updates = CONTRACT_UPDATES) {
  const transitioned = new Map(Object.values(tools).map(tool => [tool.contract, tool]));
  for (const key of Object.keys(CONTRACT_SOURCES)) {
    const tool = transitioned.get(key);
    const update = tool ? undefined : updates[key];
    const expected = tool ? [tool.old, tool.new] : update ? [update.new] : [contracts?.[key]];
    if (typeof measured[key] !== 'string' || !expected.includes(measured[key])) fail('HOST_CONTRACT_MISMATCH');
    if (tool && ![tool.old, tool.new].includes(contracts?.[key])) fail('PROFILE_UNEXPECTED');
    if (update && ![update.old, update.new].includes(contracts?.[key])) fail('PROFILE_UNEXPECTED');
  }
}

/** Pure: a resume may only finish this transition. Each live record and the
 * live profile must still be either the archived pre-transition bytes or the
 * exact re-sealed bytes; anything else (a later re-seal, a manual edit) stops
 * before it can be overwritten unarchived. */
export function assertResumable(live, archived, next) {
  for (const name of ['profile', ...RECORDS]) {
    if (!Buffer.isBuffer(live[name]) || !(live[name].equals(archived[name]) || live[name].equals(Buffer.from(next[name])))) {
      fail('LIVE_STATE_UNEXPECTED');
    }
  }
}

function readRecord(path) {
  const parsed = JSON.parse(fs.readFileSync(path, 'utf8'));
  if (!parsed || canonical(parsed) !== fs.readFileSync(path, 'utf8') || sha(canonical(parsed.record)) !== parsed.sha256) fail('RECORD_INVALID');
  return parsed.record;
}

function writeAtomic(directory, name, bytes, mode) {
  const temporary = `${directory}/${TEMP_PREFIX}${name}`;
  const fd = fs.openSync(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, mode);
  try { fs.writeFileSync(fd, bytes); fs.fchownSync(fd, 0, 0); fs.fchmodSync(fd, mode); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(temporary, `${directory}/${name}`);
  const dir = fs.openSync(directory, fs.constants.O_RDONLY);
  try { fs.fsyncSync(dir); } finally { fs.closeSync(dir); }
}

function trustedBytes(path, mode) {
  let parent = '';
  for (const component of path.split('/').slice(1, -1)) {
    parent += '/' + component;
    const info = fs.lstatSync(parent);
    if (!info.isDirectory() || info.uid !== 0 || (info.mode & 0o022)) fail('HOST_FILE_UNTRUSTED');
  }
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const info = fs.fstatSync(fd);
    if (!info.isFile() || info.uid !== 0 || info.gid !== 0 || info.nlink !== 1 || (info.mode & 0o7777) !== mode) fail('HOST_FILE_UNTRUSTED');
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}

function measureContracts() {
  return Object.fromEntries(Object.entries(CONTRACT_SOURCES).map(([key, [path, mode, options]]) =>
    [key, sha(trustedBytes(options?.realpath ? fs.realpathSync(path) : path, mode))]));
}

const fence = (operation, attempt) => {
  try {
    execFileSync(`${LIB}/bootstrap-fence`, attempt ? [operation, attempt] : [operation], {stdio: ['ignore', 'pipe', 'pipe']});
    return 'ALLOWED';
  } catch (error) { return String(error.stderr ?? '').trim() || 'DENIED'; }
};

/** Receipt fragment shared by --check and apply: every tool and contract-only
 * change this transition performs, as key -> {old, new}. */
const receiptChanges = () => ({
  tools: Object.fromEntries(Object.entries(TOOLS).map(([name, tool]) => [name, {old: tool.old, new: tool.new}])),
  contractUpdates: Object.fromEntries(Object.entries(CONTRACT_UPDATES).map(([key, update]) =>
    [key, {old: update.old, new: update.new}])),
});

/** Read-only rehearsal on the real host: re-seal the live records in memory and
 * evaluate them with the installed (unchanged) fence module. Writes nothing. */
async function checkTransition(staged) {
  const live = name => readRecord(`${BOOTSTRAP}/${name}`);
  const next = resealRecords({manifest: live('manifest.json'), closed: live('closed.json'),
    verification: live('verification.json'), authorization: live('release-authorization.json'),
    profile: JSON.parse(fs.readFileSync(PROFILE, 'utf8'))});
  const overlay = new Map([[PROFILE, next.profile], ...RECORDS.map(name => [`${BOOTSTRAP}/${name}`, next[name]]),
    ...Object.entries(staged).map(([name, bytes]) => [`${LIB}/${name}`, bytes])]);
  if (sha(trustedBytes(`${LIB}/bootstrap-fence.mjs`, 0o644)) !== FENCE_MODULE_SHA256) fail('FENCE_MODULE_UNEXPECTED');
  const {createBootstrapFenceGuard, readBootstrapTrustedFile} = await import(pathToFileURL(`${LIB}/bootstrap-fence.mjs`).href);
  const lock = fs.lstatSync(`${STATE}/host.lock`, {bigint: true});
  const guard = createBootstrapFenceGuard({
    assertRoot: () => {},
    readTrusted: (path, mode) => overlay.has(path) ? Buffer.from(overlay.get(path)) : readBootstrapTrustedFile(path, mode),
    list: directory => fs.readdirSync(directory),
    lockIdentity: () => ({device: String(lock.dev), inode: String(lock.ino)}),
    machineId: () => fs.readFileSync('/etc/machine-id', 'utf8').trim(),
  });
  const probe = (operation, attempt) => { try { guard(operation, attempt); return 'ALLOWED'; } catch (error) { return error.message; } };
  const probes = {deploy: probe('deploy'), postdeploy: probe('postdeploy'), rollback: probe('rollback'),
    forwardRecoveryWithoutAttempt: probe('forward-recovery'), legacyDeploy: probe('legacy-deploy')};
  if (probes.deploy !== 'ALLOWED' || probes.postdeploy !== 'ALLOWED' || probes.rollback !== 'ALLOWED'
    || !/ATTEMPT_REQUIRED/.test(probes.forwardRecoveryWithoutAttempt)
    || !/LEGACY_MUTATION_DISABLED/.test(probes.legacyDeploy)) fail('CHECK_FENCE_UNEXPECTED');
  return {formatVersion: 1, kind: 'OPS_R1_DB_GUARD_CHECK', writes: 0, probes, ...receiptChanges(),
    nextProfileSha256: sha(next.profile), nextReleasedSha256: sha(next['released.json'])};
}

export async function runTransition(staging, {check = false} = {}) {
  if (process.platform !== 'linux' || process.getuid?.() !== 0) fail('ROOT_LINUX_REQUIRED');
  if (!check) {
    for (const directory of [LIB, BOOTSTRAP, STATE, ...(fs.existsSync(ARCHIVE) ? [ARCHIVE] : [])]) {
      for (const name of fs.readdirSync(directory)) if (name.startsWith(TEMP_PREFIX)) fs.unlinkSync(`${directory}/${name}`);
    }
  }
  const installed = Object.fromEntries(Object.keys(TOOLS).map(name => [name, sha(fs.readFileSync(`${LIB}/${name}`))]));
  const state = Object.entries(TOOLS).every(([name, tool]) => installed[name] === tool.old) ? 'OLD'
    : Object.entries(TOOLS).every(([name, tool]) => installed[name] === tool.new) ? 'NEW' : fail('TOOL_STATE_UNKNOWN');
  if (check && state !== 'OLD') fail('CHECK_REQUIRES_PRE_TRANSITION_HOST');
  // Before the transition (and therefore in --check) the live profile must bind
  // the OLD guard and the OLD value of every contract-only update. A resume may
  // find the NEW guard already installed while the profile write did not happen
  // yet (interruption between the two atomic writes), so NEW state accepts
  // either value and re-seals from the archive. Every other contract is
  // re-measured from its live source.
  const liveContracts = JSON.parse(fs.readFileSync(PROFILE, 'utf8'))?.contracts;
  assertContractsMeasured(measureContracts(), liveContracts);
  const staleContracts = [...Object.values(TOOLS).map(tool => [tool.contract, tool.old]),
    ...Object.entries(CONTRACT_UPDATES).map(([key, update]) => [key, update.old])];
  if (state === 'OLD' && staleContracts.some(([key, old]) => liveContracts[key] !== old)) fail('PROFILE_UNEXPECTED');
  if (fs.existsSync(`${ARCHIVE}/transition.json`)) fail('TRANSITION_ALREADY_COMPLETE');
  const staged = Object.fromEntries(Object.entries(TOOLS).map(([name, tool]) => {
    const bytes = fs.readFileSync(`${staging}/${name}`);
    if (sha(bytes) !== tool.new) fail('STAGED_TOOL_MISMATCH');
    return [name, bytes];
  }));
  if (check) {
    if (fence('forward') !== 'ALLOWED') fail('CURRENT_FENCE_NOT_RELEASED');
    if (fs.existsSync(ARCHIVE)) fail('ARCHIVE_ALREADY_EXISTS');
    return checkTransition(staged);
  }
  const liveBytes = () => ({profile: fs.readFileSync(PROFILE),
    ...Object.fromEntries(RECORDS.map(name => [name, fs.readFileSync(`${BOOTSTRAP}/${name}`)]))});
  const resumed = state === 'NEW' || fs.existsSync(ARCHIVE);
  if (state === 'OLD' && fs.existsSync(ARCHIVE)) {
    // An interruption before the guard write leaves the host fully OLD. Resume
    // only from a complete archive whose inventory still equals the live bytes;
    // a partial archive holds copies only and must be removed by the operator.
    if (!fs.existsSync(`${ARCHIVE}/archive.json`)) fail('ARCHIVE_INCOMPLETE');
    const {files} = JSON.parse(fs.readFileSync(`${ARCHIVE}/archive.json`, 'utf8'));
    const live = liveBytes();
    for (const name of [...RECORDS, 'profile.json', ...Object.keys(TOOLS).map(tool => `tool-${tool}`)]) {
      const bytes = name === 'profile.json' ? live.profile : name.startsWith('tool-')
        ? fs.readFileSync(`${LIB}/${name.slice(5)}`) : live[name];
      if (files?.[name] !== sha(bytes)) fail('ARCHIVE_STALE');
    }
    if (fence('forward') !== 'ALLOWED') fail('CURRENT_FENCE_NOT_RELEASED');
  } else if (state === 'OLD') {
    if (fence('forward') !== 'ALLOWED') fail('CURRENT_FENCE_NOT_RELEASED');
    fs.mkdirSync(STATE + '/transitions', {recursive: true, mode: 0o700});
    fs.mkdirSync(ARCHIVE, {mode: 0o700});
    const inventory = {};
    for (const name of RECORDS) {
      const bytes = fs.readFileSync(`${BOOTSTRAP}/${name}`);
      writeAtomic(ARCHIVE, name, bytes, 0o600); inventory[name] = sha(bytes);
    }
    const profileBytes = fs.readFileSync(PROFILE);
    writeAtomic(ARCHIVE, 'profile.json', profileBytes, 0o600); inventory['profile.json'] = sha(profileBytes);
    for (const name of Object.keys(TOOLS)) {
      const bytes = fs.readFileSync(`${LIB}/${name}`);
      writeAtomic(ARCHIVE, `tool-${name}`, bytes, 0o600); inventory[`tool-${name}`] = sha(bytes);
    }
    writeAtomic(ARCHIVE, 'archive.json', canonical({formatVersion: 1, kind: 'OPS_R1_DB_GUARD_ARCHIVE',
      archivedAtUTC: new Date().toISOString(), files: inventory}), 0o600);
  } else if (!fs.existsSync(`${ARCHIVE}/archive.json`)) fail('RESUME_ARCHIVE_MISSING');
  const archive = JSON.parse(fs.readFileSync(`${ARCHIVE}/archive.json`, 'utf8'));
  for (const [name, digest] of Object.entries(archive.files)) {
    if (sha(fs.readFileSync(`${ARCHIVE}/${name}`)) !== digest) fail('ARCHIVE_CORRUPT');
  }
  const next = resealRecords({
    manifest: readRecord(`${ARCHIVE}/manifest.json`), closed: readRecord(`${ARCHIVE}/closed.json`),
    verification: readRecord(`${ARCHIVE}/verification.json`), authorization: readRecord(`${ARCHIVE}/release-authorization.json`),
    profile: JSON.parse(fs.readFileSync(`${ARCHIVE}/profile.json`, 'utf8')),
  });
  assertResumable(liveBytes(), {profile: fs.readFileSync(`${ARCHIVE}/profile.json`),
    ...Object.fromEntries(RECORDS.map(name => [name, fs.readFileSync(`${ARCHIVE}/${name}`)]))}, next);
  for (const [name, bytes] of Object.entries(staged)) {
    if (installed[name] !== TOOLS[name].new) writeAtomic(LIB, name, bytes, TOOLS[name].mode);
  }
  writeAtomic(STATE, 'profile.json', next.profile, 0o600);
  for (const name of RECORDS) writeAtomic(BOOTSTRAP, name, next[name], 0o600);
  const probes = {
    deploy: fence('deploy'), postdeploy: fence('postdeploy'), rollback: fence('rollback'),
    forwardRecoveryWithoutAttempt: fence('forward-recovery'), legacyDeploy: fence('legacy-deploy'),
  };
  if (probes.deploy !== 'ALLOWED' || probes.postdeploy !== 'ALLOWED' || probes.rollback !== 'ALLOWED'
    || !/ATTEMPT_REQUIRED/.test(probes.forwardRecoveryWithoutAttempt)
    || !/LEGACY_MUTATION_DISABLED/.test(probes.legacyDeploy)) fail('POST_TRANSITION_FENCE_UNEXPECTED');
  const receipt = {formatVersion: 1, kind: 'OPS_R1_DB_GUARD_TRANSITION', completedAtUTC: new Date().toISOString(),
    resumed, ...receiptChanges(),
    profileSha256: sha(next.profile), releasedSha256: sha(next['released.json']), probes};
  writeAtomic(ARCHIVE, 'transition.json', canonical(receipt), 0o600);
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const check = args[0] === '--check';
    const [staging, ...extra] = check ? args.slice(1) : args;
    if (!staging || extra.length || !staging.startsWith('/')) fail('ARGUMENTS_INVALID');
    process.stdout.write(canonical(await runTransition(staging, {check})));
    console.log(check ? 'OPS_R1_DB_GUARD_CHECK=PASS' : 'OPS_R1_DB_GUARD_TRANSITION=PASS');
  } catch (error) {
    console.error(/^OPS_R1_DB_GUARD_[A-Z_]+$/.test(error.message) ? error.message : 'OPS_R1_DB_GUARD_FAILED ' + error.message);
    process.exitCode = 1;
  }
}
