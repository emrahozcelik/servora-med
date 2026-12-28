import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { alignIdentityEnvironment, environmentBaseline } from '../scripts/deployment-controller.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const registry = readFileSync(join(root, 'server/src/modules/installation-modules/registry.ts'), 'utf8');
const keys = [...registry.matchAll(/legacyEnvKey:\s*['"]([A-Z0-9_]+)['"]/g)].map(match => match[1]);

// MOD-008 includes startup settings outside the operator registry. Backup
// service controls belong to operations and have their own contracts.
const config = readFileSync(join(root, 'server/src/config.ts'), 'utf8');
const productFlags = new Set(keys);
for (const [, key] of config.matchAll(/\benv\.([A-Z0-9_]+_ENABLED)\b/g)) {
  if (!['BACKUP_ENABLED', 'BACKUP_WORKER_ENABLED'].includes(key)) productFlags.add(key);
}

test('MOD-008 keeps host tooling independent of product state', () => {
  const forbidden = new Set([...productFlags, 'installation_module_state', 'operator_audit_events']);
  const checkSource = path => {
    const source = readFileSync(path, 'utf8');
    for (const token of forbidden) {
      assert.ok(!source.includes(token), `${relative(root, path)} references ${token}`);
    }
  };
  checkSource(join(root, 'ops/deploy-production.sh'));
  for (const dir of ['ops/recovery-tools', 'ops/scripts', '.github/workflows']) {
    const base = join(root, dir);
    for (const name of readdirSync(base, { recursive: true })) {
      if (/\.(md|test\.mjs)$/.test(name)) continue;
      const path = join(base, name);
      if (!statSync(path).isFile()) continue;
      checkSource(path);
      if (dir === 'ops/recovery-tools') {
        assert.doesNotMatch(name, /^(pm-recovery|outcome-review)-activation/);
      }
    }
  }
});

test('MOD-010 release and rollback preserve legacy settings and the sealed environment baseline', () => {
  const settings = [...productFlags].map((key, i) => `${key}=${i % 2 === 0}\n`).join('');
  const oldSha = 'a'.repeat(40);
  const nextSha = 'b'.repeat(40);
  const schema = '083_outcome_review';
  const before = `NODE_ENV=production\nHEALTH_SCHEMA_VERSION=${schema}\n${settings}SERVORA_RELEASE_SHA=${oldSha}\n`;
  const baseline = environmentBaseline(before);
  for (const target of [schema, '084_fixture']) {
    const after = alignIdentityEnvironment(before, target, nextSha);
    assert.equal(after, before.replace(schema, target).replace(oldSha, nextSha));
    assert.equal(environmentBaseline(after), baseline);
    assert.equal(alignIdentityEnvironment(after, schema, oldSha), before);
  }
});

test('R4 continues to detect edits to every product setting', () => {
  assert.ok(keys.includes('PAST_MEETING_RECOVERY_ENABLED') && keys.includes('JOB_OUTCOME_REVIEW_ENABLED'));
  const env = 'NODE_ENV=production\nHEALTH_SCHEMA_VERSION=083_outcome_review\nSERVORA_RELEASE_SHA=' + 'a'.repeat(40) + '\n';
  for (const key of productFlags) {
    const enabled = environmentBaseline(env + key + '=true\n');
    assert.notEqual(enabled, environmentBaseline(env), key);
    assert.notEqual(enabled, environmentBaseline(env + key + '=false\n'), key);
  }
});
