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
  const candidate = stageHostReadiness('/tmp/readiness');
  const f = fenceFixture(REQUIRED_MANAGEMENT_FILES);
  for (const tool of f.manifest.files) {
    const name = tool.path.slice(LIB.length + 1);
    const source = ['deploy-production-host', 'bootstrap-fence'].includes(name) ? name + '.sh' : name;
    const bytes = fs.readFileSync(name.startsWith('bootstrap-fence')
      ? candidate + '/' + source : new URL('../scripts/' + source, import.meta.url));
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
    fs.writeFileSync(path, old);
  }
  assert.deepEqual(snapshot(), before);
  // Simulate a package update without modifying the running Node binary.
  contracts.nodeSha256 = '0'.repeat(64);
  publish();
  assert.match(deploy().stderr, /BOOTSTRAP_FENCE_CONTRACT_DRIFT_nodeSha256/);
  assert.equal(run('bootstrap-fence', ['rollback']).status, 0);
});
