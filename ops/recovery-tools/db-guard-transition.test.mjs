import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createBootstrapFenceGuard, REQUIRED_MANAGEMENT_FILES} from '../scripts/bootstrap-fence.mjs';
import {fenceFixture, ROOT, LIB, ID} from '../tests/bootstrap-fence-fixture.mjs';
import {TOOLS, RECORDS, resealRecords, envelope} from './db-guard-transition.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const repo = path => readFileSync(new URL('../../' + path, import.meta.url));
const PROFILE = '/var/lib/servora-med/deploy/profile.json';
const GUARD = 'deployment-db-guard.mjs';
const CONTRACT = 'dbGuardModuleSha256';
const OLD_PIN = '3ea5931537ff6d1cb71bf02633ca77ae66ba1aa4aafabb16943c062648284552';

test('pinned target bytes are exactly the reviewed repository source and wrapper pin', () => {
  assert.equal(TOOLS[GUARD].new, sha(repo('ops/scripts/deployment-db-guard.mjs')));
  assert.equal(TOOLS[GUARD].old, OLD_PIN);
  assert.notEqual(TOOLS[GUARD].old, TOOLS[GUARD].new);
  assert.equal(TOOLS[GUARD].mode, 0o644);
  assert.equal(TOOLS[GUARD].contract, CONTRACT);
  const wrapper = repo('ops/recovery-tools/db-guard-transition').toString();
  assert.match(wrapper, new RegExp(`MODULE_SHA256=${sha(repo('ops/recovery-tools/db-guard-transition.mjs'))}`));
  assert.match(wrapper, /servora_acquire_host_lock\nservora_assert_no_pending_attempt/);
  assert.match(wrapper, /a5564b6e82256fed8260a86d8c3d582c009c6fac4f2ad4216a61e566bb5f500e/);
});

/** Synthetic RELEASED host whose guard entry carries the fixture's "old" bytes. */
function releasedHost() {
  const f = fenceFixture(REQUIRED_MANAGEMENT_FILES);
  f.releaseFence();
  const entry = f.manifest.files.find(file => file.path === `${LIB}/${GUARD}`);
  const staged = {[GUARD]: Buffer.from(`R1 db guard ${GUARD}\n`)};
  const tools = {[GUARD]: {mode: entry.mode, contract: CONTRACT, old: entry.sha256, new: sha(staged[GUARD])}};
  const profile = {formatVersion: 2, machineId: '1'.repeat(32), fqdn: 'app.example.test',
    contracts: {helperSha256: 'a'.repeat(64), [CONTRACT]: tools[GUARD].old, nodeSha256: 'b'.repeat(64)}};
  // Re-seal once with identical old/new so the starting chain covers a JSON profile.
  const same = {[GUARD]: {...tools[GUARD], new: tools[GUARD].old}};
  const start = resealRecords({manifest: f.manifest, closed: f.fence, verification: f.verification,
    authorization: f.authorization, profile}, same);
  f.add(PROFILE, start.profile);
  for (const name of RECORDS) f.add(`${ROOT}/${name}`, start[name]);
  const body = name => JSON.parse(f.files.get(`${ROOT}/${name}`).bytes.toString()).record;
  const archived = () => ({manifest: body('manifest.json'), closed: body('closed.json'), verification: body('verification.json'),
    authorization: body('release-authorization.json'), profile: JSON.parse(f.files.get(PROFILE).bytes.toString())});
  return {f, entry, tools, staged, archived};
}

test('re-seal opens attempt-less normal deploy and keeps recovery and legacy gates closed', () => {
  const {f, tools, staged, archived} = releasedHost();
  const guard = createBootstrapFenceGuard(f.io);
  assert.equal(guard('forward').state, 'RELEASED');
  const inputs = archived();

  for (const [name, bytes] of Object.entries(staged)) f.add(`${LIB}/${name}`, bytes, tools[name].mode);
  assert.throws(() => guard('forward'), /BOOTSTRAP_FENCE_TOOL_DRIFT/, 'the new guard alone must not pass');

  const next = resealRecords(inputs, tools);
  f.add(PROFILE, next.profile);
  for (const name of RECORDS) f.add(`${ROOT}/${name}`, next[name]);

  for (const operation of ['deploy', 'postdeploy', 'rollback']) {
    assert.equal(guard(operation).state, 'RELEASED', operation);
    assert.equal(guard(operation, ID).state, 'RELEASED', operation);
    assert.throws(() => guard(operation, 'not-a-uuid'), /BOOTSTRAP_FENCE_ATTEMPT_REQUIRED/, operation);
  }
  for (const operation of ['forward-recovery', 'pre-migration-abort', 'attempt-preflight', 'controller']) {
    assert.throws(() => guard(operation), /BOOTSTRAP_FENCE_ATTEMPT_REQUIRED/, operation);
  }
  for (const operation of ['legacy-deploy', 'legacy-restore']) {
    assert.throws(() => guard(operation, ID), /BOOTSTRAP_FENCE_LEGACY_MUTATION_DISABLED/, operation);
  }
});

test('re-seal changes only the guard entry and its profile contract', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  const next = resealRecords(inputs, tools);

  const before = inputs.profile;
  const after = JSON.parse(next.profile.toString());
  assert.deepEqual(after, {...before, contracts: {...before.contracts, [CONTRACT]: tools[GUARD].new}});
  assert.deepEqual(Object.keys(after.contracts), Object.keys(before.contracts), 'contract key order is unchanged');

  const manifest = JSON.parse(next['manifest.json'].toString()).record;
  assert.deepEqual(manifest.files.filter(file => file.path !== `${LIB}/${GUARD}`),
    inputs.manifest.files.filter(file => file.path !== `${LIB}/${GUARD}`), 'other manifest entries are byte-identical');
  assert.deepEqual(manifest.files.find(file => file.path === `${LIB}/${GUARD}`),
    {...inputs.manifest.files.find(file => file.path === `${LIB}/${GUARD}`), sha256: tools[GUARD].new});
});

test('re-seal is deterministic and idempotent, including from already-new inputs', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  const next = resealRecords(inputs, tools);
  assert.deepEqual(resealRecords(inputs, tools), next, 'a resume from the same archive is identical');

  const body = name => JSON.parse(next[name].toString()).record;
  const already = {manifest: body('manifest.json'), closed: body('closed.json'), verification: body('verification.json'),
    authorization: body('release-authorization.json'), profile: JSON.parse(next.profile.toString())};
  assert.deepEqual(resealRecords(already, tools), next, 're-sealing an already-new entry is a no-op');
});

test('re-seal refuses unexpected manifests, profiles and tampered records', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  const guardPath = `${LIB}/${GUARD}`;
  const patchEntry = patch => ({...inputs, manifest: {...inputs.manifest,
    files: inputs.manifest.files.map(file => file.path === guardPath ? patch(file) : file)}});

  const missing = {...inputs, manifest: {...inputs.manifest,
    files: inputs.manifest.files.filter(file => file.path !== guardPath)}};
  assert.throws(() => resealRecords(missing, tools), /OPS_R1_DB_GUARD_MANIFEST_UNEXPECTED/);
  assert.throws(() => resealRecords(patchEntry(file => ({...file, mode: 0o755})), tools), /OPS_R1_DB_GUARD_MANIFEST_UNEXPECTED/);
  assert.throws(() => resealRecords(patchEntry(file => ({...file, sha256: 'c'.repeat(64)})), tools), /OPS_R1_DB_GUARD_MANIFEST_UNEXPECTED/);

  const profile = {...inputs, profile: {...inputs.profile, contracts: {...inputs.profile.contracts, [CONTRACT]: 'd'.repeat(64)}}};
  assert.throws(() => resealRecords(profile, tools), /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/);
  const noContracts = {...inputs, profile: {...inputs.profile, contracts: undefined}};
  assert.throws(() => resealRecords(noContracts, tools), /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/);

  const {f} = releasedHost();
  const tampered = JSON.parse(f.files.get(`${ROOT}/released.json`).bytes.toString()).record;
  f.add(`${ROOT}/released.json`, envelope({...tampered, fenceSha256: 'e'.repeat(64)}));
  assert.throws(() => createBootstrapFenceGuard(f.io)('deploy'), /BOOTSTRAP_FENCE_RELEASE_INVALID/);
});
