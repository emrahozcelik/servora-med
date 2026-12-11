// Disposable Linux root acceptance for pm-recovery-activation. The real
// wrapper, host-operation-lock.sh, flock, root ownership and the installed
// B1-01 fence wrapper run for real. Service, database and attempt data are
// synthetic; no systemd restart or production host is claimed. Never run
// against an installed host.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {dirname} from 'node:path';
import {BOOTSTRAP_TRANSITION_SOURCE_FILES} from './bootstrap-transition-host.mjs';
import {environmentBaseline} from '../scripts/deployment-controller.mjs';
import {FLAG_LINE, PRODUCTION_PATHS, envelope} from './pm-recovery-activation.mjs';

const enabled = process.env.PM_RECOVERY_ACTIVATION_CONTAINER_TEST === '1'
  && process.platform === 'linux' && process.getuid?.() === 0 && fs.existsSync('/.dockerenv');
const STATE = '/var/lib/servora-med/deploy';
const BOOT = STATE + '/bootstrap';
const LIB = '/usr/local/libexec/servora-med';
const TOOLDIR = '/usr/local/libexec/servora-med-pm-activation';
const TOOL = TOOLDIR + '/pm-recovery-activation';
const ENVFILE = '/etc/servora-med/servora-med.env';
const ENV = `NODE_ENV=production\nHEALTH_SCHEMA_VERSION=082_past_meeting_recovery\nSERVORA_RELEASE_SHA=${'c'.repeat(40)}\n`
  + 'CALENDAR_ENABLED=true\nWEB_PUSH_ENABLED=true\n';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = file => fs.readFileSync(new URL('../../' + file, import.meta.url));
const run = (file, args = []) => spawnSync(file, args, {encoding: 'utf8', timeout: 30000,
  env: {PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C', LC_ALL: 'C'}});
const output = r => r.stdout + r.stderr;
const ok = r => { assert.equal(r.status, 0, output(r)); return r.stdout; };
const write = (file, bytes, mode = 0o600, directoryMode = 0o755) => {
  fs.mkdirSync(dirname(file), {recursive: true, mode: directoryMode});
  fs.writeFileSync(file, bytes); fs.chmodSync(file, mode); fs.chownSync(file, 0, 0);
};
const snapshot = () => Object.fromEntries([ENVFILE, STATE + '/profile.json',
  ...['manifest.json', 'closed.json', 'verification.json', 'release-authorization.json', 'released.json']
    .map(name => BOOT + '/' + name)].map(file => [file, sha(fs.readFileSync(file))]));

function installHost() {
  for (const file of ['/var/lib/servora-med', '/etc/servora-med', TOOLDIR]) {
    assert.equal(fs.existsSync(file), false, 'refusing existing host state: ' + file);
  }
  ok(run('/usr/sbin/groupadd', ['--system', 'servora-med']));
  if (!fs.existsSync('/usr/bin/node')) fs.copyFileSync(process.execPath, '/usr/bin/node');
  fs.chmodSync('/usr/bin/node', 0o755);
  write('/etc/machine-id', '1'.repeat(32) + '\n', 0o444);
  for (const tool of BOOTSTRAP_TRANSITION_SOURCE_FILES) write(tool.path, source(tool.source), tool.mode);
  write('/etc/systemd/system/servora-med.service', '[Service]\nExecStart=/usr/bin/node dist/index.js\n', 0o644);
  write('/etc/chrony/chrony.conf', 'server time.example.test iburst\n', 0o644);
  fs.mkdirSync(STATE, {recursive: true, mode: 0o700}); fs.chmodSync(STATE, 0o700);
  write(STATE + '/host.lock', '', 0o600);
  fs.mkdirSync('/etc/servora-med', {mode: 0o750});
  fs.chownSync('/etc/servora-med', 0, Number(ok(run('/usr/bin/getent', ['group', 'servora-med'])).split(':')[2]));
  fs.writeFileSync(ENVFILE, ENV); fs.chmodSync(ENVFILE, 0o640);
  fs.chownSync(ENVFILE, 0, fs.statSync('/etc/servora-med').gid);
  const contracts = Object.fromEntries(PRODUCTION_PATHS.contractSpecs.map(spec =>
    [spec.key, sha(fs.readFileSync(spec.realpath ? fs.realpathSync(spec.path) : spec.path))]));
  const profile = JSON.stringify({formatVersion: 2, machineId: '1'.repeat(32), fqdn: 'app.example.test',
    databaseIdentity: {clusterId: '7', databaseOid: '16384', databaseName: 'servora_med'},
    envBaselineSha256: environmentBaseline(ENV), contracts}) + '\n';
  write(STATE + '/profile.json', profile);
  const lock = fs.lstatSync(STATE + '/host.lock');
  const manifest = envelope({formatVersion: 1, kind: 'BOOTSTRAP_MANAGEMENT_MANIFEST',
    files: BOOTSTRAP_TRANSITION_SOURCE_FILES.map(tool => ({path: tool.path, mode: tool.mode,
      sha256: sha(fs.readFileSync(tool.path))})).sort((a, b) => a.path < b.path ? -1 : 1)});
  const closed = envelope({formatVersion: 1, kind: 'BOOTSTRAP_FENCE_CLOSED', fenceId: '11111111-1111-4111-8111-111111111111',
    machineId: '1'.repeat(32), manifestSha256: sha(manifest), hostLock: {device: String(lock.dev), inode: String(lock.ino)}});
  const checks = Object.fromEntries(['toolClosure', 'mutationCoverage', 'delegatedAccess', 'noPendingOperation',
    'historicalPreservation', 'canonicalTrustedTime', 'profileContracts', 'serviceUnchanged'].map(key => [key, true]));
  const verification = envelope({formatVersion: 1, kind: 'BOOTSTRAP_RELEASE_VERIFICATION', fenceSha256: sha(closed),
    manifestSha256: sha(manifest), profileSha256: sha(profile), checks});
  const authorization = envelope({formatVersion: 1, kind: 'BOOTSTRAP_RELEASE_AUTHORIZATION', fenceSha256: sha(closed),
    manifestSha256: sha(manifest), profileSha256: sha(profile), verificationSha256: sha(verification),
    scope: 'ENABLE_APPROVAL_GATED_MANAGEMENT'});
  const released = envelope({formatVersion: 1, kind: 'BOOTSTRAP_FENCE_RELEASED', fenceSha256: sha(closed),
    authorizationSha256: sha(authorization), verificationSha256: sha(verification)});
  fs.mkdirSync(BOOT, {mode: 0o700}); fs.chmodSync(BOOT, 0o700);
  for (const [name, bytes] of Object.entries({'manifest.json': manifest, 'closed.json': closed,
    'verification.json': verification, 'release-authorization.json': authorization, 'released.json': released})) {
    write(BOOT + '/' + name, bytes);
  }
  fs.mkdirSync(TOOLDIR, {mode: 0o755});
  write(TOOL, source('ops/recovery-tools/pm-recovery-activation'), 0o750);
  write(TOOL + '.mjs', source('ops/recovery-tools/pm-recovery-activation.mjs'), 0o644);
}

const fenceDeploy = () => run(LIB + '/bootstrap-fence', ['deploy']);
const tool = args => run(TOOL, args);
const json = r => JSON.parse(ok(r));

test('root activation and rollback keep normal deploy and R4 aligned', {skip: !enabled}, async () => {
  installHost();
  ok(fenceDeploy());
  const original = snapshot();
  const status = json(tool(['--status']));
  assert.equal(status.flag, 'ABSENT');
  assert.equal(status.envBaselineMatchesProfile, true);
  assert.equal(status.fenceAllowsNormalDeploy, true);

  // Refusals leave every byte unchanged.
  assert.match(output(tool(['--apply', 'enable'])), /PM_RECOVERY_ACTIVATION_ARGUMENTS_INVALID/);
  const holder = spawn('/usr/bin/flock', [STATE + '/host.lock', '/bin/sleep', '30'], {stdio: 'ignore', detached: true});
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.match(output(tool(['--check', 'enable'])), /HOST_DEPLOYMENT_LOCK_BUSY/);
  const exited = new Promise(resolve => holder.on('exit', resolve));
  process.kill(-holder.pid, 'SIGKILL');
  await exited;
  await new Promise(resolve => setTimeout(resolve, 200));
  write(STATE + '/active.json', '{}\n');
  assert.match(output(tool(['--check', 'enable'])), /RECOVERY_ATTEMPT_PENDING/);
  fs.rmSync(STATE + '/active.json');
  fs.appendFileSync(TOOL + '.mjs', '// tampered\n');
  assert.match(output(tool(['--status'])), /PM_RECOVERY_ACTIVATION_TOOL_UNTRUSTED/);
  write(TOOL + '.mjs', source('ops/recovery-tools/pm-recovery-activation.mjs'), 0o644);
  assert.deepEqual(snapshot(), original);

  const check = json(tool(['--check', 'enable']));
  assert.equal(check.status, 'CHECK_OK');
  assert.deepEqual(snapshot(), original);
  assert.match(output(tool(['--apply', 'enable', '--expected-profile', 'f'.repeat(64),
    '--expected-next-profile', check.nextProfileSha256])), /OLD_PROFILE_MISMATCH/);
  assert.deepEqual(snapshot(), original);

  const applied = json(tool(['--apply', 'enable', '--expected-profile', check.profileSha256,
    '--expected-next-profile', check.nextProfileSha256]));
  assert.equal(applied.status, 'ACTIVATION_APPLIED');
  const env = fs.readFileSync(ENVFILE, 'utf8');
  assert.equal(env, ENV + FLAG_LINE + '\n');
  const envStat = fs.statSync(ENVFILE);
  assert.equal(envStat.mode & 0o7777, 0o640);
  assert.equal(envStat.uid, 0);
  assert.equal(envStat.gid, fs.statSync('/etc/servora-med').gid);
  const profile = JSON.parse(fs.readFileSync(STATE + '/profile.json', 'utf8'));
  assert.equal(profile.envBaselineSha256, environmentBaseline(env));
  ok(fenceDeploy());
  const enabledStatus = json(tool(['--status']));
  assert.equal(enabledStatus.flag, 'ENABLED');
  assert.equal(enabledStatus.envBaselineMatchesProfile, true);
  for (const file of fs.readdirSync(STATE)) assert.doesNotMatch(file, /^\.pm-recovery-activation-/);

  const rollback = json(tool(['--check', 'disable']));
  assert.equal(rollback.nextProfileSha256, original[STATE + '/profile.json']);
  json(tool(['--apply', 'disable', '--expected-profile', rollback.profileSha256,
    '--expected-next-profile', rollback.nextProfileSha256]));
  assert.deepEqual(snapshot(), original);
  ok(fenceDeploy());
  assert.equal(json(tool(['--status'])).flag, 'ABSENT');
  assert.equal(fs.readdirSync(STATE + '/transitions/pm-recovery-flag/completed').length, 2);
});
