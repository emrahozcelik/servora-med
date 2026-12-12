// Root-only outcome review flag activation and rollback with an R4 host-profile re-seal.
//
// JOB_OUTCOME_REVIEW_ENABLED lives in /etc/servora-med/servora-med.env. Its
// line changes the R4 environment baseline (profile.envBaselineSha256), which
// attempt-bound recovery and forward routes verify. The profile bytes in turn
// are bound by the B1-01 fence (verification/release-authorization/released),
// which every normal deploy verifies. This tool changes exactly those five
// things together, under the host lock, from archived bytes, so that neither
// the normal deploy nor the R4 path is left unusable:
//
//   env:     append or remove the single line JOB_OUTCOME_REVIEW_ENABLED=true
//   profile: envBaselineSha256 only (every other field and contract unchanged)
//   fence:   profileSha256 (+ dependent hashes) in the three release records
//
// It never restarts the service, touches the database, a release, a tool or
// any other env line. Not part of the release artifact; never add it to
// deploy sudoers. The CLI accepts no path, force or recovery selector.
import {execFileSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import fsDefault from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const FLAG_KEY = 'JOB_OUTCOME_REVIEW_ENABLED';
export const FLAG_LINE = FLAG_KEY + '=true';
export const DIRECTIONS = Object.freeze(['enable', 'disable']);
export const PROFILE_KEYS = Object.freeze(['formatVersion', 'machineId', 'fqdn', 'databaseIdentity',
  'envBaselineSha256', 'contracts']);
export const RESEALED_RECORDS = Object.freeze(['verification.json', 'release-authorization.json', 'released.json']);
export const FIXED_RECORDS = Object.freeze(['manifest.json', 'closed.json']);
const TEMP_PREFIX = '.outcome-review-activation-';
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
  transitionsDir: STATE + '/transitions/outcome-review-flag',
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

const fail = code => { throw new Error('OUTCOME_REVIEW_ACTIVATION_' + code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value) + '\n';
export const envelope = record => canonical({record, sha256: sha(canonical(record))});

export function parseArguments(argv) {
  if (argv.length===1 && argv[0]==='--status') return {mode:'status'};
  const [op,direction,option,digest]=argv;
  if (!DIRECTIONS.includes(direction)) fail('ARGUMENTS_INVALID');
  if (argv.length===2 && op==='--check') return {mode:'check',direction};
  if (argv.length!==4 || !['--apply','--resume','--finish'].includes(op)
      || option!=='--digest' || !HEX64.test(digest)) fail('ARGUMENTS_INVALID');
  return {mode:op.slice(2),direction,digest};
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
  if (typeof nextBaseline!=='string'||!HEX64.test(nextBaseline)||nextBaseline === baseline) fail('ENV_INVALID');
  const nextProfile = canonical({...profileRecord, envBaselineSha256: nextBaseline});

  parseProfile(Buffer.from(nextProfile));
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
    if (/^OUTCOME_REVIEW_ACTIVATION_/.test(caught.message)) throw caught;
    fail(error);
  } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch {} } }
}

function writeAtomic(file, bytes, {mode, uid, gid, fs, beforePublish}) {
  // The bootstrap fence rejects every unexpected directory member.
  // A killed write must leave its unpublished temp outside that directory.
  const stageDir=path.dirname(file)===PRODUCTION_PATHS.bootstrapDir?STATE:path.dirname(file);
  const temp = path.join(stageDir, TEMP_PREFIX + path.basename(file) + '.' + randomUUID());
  let fd, renamed = false;
  try {
    fd = fs.openSync(temp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL
      | fs.constants.O_NOFOLLOW, 0o600);
    fs.writeFileSync(fd, bytes);
    if (process.getuid?.() === 0) fs.fchownSync(fd, uid, gid);
    fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    beforePublish?.();
    fs.renameSync(temp, file);
    renamed = true;
    const directory = fs.openSync(path.dirname(file), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
    try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
    if (stageDir!==path.dirname(file)) syncDir(stageDir);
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

export async function productionDeps() {
  const manifestBefore = parseEnvelope(readRoot(BOOT_MANIFEST));
  const fenceFile=LIB+'/bootstrap-fence.mjs';
  if (sha(readRoot(fenceFile,0o644))!==manifestBefore.files?.find(f=>f.path===fenceFile)?.sha256) fail('TOOL_UNTRUSTED');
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
    const visited=new Set();
    const guard=fence.createBootstrapFenceGuard({
      assertRoot: () => { if (process.platform !== 'linux' || process.getuid?.() !== 0) fail('ROOT_REQUIRED'); },
      readTrusted: (file, mode) => {
        if(!byPath.has(file))return fence.readBootstrapTrustedFile(file,mode);
        visited.add(file);
        return Buffer.from(byPath.get(file));
      },
      list: directory => fsDefault.readdirSync(directory),
      lockIdentity,
      machineId: () => fsDefault.readFileSync('/etc/machine-id', 'utf8').trim(),
    });
    return (...args)=>{
      visited.clear();
      const result=guard(...args);
      if(visited.size!==byPath.size)fail('INCOMPLETE_FENCE_PROBE');
      return result;
    };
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
  assertTools();
  return execute(options,await productionDeps());
}


const fs=fsDefault;
const P=PRODUCTION_PATHS;
const BOOT_MANIFEST=P.bootstrapDir+'/manifest.json';
const TOOL='/usr/local/libexec/servora-med-outcome-activation/outcome-review-activation';
const BLOCK=STATE+'/activation.block';
const WRITER_BLOCK=STATE+'/outcome-writers.block';
const condition='[Unit]\nConditionPathExists=!'+WRITER_BLOCK+'\n';
const ROOT=P.transitionsDir;
const META={uid:0,gid:0,mode:0o600,fs,anchor:'/'};
const readRoot=(file,mode=0o600)=>trustedRead(file,{...META,mode}).bytes;
function exists(file) {
  try {fs.lstatSync(file);return true;} catch(error){if(error.code==='ENOENT')return false;throw error;}
}
function json(file) {
  const bytes=readRoot(file);
  const record=JSON.parse(bytes);
  if(!bytes.equals(Buffer.from(canonical(record))))fail('NONCANONICAL_RECORD');
  return record;
}
function syncDir(dir) {
  const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
  try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function publish(file,bytes) {
  if(exists(file))fail('ALREADY_PUBLISHED');
  writeAtomic(file,bytes,META);
}
function mkdir(dir) {
  if(!exists(dir))fs.mkdirSync(dir,{mode:0o700});
  trustedParents(dir+'/x',META);
  const st=fs.lstatSync(dir);
  if(st.gid!==0||(st.mode&0o7777)!==0o700)fail('DIRECTORY_UNTRUSTED');
  syncDir(path.dirname(dir));
}
function assertTools() {
  const wrapper=readRoot(TOOL,0o750),module=readRoot(TOOL+'.mjs',0o644);
  if(fileURLToPath(import.meta.url)!==TOOL+'.mjs' ||
    !wrapper.toString().includes('readonly MODULE_SHA256='+sha(module)+'\n'))fail('TOOL_UNTRUSTED');
  const lock=fs.lstatSync(P.lockFile,{bigint:true}),held=fs.fstatSync(9,{bigint:true});
  if(!lock.isFile()||lock.dev!==held.dev||lock.ino!==held.ino||lock.uid!==0n||lock.gid!==0n||
    lock.nlink!==1n||(lock.mode&0o7777n)!==0o600n)fail('HOST_LOCK_REQUIRED');
  execFileSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',9]});
  return {wrapper:sha(wrapper),module:sha(module),lock:[String(lock.dev),String(lock.ino)],
    library:sha(readRoot(LIB+'/host-operation-lock.sh',0o644)),fence:sha(readRoot(LIB+'/bootstrap-fence.mjs',0o644))};
}
const writers=['servora-med.service','servora-med-backup-worker.service','servora-med-backup.service',
  'servora-med-backup-manual.service','servora-med-postdeploy-backup.service'];
const timer='servora-med-backup.timer';
function validateUnits() {
  const status=execFileSync('/usr/bin/systemctl',['show',timer,'--all',
    '--property=ActiveState,SubState,LoadState,Job'],{encoding:'utf8',timeout:5000});
  const timerState=Object.fromEntries(status.trim().split('\n').map(l=>l.split('=')));
  if(timerState.LoadState!=='loaded'||timerState.ActiveState!=='inactive'||
     timerState.SubState!=='dead'||timerState.Job!=='')fail('TIMER_NOT_DRAINED');
  // Independently require a durable, loaded, negative condition on every writer.
  for(const name of writers){
    const marker='/etc/systemd/system/'+name+'.d/85-outcome-maintenance.conf';
    if(readRoot(marker,0o644).toString()!==condition)fail('WRITER_BARRIER_MISSING');
    const lines=execFileSync('/usr/bin/systemctl',['show',name,'--all',
      '--property=ActiveState,SubState,MainPID,ControlPID,ControlGroup,NeedDaemonReload,LoadState,DropInPaths,Job'],{encoding:'utf8',timeout:5000});
    const states=Object.fromEntries(lines.trim().split('\n').map(l=>l.split('=')));
    if(states.LoadState!=='loaded'||states.NeedDaemonReload!=='no'||states.DropInPaths!==marker||
       states.ActiveState!=='inactive'||states.SubState!=='dead'||
       states.MainPID!=='0'||states.ControlPID!=='0'||states.Job!==''||states.ControlGroup!=='' )fail('WRITER_NOT_DRAINED');
  }
}
// The independently authorized drain is already durable when evidence is measured.
function assertQuarantine(evidence,direction) {
  const marker=readRoot(WRITER_BLOCK);
  if(marker.toString()!==canonical({kind:'OUTCOME_WRITER_DRAIN',direction,writerGeneration:evidence.writerGeneration})||
    fs.lstatSync(WRITER_BLOCK).ctimeMs>=evidence.observedAt)fail('WRITER_BARRIER_MISMATCH');
}
function verifyHost(old,envGid,deps,direction,nonce,deadline,evidence) {
  if(!/^[0-9a-f-]{36}$/.test(nonce)||!Number.isSafeInteger(deadline))fail('APPROVAL_INVALID');
  const context={...deps,fs};
  assertHostConsistent(P,old.profile,context);
  const env=old.env.toString('utf8');
  if(!Buffer.from(env).equals(old.env))fail('ENV_INVALID');
  const field=key=>{
    const lines=env.split('\n').filter(l=>new RegExp('^\\s*(?:export\\s+)?'+key+'\\s*=').test(l));
    if(lines.length!==1||!lines[0].startsWith(key+'='))fail('ENV_UNEXPECTED');
    return lines[0].slice(key.length+1);
  };
  const release=field('SERVORA_RELEASE_SHA');
  if(!/^[0-9a-f]{40}$/.test(release)||field('HEALTH_SCHEMA_VERSION')!=='083_outcome_review'
    ||['PAST_MEETING_RECOVERY_ENABLED','JOB_ASSIGNMENT_WINDOW_ENABLED','LATENESS_ALERTS_ENABLED']
      .some(k=>field(k)!=='true'))fail('UNEXPECTED_RELEASE');
  if(evidence.release!==release||evidence.profile!==sha(old.profile)||evidence.schema!=='083_outcome_review'||
    evidence.pendingIntents!==0||evidence.pendingAttempts!==0||evidence.pendingRestores!==0||
    !Number.isSafeInteger(evidence.pid)||evidence.pid<=1||!Number.isSafeInteger(evidence.startedAt)||
    !Number.isSafeInteger(evidence.observedAt)||evidence.startedAt<=0||evidence.startedAt>=evidence.observedAt||
    evidence.writerSet!==sha(canonical({writers,timer}))||evidence.detachedWriters!==0||
    evidence.extendedMetadata!==false||
    evidence.observedAt>Date.now()||evidence.database!==sha(canonical(parseProfile(old.profile).databaseIdentity))||
    evidence.observedAt>deadline-900000||deadline-evidence.observedAt>1800000||
    !['writerGeneration','ledger','localHealth','externalHealth','database'].every(k=>HEX64.test(evidence[k])))
    fail('PREFLIGHT_INVALID');
  const plan=planActivation({direction,env:old.env,profile:old.profile,records:old,environmentBaseline:deps.environmentBaseline});
  if(Object.values(plan.next).some(bytes=>bytes.length>1024*1024))fail('CANDIDATE_TOO_LARGE');
  for(const image of [plan.old,plan.next]){
    const overlay=new Map(['profile',...RESEALED_RECORDS].map(k=>[k,image[k]]));
    if(!fenceProbes(deps.createFence,overlay).ok)fail('FENCE_UNEXPECTED');
  }
  if(fs.statSync(STATE).dev!==fs.statSync(P.bootstrapDir).dev)fail('CROSS_DEVICE_FENCE');
  const files=Object.entries(targetFiles(P)).map(([name,spec])=>({name,path:spec.file,mode:spec.mode,
    uid:0,gid:name==='env'?envGid:0,old:sha(old[name]),next:sha(plan.next[name]??old[name])}));
  const data={version:1,direction,nonce,deadline,release,preflight:sha(canonical(evidence)),
    tools:assertTools(),files,order:TARGETS,barrier:BLOCK,writerBarrier:WRITER_BLOCK,conditionSha256:sha(condition),writers,timer};
  return {...plan,data,digest:sha(canonical(data))};
}
function assertPrefix(plan,envGid) {
  const current=readLive(P,META);
  if(current.envGid!==envGid)fail('ENV_GROUP_DRIFT');
  let written=0;
  for(const name of TARGETS){
    if(current.live[name].equals(plan.next[name])){
      if(TARGETS[written]!==name)fail('INVALID_PREFIX');
      written++;
    }else if(!current.live[name].equals(plan.old[name]))fail('CAS_FAILED');
  }
  for(const name of FIXED_RECORDS)if(!current.live[name].equals(plan.old[name]))fail('FIXED_DRIFT');
  return written;
}
function execute({mode,direction,digest},deps) {
  deps.assertLock(P);
  const closing=mode==='finish';
  const resume=mode==='resume'||closing;
  if(mode==='status'&&(exists(BLOCK)||exists(WRITER_BLOCK))){
    const pending={status:'MAINTENANCE',blocked:exists(BLOCK),writersBlocked:exists(WRITER_BLOCK)};
    if(!pending.blocked)return pending;
    const state=json(BLOCK);
    if(state.kind!=='OUTCOME_REVIEW_MAINTENANCE'||!HEX64.test(state.digest))return {status:'FOREIGN_MAINTENANCE'};
    const dir=ROOT+'/'+state.digest;
    return {...pending,digest:state.digest,archive:exists(dir),receiptPresent:exists(dir+'/receipt.json')};
  }
  assertNoPendingState({...P,pendingMarkers:P.pendingMarkers.filter(f=>!resume||f!==BLOCK)},META);
  const {live,envGid}=readLive(P,META);
  if(mode==='status')return {flag:flagState(live.env.toString()),profileSha256:sha(live.profile),
    envBaselineMatchesProfile:deps.environmentBaseline(live.env.toString())===parseProfile(live.profile).envBaselineSha256,
    fenceAllowsNormalDeploy:fenceProbes(deps.createFence,new Map()).ok};
  const now=Date.now();
  validateUnits();
  const archive=ROOT+'/'+digest;
  const evidence=json(resume?archive+'/preflight.json':STATE+'/outcome-preflight.json');
  if(mode==='check'){
    assertQuarantine(evidence,direction);
    if(exists('/proc/'+evidence.pid))fail('OLD_PROCESS_PRESENT');
    const plan=verifyHost(live,envGid,deps,direction,randomUUID(),now+900000,evidence);
    return {status:'CHECK_OK',writes:0,digest:plan.digest,plan:plan.data};
  }
  const barrier=canonical({kind:'OUTCOME_REVIEW_MAINTENANCE',direction,digest});
  const blocked=exists(BLOCK);
  if(blocked&&(!resume||readRoot(BLOCK).toString()!==barrier))fail('FOREIGN_BARRIER');
  const closed=exists(archive+'/closed.json');
  if((!resume&&exists(archive))||(closed&&!closing))fail('APPROVAL_USED');
  if(!closed||exists(WRITER_BLOCK))assertQuarantine(evidence,direction);
  if(!resume&&exists('/proc/'+evidence.pid))fail('OLD_PROCESS_PRESENT');
  const grant=json(resume?archive+'/grant.json':STATE+'/outcome-approval.json');
  if(grant.digest!==digest||grant.direction!==direction||grant.operation!=='apply')fail('APPROVAL_INVALID');
  if(!blocked && !closed && (now>=grant.deadline || grant.deadline-now>900000))fail('APPROVAL_EXPIRED');
  const old=resume?Object.fromEntries(Object.keys(targetFiles(P)).map(k=>[k,readRoot(archive+'/old-'+k)])):live;
  const plan=verifyHost(old,envGid,deps,direction,grant.nonce,grant.deadline,evidence);
  if(plan.digest!==digest)fail('PLAN_MISMATCH');
  if(!resume){
    mkdir(path.dirname(ROOT));mkdir(ROOT);
    const stage=ROOT+'/.stage-'+randomUUID();
    mkdir(stage);
    for(const name of Object.keys(old))publish(stage+'/old-'+name,old[name]);
    publish(stage+'/preflight.json',canonical(evidence));
    publish(stage+'/plan.json',canonical(plan.data));
    publish(stage+'/grant.json',canonical(grant));
    syncDir(stage);
    fs.renameSync(stage,archive);
  }
  syncDir(ROOT);
  if(!readRoot(archive+'/plan.json').equals(Buffer.from(canonical(plan.data))))fail('ARCHIVE_INVALID');
  const receiptPath=archive+'/receipt.json';
  const done=archive+'/closed.json';
  if(!blocked&&closed&&exists(WRITER_BLOCK))fail('BARRIER_MISSING');
  if(!blocked&&!closed){
    if(closing||exists(receiptPath)||assertPrefix(plan,envGid)!==0)fail('BARRIER_MISSING');
    if(Date.now()>=grant.deadline)fail('APPROVAL_EXPIRED');
    publish(BLOCK,barrier);
  }
  syncDir(STATE);
  if(!closed)assertQuarantine(evidence,direction);
  validateUnits();
  const files=targetFiles(P);
  const start=assertPrefix(plan,envGid);
  if((exists(receiptPath)||closing)&&start!==TARGETS.length)fail('RECEIPT_DRIFT');
  for(const [i,name] of TARGETS.entries()){
    const spec=files[name];
    if(i<start){
      // A previous process may have died after rename but before directory sync.
      syncDir(path.dirname(spec.file));
      continue;
    }
    const beforePublish=()=>{
      assertQuarantine(evidence,direction);
      if(assertPrefix(plan,envGid)!==i ||readRoot(BLOCK).toString()!==barrier)fail('CAS_FAILED');
    };
    beforePublish();
    writeAtomic(spec.file,plan.next[name],{...META,mode:spec.mode,gid:name==='env'?envGid:0,beforePublish});
  }
  if(assertPrefix(plan,envGid)!==TARGETS.length||!fenceProbes(deps.createFence,new Map()).ok)fail('READBACK_INVALID');
  assertHostConsistent(P,plan.next.profile,META);
  if((!closed||blocked)&&readRoot(BLOCK).toString()!==barrier)fail('BARRIER_MISSING');
  const record={kind:'OUTCOME_REVIEW_COMPLETED',direction,digest,profile:sha(plan.next.profile),
    env:sha(plan.next.env),released:sha(plan.next['released.json'])};
  if(!exists(receiptPath)){
    if(closing)fail('RECEIPT_MISSING');
    publish(receiptPath,canonical({...record,completedAt:Date.now()}));
  }
  syncDir(archive);
  const receipt=json(receiptPath);
  if(!Number.isSafeInteger(receipt.completedAt)||canonical(receipt)!==canonical({...record,completedAt:receipt.completedAt}))
    fail('RECEIPT_INVALID');
  const receiptSha256=sha(canonical(receipt));
  if(!closing)return {status:'RECEIPT_VERIFIED',receiptSha256,receipt,maintenance:true};
  const finish=json(closed?done:STATE+'/outcome-finish.json');
  if(finish.operation!=='release-maintenance'||finish.digest!==digest||finish.receiptSha256!==receiptSha256||
    !Number.isSafeInteger(finish.deadline)||(!closed&&(Date.now()>=finish.deadline||finish.deadline>Date.now()+900000)))fail('FINISH_INVALID');
  if(!exists(done))publish(done,canonical(finish));
  if(json(done).digest!==digest||json(done).receiptSha256!==receiptSha256)fail('FINISH_INVALID');
  syncDir(archive);
  if(blocked){
    if(readRoot(BLOCK).toString()!==barrier)fail('BARRIER_MISSING');
    if(exists(WRITER_BLOCK)){
      assertQuarantine(evidence,direction);
      fs.unlinkSync(WRITER_BLOCK);
    }
    syncDir(STATE);
    fs.unlinkSync(BLOCK);
  }
  syncDir(STATE);
  return {status:'OFFLINE_VERIFIED',receiptSha256,restart:'SEPARATE_AUTHORIZATION_REQUIRED'};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli(process.argv.slice(2)).then(result => {
    process.stdout.write(canonical(result));
  }).catch(error => {
    process.stderr.write((/^OUTCOME_REVIEW_ACTIVATION_[A-Z_]+$/.test(error?.message ?? '')
      ? error.message : 'OUTCOME_REVIEW_ACTIVATION_FAILED') + '\n');
    process.exitCode = 1;
  });
}
