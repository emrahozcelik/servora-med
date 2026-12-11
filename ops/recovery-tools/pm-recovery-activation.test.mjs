// Synthetic, unprivileged unit tests. The real B1-01 fence module and the real
// controller environmentBaseline() evaluate the result; files live under a
// private temporary root (the trusted anchor). Production always uses the fixed
// Linux paths and UID 0; see pm-recovery-activation-linux.test.mjs for the
// root/container acceptance.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createBootstrapFenceGuard, REQUIRED_MANAGEMENT_FILES} from '../scripts/bootstrap-fence.mjs';
import {environmentBaseline} from '../scripts/deployment-controller.mjs';
import {
  FLAG_LINE, PRODUCTION_PATHS, RESEALED_RECORDS, envelope, flagState, nextEnvText, parseArguments, runActivation,
} from './pm-recovery-activation.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const repo = file => fs.readFileSync(new URL('../../' + file, import.meta.url));
const STATE = '/var/lib/servora-med/deploy';
const BOOT = STATE + '/bootstrap';
const RELEASE = 'c'.repeat(40);
const ENV = `NODE_ENV=production\nHEALTH_SCHEMA_VERSION=082_past_meeting_recovery\nSERVORA_RELEASE_SHA=${RELEASE}\n`
  + 'CALENDAR_ENABLED=true\nWEB_PUSH_ENABLED=true\n';

function host(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pm-activation-')));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const at = file => root + file;
  const write = (file, bytes, mode = 0o600) => {
    fs.mkdirSync(path.dirname(at(file)), {recursive: true, mode: 0o755});
    fs.writeFileSync(at(file), bytes); fs.chmodSync(at(file), mode);
  };
  const paths = {...PRODUCTION_PATHS, trustedAnchor: root,
    stateRoot: at(STATE), bootstrapDir: at(BOOT), profileFile: at(STATE + '/profile.json'),
    envFile: at('/etc/servora-med/servora-med.env'), machineIdFile: at('/etc/machine-id'),
    lockFile: at(STATE + '/host.lock'), transitionsDir: at(STATE + '/transitions/pm-recovery-flag'),
    pendingMarkers: PRODUCTION_PATHS.pendingMarkers.map(at), initializationsDir: at(STATE + '/initializations'),
    contractSpecs: PRODUCTION_PATHS.contractSpecs.map(spec => ({...spec, path: at(spec.path), realpath: false}))};
  for (const spec of paths.contractSpecs) write(spec.path.slice(root.length), 'contract ' + spec.key + '\n', spec.mode);
  const tools = REQUIRED_MANAGEMENT_FILES.map(({path: file, mode}) => {
    if (!fs.existsSync(at(file))) write(file, 'synthetic ' + file + '\n', mode);
    return {path: file, mode, sha256: sha(fs.readFileSync(at(file)))};
  });
  write('/etc/machine-id', '1'.repeat(32) + '\n', 0o444);
  write(STATE + '/host.lock', '');
  write('/etc/servora-med/servora-med.env', ENV, 0o640);
  const contracts = Object.fromEntries(paths.contractSpecs.map(spec => [spec.key, sha(fs.readFileSync(spec.path))]));
  const profile = JSON.stringify({formatVersion: 2, machineId: '1'.repeat(32), fqdn: 'app.example.test',
    databaseIdentity: {clusterId: '7', databaseOid: '16384', databaseName: 'servora_med'},
    envBaselineSha256: environmentBaseline(ENV), contracts}) + '\n';
  write(STATE + '/profile.json', profile);
  const lock = fs.lstatSync(at(STATE + '/host.lock'), {bigint: true});
  const manifest = envelope({formatVersion: 1, kind: 'BOOTSTRAP_MANAGEMENT_MANIFEST', files: tools});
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
  for (const [name, bytes] of Object.entries({'manifest.json': manifest, 'closed.json': closed,
    'verification.json': verification, 'release-authorization.json': authorization, 'released.json': released})) {
    write(BOOT + '/' + name, bytes);
  }
  fs.chmodSync(at(BOOT), 0o700);

  const logical = {profile: STATE + '/profile.json',
    ...Object.fromEntries(RESEALED_RECORDS.map(name => [name, BOOT + '/' + name]))};
  const createFence = overlay => {
    const byPath = new Map([...overlay].map(([name, bytes]) => [logical[name], bytes]));
    return createBootstrapFenceGuard({assertRoot: () => {},
      readTrusted: file => byPath.has(file) ? Buffer.from(byPath.get(file)) : fs.readFileSync(at(file)),
      list: directory => fs.readdirSync(at(directory)),
      lockIdentity: () => ({device: String(lock.dev), inode: String(lock.ino)}),
      machineId: () => fs.readFileSync(at('/etc/machine-id'), 'utf8').trim()});
  };
  const deps = {uid: process.getuid(), environmentBaseline, createFence};
  const files = () => ({env: fs.readFileSync(paths.envFile), profile: fs.readFileSync(paths.profileFile),
    ...Object.fromEntries(['manifest.json', 'closed.json', ...RESEALED_RECORDS]
      .map(name => [name, fs.readFileSync(path.join(paths.bootstrapDir, name))]))});
  const run = options => runActivation({paths, deps, ...options});
  return {root, at, paths, deps, files, run, createFence};
}

const rejectsCode = (fn, code) => assert.throws(fn, error => error.message === 'PM_RECOVERY_ACTIVATION_' + code,
  'expected ' + code);
const applyArgs = check => ({mode: 'apply', direction: check.direction,
  expectedProfile: check.profileSha256, expectedNextProfile: check.nextProfileSha256});

test('accepts only the documented argument shapes', () => {
  const hex = 'a'.repeat(64);
  assert.deepEqual(parseArguments(['--status']), {mode: 'status'});
  assert.deepEqual(parseArguments(['--check', 'enable']), {mode: 'check', direction: 'enable'});
  assert.deepEqual(parseArguments(['--apply', 'disable', '--expected-profile', hex, '--expected-next-profile', hex]),
    {mode: 'apply', direction: 'disable', expectedProfile: hex, expectedNextProfile: hex});
  for (const argv of [[], ['--check'], ['--check', 'on'], ['--apply', 'enable'],
    ['--apply', 'enable', '--expected-profile', hex.toUpperCase(), '--expected-next-profile', hex],
    ['--apply', 'enable', '--expected-profile', hex, '--expected-next-profile', hex, '--force'],
    ['--check', 'enable', '/etc/servora-med/servora-med.env']]) {
    rejectsCode(() => parseArguments(argv), 'ARGUMENTS_INVALID');
  }
});

test('env change is exactly one appended or removed line', () => {
  const enabled = nextEnvText(ENV, 'enable');
  assert.equal(enabled, ENV + FLAG_LINE + '\n');
  assert.equal(nextEnvText(enabled, 'disable'), ENV);
  assert.equal(flagState(ENV), 'ABSENT');
  assert.equal(flagState(enabled), 'ENABLED');
  // Any existing spelling of the key blocks enable; only the exact line can be disabled.
  for (const line of ['PAST_MEETING_RECOVERY_ENABLED=false', 'PAST_MEETING_RECOVERY_ENABLED=true',
    ' PAST_MEETING_RECOVERY_ENABLED=true', 'export PAST_MEETING_RECOVERY_ENABLED=true',
    'PAST_MEETING_RECOVERY_ENABLED =true']) {
    rejectsCode(() => nextEnvText(ENV + line + '\n', 'enable'), 'ENV_UNEXPECTED');
    if (line !== FLAG_LINE) rejectsCode(() => nextEnvText(ENV + line + '\n', 'disable'), 'ENV_UNEXPECTED');
  }
  rejectsCode(() => nextEnvText(ENV, 'disable'), 'ENV_UNEXPECTED');
  rejectsCode(() => nextEnvText(enabled + FLAG_LINE + '\n', 'disable'), 'ENV_UNEXPECTED');
  rejectsCode(() => nextEnvText(ENV.slice(0, -1), 'enable'), 'ENV_INVALID');
  rejectsCode(() => nextEnvText(ENV.replace('\n', '\r\n'), 'enable'), 'ENV_INVALID');
});

test('check is read-only and predicts a released fence with an aligned baseline', t => {
  const h = host(t);
  const before = h.files();
  const check = h.run({mode: 'check', direction: 'enable'});
  assert.equal(check.status, 'CHECK_OK');
  assert.equal(check.writes, 0);
  assert.equal(check.flag, 'ABSENT');
  assert.equal(check.probesAfter.deploy, 'ALLOWED');
  assert.equal(check.nextEnvBaselineSha256, environmentBaseline(ENV + FLAG_LINE + '\n'));
  assert.deepEqual(h.files(), before);
  assert.equal(fs.existsSync(h.paths.transitionsDir), false);
});

test('enable then disable re-seals env, profile and fence and restores the original bytes', t => {
  const h = host(t);
  const original = h.files();
  const enable = h.run({mode: 'check', direction: 'enable'});
  const applied = h.run(applyArgs(enable));
  assert.equal(applied.status, 'ACTIVATION_APPLIED');
  assert.equal(applied.resumed, false);
  assert.equal(applied.flag, 'ENABLED');
  assert.equal(applied.next, 'SERVICE_RESTART_REQUIRED');
  const live = h.files();
  assert.equal(live.env.toString(), ENV + FLAG_LINE + '\n');
  const before = JSON.parse(original.profile), after = JSON.parse(live.profile);
  // R4: the attempt routes compare environmentBaseline(env) with the profile.
  assert.equal(after.envBaselineSha256, environmentBaseline(live.env.toString()));
  assert.deepEqual({...after, envBaselineSha256: null}, {...before, envBaselineSha256: null});
  assert.equal(sha(live.profile), enable.nextProfileSha256);
  // Normal deploy: the real fence accepts the re-sealed chain.
  assert.deepEqual(h.createFence(new Map())('deploy'), {state: 'RELEASED',
    fenceSha256: sha(original['closed.json']), manifestSha256: sha(original['manifest.json'])});
  assert.deepEqual(live['manifest.json'], original['manifest.json']);
  assert.deepEqual(live['closed.json'], original['closed.json']);
  assert.equal(fs.existsSync(path.join(h.paths.transitionsDir, 'pending')), false);
  const completed = fs.readdirSync(path.join(h.paths.transitionsDir, 'completed'));
  assert.equal(completed.length, 1);
  assert.match(completed[0], /-enable$/);
  assert.equal(fs.statSync(h.paths.envFile).mode & 0o7777, 0o640);

  assert.equal(h.run({mode: 'status'}).flag, 'ENABLED');
  assert.equal(h.run({mode: 'status'}).envBaselineMatchesProfile, true);
  rejectsCode(() => h.run({mode: 'check', direction: 'enable'}), 'ENV_UNEXPECTED');

  const disable = h.run({mode: 'check', direction: 'disable'});
  assert.equal(disable.nextProfileSha256, sha(original.profile));
  assert.equal(h.run(applyArgs(disable)).flag, 'ABSENT');
  assert.deepEqual(h.files(), original);
  assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
  assert.equal(fs.readdirSync(path.join(h.paths.transitionsDir, 'completed')).length, 2);
});

test('apply binds both full profile hashes before any write', t => {
  const h = host(t);
  const original = h.files();
  const check = h.run({mode: 'check', direction: 'enable'});
  rejectsCode(() => h.run({...applyArgs(check), expectedProfile: 'f'.repeat(64)}), 'OLD_PROFILE_MISMATCH');
  rejectsCode(() => h.run({...applyArgs(check), expectedNextProfile: 'f'.repeat(64)}), 'NEXT_PROFILE_MISMATCH');
  rejectsCode(() => h.run({...applyArgs(check), direction: 'disable'}), 'ENV_UNEXPECTED');
  assert.deepEqual(h.files(), original);
  assert.equal(fs.existsSync(path.join(h.paths.transitionsDir, 'pending')), false);
});

for (const stop of ['env', 'verification.json', 'release-authorization.json', 'released.json']) {
  test(`an interruption before the ${stop} write resumes only the same plan`, t => {
    const h = host(t);
    const original = h.files();
    const check = h.run({mode: 'check', direction: 'enable'});
    const hooks = {beforeWrite: name => { if (name === stop) throw new Error('synthetic crash'); }};
    assert.throws(() => runActivation({paths: h.paths, deps: {...h.deps, hooks}, ...applyArgs(check)}), /synthetic crash/);
    assert.equal(fs.existsSync(path.join(h.paths.transitionsDir, 'pending', 'plan.json')), true);
    // The profile is written first, so from the first durable change a normal
    // deploy stops closed at the fence until the plan is finished.
    assert.throws(() => h.createFence(new Map())('deploy'), /BOOTSTRAP_FENCE_(PROFILE_DRIFT|RELEASE_INVALID)/);
    rejectsCode(() => h.run({mode: 'check', direction: 'enable'}), 'PENDING_ACTIVATION_EXISTS');
    rejectsCode(() => h.run({...applyArgs(check), direction: 'disable'}), 'PENDING_DIRECTION_MISMATCH');
    rejectsCode(() => h.run({...applyArgs(check), expectedProfile: 'f'.repeat(64)}), 'OLD_PROFILE_MISMATCH');
    const resumed = h.run(applyArgs(check));
    assert.equal(resumed.resumed, true);
    assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
    assert.equal(h.files().env.toString(), ENV + FLAG_LINE + '\n');
    const disable = h.run({mode: 'check', direction: 'disable'});
    h.run(applyArgs(disable));
    assert.deepEqual(h.files(), original);
  });
}

test('a plan stopped before its first write is retired and planned again from the live host', t => {
  const h = host(t);
  const check = h.run({mode: 'check', direction: 'enable'});
  const hooks = {beforeWrite: name => { if (name === 'profile') throw new Error('synthetic crash'); }};
  assert.throws(() => runActivation({paths: h.paths, deps: {...h.deps, hooks}, ...applyArgs(check)}), /synthetic crash/);
  // Nothing was written: the fence still allows a deploy, which moves the release line.
  assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
  fs.writeFileSync(h.paths.envFile, ENV.replace('c'.repeat(40), 'd'.repeat(40)));
  rejectsCode(() => h.run({...applyArgs(check), expectedProfile: 'f'.repeat(64)}), 'OLD_PROFILE_MISMATCH');
  const applied = h.run(applyArgs(check));
  assert.equal(applied.replanned, true);
  assert.equal(applied.resumed, false);
  assert.equal(h.files().env.toString(), ENV.replace('c'.repeat(40), 'd'.repeat(40)) + FLAG_LINE + '\n');
  assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
  assert.equal(fs.readdirSync(path.join(h.paths.transitionsDir, 'abandoned')).length, 1);
});

test('a stop after the last record write finalizes without rewriting a deploy-moved env', t => {
  const h = host(t);
  const check = h.run({mode: 'check', direction: 'enable'});
  const hooks = {beforeFinalize: () => { throw new Error('synthetic crash'); }};
  assert.throws(() => runActivation({paths: h.paths, deps: {...h.deps, hooks}, ...applyArgs(check)}), /synthetic crash/);
  // Every target is written, so the fence is released and a deploy may move the release line.
  assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
  const moved = ENV.replace('c'.repeat(40), 'd'.repeat(40)) + FLAG_LINE + '\n';
  fs.writeFileSync(h.paths.envFile, moved);
  rejectsCode(() => h.run({mode: 'check', direction: 'disable'}), 'PENDING_ACTIVATION_EXISTS');
  const finalized = h.run(applyArgs(check));
  assert.equal(finalized.resumed, true);
  assert.equal(finalized.finalizeOnly, true);
  assert.equal(h.files().env.toString(), moved);
  assert.equal(fs.existsSync(path.join(h.paths.transitionsDir, 'pending')), false);
  const rollback = h.run({mode: 'check', direction: 'disable'});
  h.run(applyArgs(rollback));
  assert.equal(h.files().env.toString(), ENV.replace('c'.repeat(40), 'd'.repeat(40)));
  assert.equal(h.createFence(new Map())('deploy').state, 'RELEASED');
  // A finalize never accepts an env whose baseline or flag differs from the plan.
  const h2 = host(t);
  const check2 = h2.run({mode: 'check', direction: 'enable'});
  assert.throws(() => runActivation({paths: h2.paths, deps: {...h2.deps, hooks}, ...applyArgs(check2)}), /synthetic crash/);
  fs.appendFileSync(h2.paths.envFile, 'OTHER=1\n');
  rejectsCode(() => h2.run(applyArgs(check2)), 'LIVE_STATE_UNEXPECTED');
});

test('a resume re-verifies the host contracts before writing anything', t => {
  const h = host(t);
  const check = h.run({mode: 'check', direction: 'enable'});
  const hooks = {beforeWrite: name => { if (name === 'env') throw new Error('synthetic crash'); }};
  assert.throws(() => runActivation({paths: h.paths, deps: {...h.deps, hooks}, ...applyArgs(check)}), /synthetic crash/);
  const stopped = h.files();
  fs.appendFileSync(h.paths.contractSpecs[8].path, 'drift\n');
  rejectsCode(() => h.run(applyArgs(check)), 'HOST_CONTRACT_MISMATCH');
  assert.deepEqual(h.files(), stopped);
  assert.throws(() => h.createFence(new Map())('deploy'), /BOOTSTRAP_FENCE_PROFILE_DRIFT/);
});

test('a resume refuses live bytes that are neither archived nor planned', t => {
  const h = host(t);
  const check = h.run({mode: 'check', direction: 'enable'});
  const hooks = {beforeWrite: name => { if (name === 'env') throw new Error('synthetic crash'); }};
  assert.throws(() => runActivation({paths: h.paths, deps: {...h.deps, hooks}, ...applyArgs(check)}), /synthetic crash/);
  fs.appendFileSync(h.paths.envFile, 'OTHER=1\n');
  rejectsCode(() => h.run(applyArgs(check)), 'LIVE_STATE_UNEXPECTED');
});

test('refuses an inconsistent or untrusted host before any write', async t => {
  const cases = {
    ENV_BASELINE_MISMATCH: h => fs.appendFileSync(h.paths.envFile, 'DRIFT=1\n'),
    HOST_CONTRACT_MISMATCH: h => fs.appendFileSync(h.paths.contractSpecs[2].path, 'drift\n'),
    MACHINE_MISMATCH: h => { fs.chmodSync(h.paths.machineIdFile, 0o644); fs.writeFileSync(h.paths.machineIdFile, '2'.repeat(32) + '\n'); },
    RECOVERY_ATTEMPT_PENDING: h => fs.writeFileSync(h.paths.pendingMarkers[0], '{}'),
    CURRENT_FENCE_NOT_RELEASED: h => fs.appendFileSync(h.at('/usr/local/libexec/servora-med/bootstrap-fence.mjs'), '// drift\n'),
    FILE_UNTRUSTED: h => fs.chmodSync(h.paths.envFile, 0o644),
  };
  for (const [code, mutate] of Object.entries(cases)) {
    await t.test(code, t2 => {
      const h = host(t2);
      const check = h.run({mode: 'check', direction: 'enable'});
      mutate(h);
      const before = (() => { try { return h.files(); } catch { return null; } })();
      rejectsCode(() => h.run(applyArgs(check)), code);
      if (before) assert.deepEqual(h.files(), before);
      assert.equal(fs.existsSync(path.join(h.paths.transitionsDir, 'pending')), false);
    });
  }
  await t.test('symlinked env', t2 => {
    const h = host(t2);
    const check = h.run({mode: 'check', direction: 'enable'});
    const real = h.paths.envFile + '.real';
    fs.renameSync(h.paths.envFile, real);
    fs.symlinkSync(real, h.paths.envFile);
    rejectsCode(() => h.run(applyArgs(check)), 'FILE_UNTRUSTED');
  });
});

test('wrapper pins the reviewed module, the lock library, the host lock and the pending-attempt gate', () => {
  const wrapper = repo('ops/recovery-tools/pm-recovery-activation').toString();
  assert.match(wrapper, new RegExp(`MODULE_SHA256=${sha(repo('ops/recovery-tools/pm-recovery-activation.mjs'))}\\n`));
  assert.match(wrapper, new RegExp(sha(repo('ops/scripts/host-operation-lock.sh'))));
  assert.match(wrapper, /servora_acquire_host_lock\nservora_assert_no_pending_attempt\n/);
  assert.match(wrapper, /\[\[ "\$EUID" -eq 0 \]\]/);
  assert.doesNotMatch(wrapper, /systemctl|--force|DATABASE_URL/);
});
