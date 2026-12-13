// Only run with an empty disposable container root and no production mounts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { dirname } from 'node:path';
import test from 'node:test';
import { REQUIRED_MANAGEMENT_FILES } from '../scripts/bootstrap-fence.mjs';
import { CONTRACT_SOURCES } from '../recovery-tools/db-guard-transition.mjs';
import { stageHostReadiness } from '../recovery-tools/stage-host-readiness.mjs';
import { fenceFixture, hash, encode, LIB, ROOT } from './bootstrap-fence-fixture.mjs';

const state = '/var/lib/servora-med/deploy';
const enabled = process.env.MOD008_ISOLATED_TEST === '1';
test('fixed-path maintenance and normal deploy preflight on Linux', { skip: !enabled }, () => {
  assert.equal(process.platform, 'linux');
  assert.equal(process.getuid(), 0);
  assert.ok(fs.existsSync('/.dockerenv') || fs.statfsSync('/').type === 0x01021994);
  for (const path of [LIB, '/var/lib/servora-med', '/opt/servora-med', '/etc/servora-med',
    CONTRACT_SOURCES.unitSha256[0], CONTRACT_SOURCES.timeConfigSha256[0]]) {
    assert.ok(!fs.existsSync(path), 'refusing an existing installation');
  }
  const write = (path, bytes, mode = 0o600) => {
    fs.mkdirSync(dirname(path), { recursive: true, mode: 0o755 });
    fs.writeFileSync(path, bytes, { mode, flag: 'wx' });
  };
  if (!fs.existsSync('/usr/bin/node')) fs.symlinkSync(process.execPath, '/usr/bin/node');
  if (!fs.existsSync('/etc/machine-id')) write('/etc/machine-id', '1'.repeat(32) + '\n', 0o444);
  if (!fs.existsSync('/root')) fs.mkdirSync('/root', { mode: 0o700 });
  const candidate = stageHostReadiness('/root/readiness');
  const f = fenceFixture(REQUIRED_MANAGEMENT_FILES);
  for (const tool of f.manifest.files) {
    const name = tool.path.slice(LIB.length + 1);
    const source = ['deploy-production-host', 'bootstrap-fence'].includes(name) ? name + '.sh' : name;
    const bytes = fs.readFileSync(new URL('../scripts/' + source, import.meta.url));
    write(tool.path, bytes, tool.mode);
    tool.sha256 = hash(bytes);
  }
  write(CONTRACT_SOURCES.unitSha256[0], 'unit', 0o644);
  write(CONTRACT_SOURCES.timeConfigSha256[0], 'chrony', 0o644);
  write(state + '/host.lock', '');
  const stat = fs.statSync(state + '/host.lock', { bigint: true });
  f.fence.hostLock = { device: String(stat.dev), inode: String(stat.ino) };
  f.fence.machineId = fs.readFileSync('/etc/machine-id', 'utf8').trim();
  const contracts = Object.fromEntries(Object.entries(CONTRACT_SOURCES)
    .map(([key, [path]]) => [key, hash(fs.readFileSync(path))]));
  const profile = state + '/profile.json';
  const publish = () => {
    const bytes = JSON.stringify({ formatVersion: 2, machineId: f.fence.machineId, contracts }) + '\n';
    fs.writeFileSync(profile, bytes, { mode: 0o600 });
    f.fence.manifestSha256 = hash(encode(f.manifest));
    const common = { manifestSha256: f.fence.manifestSha256, fenceSha256: hash(encode(f.fence)), profileSha256: hash(bytes) };
    Object.assign(f.verification, common);
    Object.assign(f.authorization, common, { verificationSha256: hash(encode(f.verification)) });
    Object.assign(f.release, { fenceSha256: common.fenceSha256, authorizationSha256: hash(encode(f.authorization)),
      verificationSha256: f.authorization.verificationSha256 });
    fs.mkdirSync(ROOT, { recursive: true, mode: 0o700 });
    for (const [name, record] of Object.entries({ manifest: f.manifest, closed: f.fence, verification: f.verification,
      'release-authorization': f.authorization, released: f.release })) {
      fs.writeFileSync(ROOT + '/' + name + '.json', encode(record), { mode: 0o600 });
    }
  };
  publish();
  const snapshot = () => [profile, state + '/host.lock', ...fs.readdirSync(ROOT).map(n => ROOT + '/' + n)]
    .map(path => [hash(fs.readFileSync(path)), fs.statSync(path, { bigint: true }).mtimeNs]);
  const run = (cmd, args) => spawnSync(LIB + '/' + cmd, args, { encoding: 'utf8', timeout: 10000 });
  const command = action => spawnSync(candidate + '/host-readiness-transition', [action],
    { encoding: 'utf8', timeout: 20000 });
  const transition = action => {
    const result = command(action);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  };
  const affected = [LIB + '/bootstrap-fence.mjs', LIB + '/bootstrap-fence',
    ...['manifest', 'closed', 'verification', 'release-authorization', 'released'].map(n => ROOT + '/' + n + '.json')];
  const contents = () => affected.map(path => fs.readFileSync(path));
  const original = contents();
  const archive = state + '/mod008-original.json';
  const prior = snapshot();
  assert.deepEqual(transition('--check'), { action: '--check', position: 0, goal: 7, writes: 0 });
  assert.deepEqual(snapshot(), prior);
  assert.equal(fs.existsSync(archive), false);
  assert.deepEqual(contents(), original);

  const held = spawnSync('flock', ['-n', state + '/host.lock', candidate + '/host-readiness-transition', '--apply'],
    { encoding: 'utf8', timeout: 10000 });
  assert.match(held.stderr, /HOST_DEPLOYMENT_LOCK_BUSY/);
  const staged = candidate + '/bootstrap-fence.sh';
  const cleanBytes = fs.readFileSync(staged);
  fs.appendFileSync(staged, '# changed');
  assert.match(command('--apply').stderr, /MOD008_PIN_MISMATCH/);
  fs.writeFileSync(staged, cleanBytes);
  write(state + '/active.json', '{}');
  assert.match(command('--apply').stderr, /RECOVERY_ATTEMPT_PENDING/);
  fs.unlinkSync(state + '/active.json');
  assert.equal(fs.existsSync(archive), false);
  const unit = CONTRACT_SOURCES.unitSha256[0];
  fs.writeFileSync(unit, 'other');
  assert.match(command('--apply').stderr, /CONTRACT_DRIFT_unitSha256/);
  fs.writeFileSync(unit, 'unit');
  assert.equal(fs.existsSync(archive), false);

  assert.equal(transition('--apply').writes, 8);
  const installed = contents();
  const archived = fs.readFileSync(archive);
  assert.equal(transition('--apply').writes, 0);
  assert.equal(transition('--check-rollback').writes, 0);
  assert.deepEqual(contents(), installed);
  assert.equal(transition('--rollback').writes, 7);
  assert.deepEqual(contents(), original);
  assert.equal(transition('--rollback').writes, 0);
  assert.equal(JSON.parse(run('bootstrap-fence', ['deploy']).stdout).fileContracts, undefined);

  // Reproduce disk states at both sides of the wrapper switch and during
  // record publication. No fault-injection switch exists in the root CLI.
  const interrupt = position => affected.forEach((path, index) =>
    fs.writeFileSync(path, index < position ? installed[index] : original[index]));
  interrupt(1);
  assert.notEqual(run('bootstrap-fence', ['deploy']).status, 0);
  assert.equal(transition('--apply').writes, 6);
  assert.deepEqual(contents(), installed);
  interrupt(5);
  assert.notEqual(run('bootstrap-fence', ['deploy']).status, 0);
  assert.equal(transition('--rollback').writes, 5);
  assert.deepEqual(contents(), original);
  fs.writeFileSync(affected[4], 'foreign');
  assert.match(command('--apply').stderr, /FOREIGN_STATE/);
  assert.equal(fs.readFileSync(affected[4], 'utf8'), 'foreign');
  fs.writeFileSync(affected[4], original[4]);
  fs.writeFileSync(archive, '{}');
  assert.notEqual(command('--apply').status, 0);
  assert.deepEqual(contents(), original);
  fs.writeFileSync(archive, archived);
  assert.equal(transition('--apply').writes, 7);
  assert.deepEqual(contents(), installed);
  assert.deepEqual(snapshot().slice(0, 2), prior.slice(0, 2));
  assert.deepEqual(fs.readFileSync(archive), archived);
  const before = snapshot();
  const clean = run('bootstrap-fence', ['deploy']);
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(JSON.parse(clean.stdout).state, 'RELEASED');
  assert.equal(JSON.parse(clean.stdout).fileContracts, 'PASS');
  const deploy = () => run('deploy-production-host', ['--phase', 'deploy', '--allow-migrations']);
  // Stop at argument validation, after both real fence reads and the lock.
  assert.match(deploy().stderr, /MISSING_ARGUMENT/);
  for (const key of ['unitSha256', 'timeConfigSha256', 'dbGuardModuleSha256']) {
    const path = CONTRACT_SOURCES[key][0];
    const old = fs.readFileSync(path);
    fs.writeFileSync(path, 'private contents');
    const denied = deploy();
    assert.equal(denied.status, 1, denied.stderr);
    assert.ok(denied.stderr.includes('BOOTSTRAP_FENCE_CONTRACT_DRIFT_' + key), denied.stderr);
    assert.doesNotMatch(denied.stderr, /private contents/);
    const ordinary = run('deploy-production-host', ['--phase', 'deploy']);
    assert.equal(ordinary.status, 1);
    assert.ok(ordinary.stderr.includes('BOOTSTRAP_FENCE_CONTRACT_DRIFT_' + key), ordinary.stderr);
    fs.writeFileSync(path, old);
  }
  assert.deepEqual(snapshot(), before);
  const changedProfile = JSON.parse(fs.readFileSync(profile));
  const savedProfile = fs.readFileSync(profile);
  fs.writeFileSync(profile, JSON.stringify({ ...changedProfile, fqdn: 'changed.example' }) + '\n');
  assert.match(command('--rollback').stderr, /ARCHIVE_INVALID/);
  assert.deepEqual(contents(), installed);
  fs.writeFileSync(profile, savedProfile);
  // Simulate a package update without modifying the running Node binary.
  f.manifest = JSON.parse(fs.readFileSync(ROOT + '/manifest.json')).record;
  contracts.nodeSha256 = '0'.repeat(64);
  publish();
  assert.match(deploy().stderr, /BOOTSTRAP_FENCE_CONTRACT_DRIFT_nodeSha256/);
  assert.equal(run('bootstrap-fence', ['rollback']).status, 0);
});
