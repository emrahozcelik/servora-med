import assert from 'node:assert/strict';
import test from 'node:test';
import { planServerShards, SERVER_SHARDS, verifyServerShardCoverage } from '../ci/server-vitest-shards.mjs';

test('balances heavy tests and includes newly discovered files exactly once', () => {
  const files = ['heavy-a', 'heavy-b', 'heavy-c', 'heavy-d', 'medium', 'small', 'new-a', 'new-b']
    .map(name => `tests/${name}.test.ts`);
  const weights = Object.fromEntries(files.slice(0, 6).map((file, index) => [file, [9000, 8500, 8000, 7500, 7000, 1000][index]]));
  const groups = planServerShards(files, weights);
  assert.equal(groups.length, SERVER_SHARDS);
  assert.deepEqual(groups, [...files.slice(0, 5).map(file => [file]), [files[6], files[7], files[5]]]);
  assert.deepEqual(planServerShards(files.toReversed(), weights), groups);
  assert.throws(() => planServerShards([...files, files[0]], weights), /duplicate/);
});

test('accepts mixed-attempt reports for the same commit and rejects incomplete coverage', () => {
  const restore = 'tests/backup-restore-dr-postgres.test.ts';
  const files = ['tests/a.test.ts', 'tests/b.test.ts', 'tests/c.test.ts', 'tests/d.test.ts', 'tests/e.test.ts', restore];
  const run = { sha: 'a'.repeat(40), runId: '90210', attempt: 2 };
  const inventory = { ...run, attempt: 1, shard: 'inventory', files };
  const shards = planServerShards(files).map(([file], index) => ({
    ...run, attempt: 1, shard: index + 1,
    files: { [file]: [[['suite'], file, 4, 1, 'passed']] },
  }));
  const latest = { ...shards[1], attempt: 2 };
  assert.deepEqual(verifyServerShardCoverage([inventory, ...shards, latest], run), { files: 6, passed: 6, skipped: 0 });
  assert.throws(() => verifyServerShardCoverage([{ ...inventory, files: files.slice(0, 3) }, ...shards], run),
    /Missing BR7 database restore/);
  const original = shards.find(report => Object.hasOwn(report.files, restore));
  for (const state of ['skipped', 'todo']) {
    const retry = { ...original, attempt: 2, files: { [restore]: [[['suite'], restore, 4, 1, state]] } };
    assert.throws(() => verifyServerShardCoverage([inventory, ...shards, retry], run), /BR7 database restore must pass/);
  }
  assert.throws(() => verifyServerShardCoverage([inventory, ...shards.slice(0, -1)], run), /Missing.*shard 6/);
  assert.throws(() => verifyServerShardCoverage([inventory, ...shards, { ...latest, files: {} }], run), /shard 2.*file set/);
  assert.throws(() => verifyServerShardCoverage([inventory, ...shards, { ...latest, sha: 'b'.repeat(40) }], run), /different commit or run/);
});
