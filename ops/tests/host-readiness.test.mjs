import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { CONTRACT_SOURCES } from '../recovery-tools/db-guard-transition.mjs';
import { stageHostReadiness } from '../recovery-tools/stage-host-readiness.mjs';
import { fenceFixture, hash, encode, ID } from './bootstrap-fence-fixture.mjs';

const root = mkdtempSync(join(tmpdir(), 'readiness-'));
test.after(() => rmSync(root, { recursive: true, force: true }));
const directory = stageHostReadiness(join(root, 'candidate'));
const file = join(directory, 'bootstrap-fence.mjs');
const { createBootstrapFenceGuard, REQUIRED_MANAGEMENT_FILES } = await import(pathToFileURL(file));

function fixture(change = () => {}) {
  const f = fenceFixture(REQUIRED_MANAGEMENT_FILES);
  const contracts = {};
  for (const [key, [path, mode]] of Object.entries(CONTRACT_SOURCES)) {
    if (!f.files.has(path)) f.add(path, 'synthetic ' + key, mode);
    contracts[key] = hash(f.files.get(path).bytes);
  }
  const profile = { formatVersion: 2, machineId: f.io.machineId(), contracts };
  change(profile);
  const bytes = JSON.stringify(profile) + '\n';
  f.add('/var/lib/servora-med/deploy/profile.json', bytes);
  f.verification.profileSha256 = f.authorization.profileSha256 = hash(bytes);
  f.release.verificationSha256 = f.authorization.verificationSha256 = hash(encode(f.verification));
  f.release.authorizationSha256 = hash(encode(f.authorization));
  f.releaseFence();
  f.io.nodeDigest = () => hash(f.io.readTrusted('/usr/bin/node', 0o755));
  return { ...f, guard: createBootstrapFenceGuard(f.io) };
}

test('candidate pins its module and refuses an existing output directory', () => {
  const wrapper = join(directory, 'bootstrap-fence.sh');
  assert.ok(readFileSync(wrapper, 'utf8').includes(hash(readFileSync(file))));
  assert.equal(statSync(wrapper).mode & 0o777, 0o755);
  assert.equal(statSync(file).mode & 0o777, 0o644);
  execFileSync('bash', ['-n', wrapper]);
  assert.throws(() => stageHostReadiness(directory), { code: 'EEXIST' });
});

test('a clean normal deployment checks all nine contracts again under lock without writing', () => {
  const f = fixture();
  const before = structuredClone(f.files);
  assert.equal(f.guard('deploy', '').state, 'RELEASED');
  assert.deepEqual(structuredClone(f.files), before);
  assert.equal(Object.keys(CONTRACT_SOURCES).length, 9);
  for (const [path] of Object.values(CONTRACT_SOURCES)) assert.ok(f.reads.includes(path), path);
  f.add('/etc/chrony/chrony.conf', 'changed between checks', 0o644);
  assert.throws(() => f.guard('deploy', ''), /CONTRACT_DRIFT_timeConfigSha256/);
});

for (const [key, [path, mode]] of Object.entries(CONTRACT_SOURCES)) {
  test(key + ' identifies changed, missing and untrusted files without exposing content', () => {
    const f = fixture();
    f.add(path, 'private details', mode);
    assert.throws(() => f.guard('deploy'), { message: 'BOOTSTRAP_FENCE_CONTRACT_DRIFT_' + key });
    f.files.delete(path);
    assert.throws(() => f.guard('deploy'), { message: 'BOOTSTRAP_FENCE_CONTRACT_UNTRUSTED_' + key });
    f.add(path, 'private details', 0o666);
    assert.throws(() => f.guard('deploy'), { message: 'BOOTSTRAP_FENCE_CONTRACT_UNTRUSTED_' + key });
  });
}

test('sealed projection fails closed and cannot replace the existing fence', () => {
  for (const change of [
    p => delete p.contracts.nodeSha256,
    p => { p.contracts.unknown = 'a'.repeat(64); },
    p => { p.formatVersion = 1; },
    p => { p.machineId = '0'.repeat(32); },
    p => { p.contracts.unitSha256 = 'invalid'; },
  ]) assert.throws(() => fixture(change).guard('deploy'), /CONTRACT_PROFILE_INVALID/);
  const f = fixture();
  f.add('/var/lib/servora-med/deploy/profile.json', 'changed');
  assert.throws(() => f.guard('deploy'), /PROFILE_DRIFT/);
});

test('the additional check never traps rollback, postdeploy or the owning attempt', () => {
  const f = fixture();
  f.files.delete('/etc/chrony/chrony.conf');
  for (const [phase, id] of [['rollback'], ['postdeploy'], ['deploy', ID], ['forward-recovery', ID]]) {
    assert.equal(f.guard(phase, id).state, 'RELEASED');
  }
  assert.throws(() => f.guard('forward-recovery'), /ATTEMPT_REQUIRED/);
  assert.throws(() => f.guard('legacy-deploy'), /LEGACY_MUTATION_DISABLED/);
  assert.throws(() => f.guard('deploy', 'invalid'), /ATTEMPT_REQUIRED/);
});

test('transition accepts only the eight ordered publication states', async () => {
  const { progress } = await import(pathToFileURL(join(directory, 'host-readiness-transition.mjs')));
  const original = Array.from({ length: 7 }, (_, i) => Buffer.from('prior-' + i));
  const target = original.map((_, i) => Buffer.from('next-' + i));
  for (let mask = 0; mask < 128; mask++) {
    const live = original.map((bytes, i) => mask & (1 << i) ? target[i] : bytes);
    if ((mask & (mask + 1)) === 0) {
      assert.equal(progress(live, original, target), Math.log2(mask + 1));
    } else {
      assert.throws(() => progress(live, original, target), /FOREIGN_STATE/);
    }
  }
  for (let i = 0; i < original.length; i++) {
    const foreign = [...original];
    foreign[i] = Buffer.from('unrelated edit');
    assert.throws(() => progress(foreign, original, target), /FOREIGN_STATE/);
  }
});

test('the private transition bundle has fixed modes, executable syntax and matching pins', () => {
  const entry = join(directory, 'host-readiness-transition');
  execFileSync('bash', ['-n', entry]);
  assert.equal(statSync(directory).mode & 0o777, 0o700);
  assert.equal(statSync(entry).mode & 0o777, 0o755);
  for (const name of ['normal-deploy-transition.mjs', 'bootstrap-fence.mjs',
    'bootstrap-fence.sh', 'host-readiness-transition.mjs']) {
    const path = join(directory, name);
    const mode = (statSync(path).mode & 0o777).toString(8);
    assert.ok(readFileSync(entry, 'utf8').includes(name + '" ' + mode + ' ' + hash(readFileSync(path))));
  }
});
