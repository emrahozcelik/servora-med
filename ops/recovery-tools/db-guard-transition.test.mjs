import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createBootstrapFenceGuard, REQUIRED_MANAGEMENT_FILES} from '../scripts/bootstrap-fence.mjs';
import {fenceFixture, ROOT, LIB, ID} from '../tests/bootstrap-fence-fixture.mjs';
import {TOOLS, RECORDS, CONTRACT_UPDATES, resealRecords, envelope} from './db-guard-transition.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const repo = path => readFileSync(new URL('../../' + path, import.meta.url));
const PROFILE = '/var/lib/servora-med/deploy/profile.json';
const GUARD = 'deployment-db-guard.mjs';
const CONTRACT = 'dbGuardModuleSha256';
const OLD_PIN = '3ea5931537ff6d1cb71bf02633ca77ae66ba1aa4aafabb16943c062648284552';
const NODE_OLD = '3517c2df0b2f8cd7f422b4b8450ef81c6889f08eb03e281d6de9079b15e6a327';
const NODE_NEW = '2f822d544601dfff107f57d945b649d15c5bf6302595735a6bd9cdc7ee9669bd';

test('contract-only updates pin the stale and patched node hash, and only that', () => {
  assert.deepEqual(Object.keys(CONTRACT_UPDATES), ['nodeSha256']);
  assert.equal(CONTRACT_UPDATES.nodeSha256.old, NODE_OLD);
  assert.equal(CONTRACT_UPDATES.nodeSha256.new, NODE_NEW);
  assert.match(NODE_OLD, /^[0-9a-f]{64}$/);
  assert.match(NODE_NEW, /^[0-9a-f]{64}$/);
  assert.notEqual(NODE_OLD, NODE_NEW);
  assert.ok(Object.isFrozen(CONTRACT_UPDATES) && Object.isFrozen(CONTRACT_UPDATES.nodeSha256));
  assert.equal(REQUIRED_MANAGEMENT_FILES.some(({path}) => path === '/usr/bin/node'), false,
    'node is OS-package-owned and stays outside the bootstrap manifest');
});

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
    contracts: {helperSha256: 'a'.repeat(64), [CONTRACT]: tools[GUARD].old, nodeSha256: NODE_OLD}};
  // Re-seal once with identical old/new so the starting chain covers a JSON
  // profile. `{}` keeps this seeding step tools-only: the starting profile must
  // still carry the stale node contract for the real re-seal to move.
  const same = {[GUARD]: {...tools[GUARD], new: tools[GUARD].old}};
  const start = resealRecords({manifest: f.manifest, closed: f.fence, verification: f.verification,
    authorization: f.authorization, profile}, same, {});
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

test('re-seal changes only the guard entry, its contract and the node contract', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  assert.equal(inputs.profile.contracts.nodeSha256, NODE_OLD, 'the archive still carries the stale node hash');
  const next = resealRecords(inputs, tools);

  const before = inputs.profile;
  const after = JSON.parse(next.profile.toString());
  assert.deepEqual(after, {...before, contracts: {...before.contracts, [CONTRACT]: tools[GUARD].new,
    nodeSha256: NODE_NEW}});
  assert.deepEqual(Object.keys(after.contracts), Object.keys(before.contracts), 'contract key order is unchanged');
  assert.deepEqual(Object.keys(after), Object.keys(before), 'profile field order and set are unchanged');

  const manifest = JSON.parse(next['manifest.json'].toString()).record;
  assert.deepEqual(manifest.files.filter(file => file.path !== `${LIB}/${GUARD}`),
    inputs.manifest.files.filter(file => file.path !== `${LIB}/${GUARD}`), 'other manifest entries are byte-identical');
  assert.deepEqual(manifest.files.find(file => file.path === `${LIB}/${GUARD}`),
    {...inputs.manifest.files.find(file => file.path === `${LIB}/${GUARD}`), sha256: tools[GUARD].new});
  assert.equal(manifest.files.some(file => file.path === '/usr/bin/node'), false, 'no node entry is ever added');

  const toolsOnly = JSON.parse(resealRecords(inputs, tools, {}).profile.toString());
  assert.deepEqual(toolsOnly, {...before, contracts: {...before.contracts, [CONTRACT]: tools[GUARD].new}},
    'an explicit tools-only re-seal leaves the node contract alone');
});

test('re-seal is deterministic and idempotent, including from already-new inputs', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  const next = resealRecords(inputs, tools);
  assert.deepEqual(resealRecords(inputs, tools), next, 'a resume from the same archive is identical');

  const body = name => JSON.parse(next[name].toString()).record;
  const already = {manifest: body('manifest.json'), closed: body('closed.json'), verification: body('verification.json'),
    authorization: body('release-authorization.json'), profile: JSON.parse(next.profile.toString())};
  assert.deepEqual(resealRecords(already, tools), next, 're-sealing an already-new guard and node contract is a no-op');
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
  const nodeProfile = {...inputs, profile: {...inputs.profile, contracts: {...inputs.profile.contracts, nodeSha256: 'd'.repeat(64)}}};
  assert.throws(() => resealRecords(nodeProfile, tools), /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/);
  const noContracts = {...inputs, profile: {...inputs.profile, contracts: undefined}};
  assert.throws(() => resealRecords(noContracts, tools), /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/);

  const {f} = releasedHost();
  const tampered = JSON.parse(f.files.get(`${ROOT}/released.json`).bytes.toString()).record;
  f.add(`${ROOT}/released.json`, envelope({...tampered, fenceSha256: 'e'.repeat(64)}));
  assert.throws(() => createBootstrapFenceGuard(f.io)('deploy'), /BOOTSTRAP_FENCE_RELEASE_INVALID/);
});

test('all nine profile contracts are re-measured; only the guard and node may move', async () => {
  const {CONTRACT_SOURCES, CONTRACT_UPDATES, assertContractsMeasured} = await import('./db-guard-transition.mjs');
  assert.deepEqual(Object.keys(CONTRACT_SOURCES).sort(), ['attemptModuleSha256', 'controllerModuleSha256', 'dbGuardModuleSha256',
    'helperSha256', 'nodeSha256', 'reconciliationModuleSha256', 'timeConfigSha256', 'timeModuleSha256', 'unitSha256']);
  assert.deepEqual(CONTRACT_SOURCES[CONTRACT], ['/usr/local/libexec/servora-med/deployment-db-guard.mjs', 0o644]);
  const contracts = Object.fromEntries(Object.keys(CONTRACT_SOURCES).map((key, i) => [key, String(i).repeat(64)]));
  contracts[CONTRACT] = TOOLS[GUARD].old;
  contracts.nodeSha256 = CONTRACT_UPDATES.nodeSha256.old;
  const measured = {...contracts, nodeSha256: CONTRACT_UPDATES.nodeSha256.new};
  assert.doesNotThrow(() => assertContractsMeasured(measured, contracts),
    'pre-transition host: stale profile, legitimately patched node binary');
  assert.doesNotThrow(() => assertContractsMeasured({...measured, [CONTRACT]: TOOLS[GUARD].new}, contracts),
    'resume after the guard write, before the profile write');
  assert.doesNotThrow(() => assertContractsMeasured({...measured, [CONTRACT]: TOOLS[GUARD].new},
    {...contracts, [CONTRACT]: TOOLS[GUARD].new}), 'defensive: profile guard new with node old (one atomic profile write moves both)');
  assert.doesNotThrow(() => assertContractsMeasured({...measured, [CONTRACT]: TOOLS[GUARD].new},
    {...contracts, [CONTRACT]: TOOLS[GUARD].new, nodeSha256: CONTRACT_UPDATES.nodeSha256.new}), 'fully re-sealed');
  assert.throws(() => assertContractsMeasured({...measured, nodeSha256: CONTRACT_UPDATES.nodeSha256.old}, contracts),
    /OPS_R1_DB_GUARD_HOST_CONTRACT_MISMATCH/, 'the stale pre-patch node binary must not be re-sealed');
  assert.throws(() => assertContractsMeasured({...measured, nodeSha256: 'f'.repeat(64)}, contracts),
    /OPS_R1_DB_GUARD_HOST_CONTRACT_MISMATCH/, 'a drifted node binary must not be re-signed');
  assert.throws(() => assertContractsMeasured({...measured, [CONTRACT]: 'f'.repeat(64)}, contracts),
    /OPS_R1_DB_GUARD_HOST_CONTRACT_MISMATCH/, 'an unknown installed guard');
  assert.throws(() => assertContractsMeasured(measured, {...contracts, [CONTRACT]: 'f'.repeat(64)}),
    /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/, 'an unknown profile guard contract');
  assert.throws(() => assertContractsMeasured(measured, {...contracts, nodeSha256: 'f'.repeat(64)}),
    /OPS_R1_DB_GUARD_PROFILE_UNEXPECTED/, 'an unknown profile node contract');
  assert.throws(() => assertContractsMeasured({...measured, timeConfigSha256: 'f'.repeat(64)}, contracts),
    /OPS_R1_DB_GUARD_HOST_CONTRACT_MISMATCH/, 'any other contract drift still fails');
  const {timeConfigSha256, ...missing} = measured;
  assert.throws(() => assertContractsMeasured(missing, contracts), /OPS_R1_DB_GUARD_HOST_CONTRACT_MISMATCH/);
  assert.doesNotThrow(() => assertContractsMeasured({...contracts, nodeSha256: 'b'.repeat(64)},
    {...contracts, nodeSha256: 'b'.repeat(64)}, TOOLS, {}),
    'an explicit tools-only caller keeps the old behavior');
});

test('a resume only finishes this transition and never overwrites newer state', async () => {
  const {assertResumable} = await import('./db-guard-transition.mjs');
  const {tools, archived, f} = releasedHost();
  const inputs = archived();
  const next = resealRecords(inputs, tools);
  const archivedBytes = {profile: f.files.get(PROFILE).bytes,
    ...Object.fromEntries(RECORDS.map(name => [name, f.files.get(`${ROOT}/${name}`).bytes]))};
  const nextBytes = Object.fromEntries(['profile', ...RECORDS].map(name => [name, Buffer.from(next[name])]));
  assert.doesNotThrow(() => assertResumable(archivedBytes, archivedBytes, next), 'nothing written yet');
  assert.doesNotThrow(() => assertResumable({...archivedBytes, profile: nextBytes.profile,
    'manifest.json': nextBytes['manifest.json']}, archivedBytes, next), 'interrupted between record writes');
  assert.doesNotThrow(() => assertResumable(nextBytes, archivedBytes, next), 'fully re-sealed');
  assert.throws(() => assertResumable({...nextBytes, 'released.json': Buffer.from('later re-seal\n')}, archivedBytes, next),
    /OPS_R1_DB_GUARD_LIVE_STATE_UNEXPECTED/);
  assert.throws(() => assertResumable({...archivedBytes, profile: undefined}, archivedBytes, next),
    /OPS_R1_DB_GUARD_LIVE_STATE_UNEXPECTED/);
});

test('the in-process fence import is pinned to the installed, unchanged fence module', async () => {
  const {FENCE_MODULE_SHA256} = await import('./db-guard-transition.mjs');
  assert.equal(FENCE_MODULE_SHA256, sha(repo('ops/scripts/bootstrap-fence.mjs')));
});

test('the wrapper pins the interpreter that measures the node contract', () => {
  const wrapper = repo('ops/recovery-tools/db-guard-transition').toString();
  assert.match(wrapper, /trusted_file \/usr\/bin\/node 755\n/);
  assert.ok(wrapper.includes(CONTRACT_UPDATES.nodeSha256.new), 'wrapper node pin equals the re-sealed node contract');
  assert.ok(wrapper.indexOf('sha256sum /usr/bin/node') < wrapper.indexOf('--no-addons "$MODULE"'), 'pin is checked before node runs');
});

test('the re-sealed profile matches the live measurement verifyHostProfile will take', () => {
  const {tools, archived} = releasedHost();
  const inputs = archived();
  const sealed = JSON.parse(resealRecords(inputs, tools).profile.toString()).contracts;
  // After apply the host measures the untouched contracts as before, the newly
  // installed guard and the already patched node binary.
  const measured = {...inputs.profile.contracts, [CONTRACT]: tools[GUARD].new,
    nodeSha256: CONTRACT_UPDATES.nodeSha256.new};
  assert.notDeepEqual(inputs.profile.contracts, measured, 'the archived profile is stale');
  assert.deepEqual(sealed, measured, 'every re-sealed contract equals what the host will measure');
});
