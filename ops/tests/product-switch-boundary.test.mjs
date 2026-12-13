import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { environmentBaseline } from '../scripts/deployment-controller.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const registry = readFileSync(join(root, 'server/src/modules/installation-modules/registry.ts'), 'utf8');
const keys = [...registry.matchAll(/legacyEnvKey:\s*['"]([A-Z0-9_]+)['"]/g)].map(match => match[1]);

test('MOD-006 keeps host tooling independent of product state', () => {
  const forbidden = new Set([...keys, 'CALENDAR_ENABLED', 'JOB_ASSIGNMENT_WINDOW_ENABLED',
    'LATENESS_ALERTS_ENABLED', 'installation_module_state', 'operator_audit_events']);
  for (const dir of ['ops/recovery-tools', 'ops/scripts', '.github/workflows']) {
    const base = join(root, dir);
    for (const name of readdirSync(base, { recursive: true })) {
      if (/\.(md|test\.mjs)$/.test(name)) continue;
      const path = join(base, name);
      if (!statSync(path).isFile()) continue;
      const source = readFileSync(path, 'utf8');
      for (const token of forbidden) {
        assert.ok(!source.includes(token), `${relative(root, path)} references ${token}`);
      }
      if (dir === 'ops/recovery-tools') {
        assert.doesNotMatch(name, /^(pm-recovery|outcome-review)-activation/);
      }
    }
  }
});

test('R4 continues to detect edits to every legacy module setting', () => {
  assert.ok(keys.includes('PAST_MEETING_RECOVERY_ENABLED') && keys.includes('JOB_OUTCOME_REVIEW_ENABLED'));
  const env = 'NODE_ENV=production\nHEALTH_SCHEMA_VERSION=083_outcome_review\nSERVORA_RELEASE_SHA=' + 'a'.repeat(40) + '\n';
  for (const key of keys) {
    const enabled = environmentBaseline(env + key + '=true\n');
    assert.notEqual(enabled, environmentBaseline(env), key);
    assert.notEqual(enabled, environmentBaseline(env + key + '=false\n'), key);
  }
});
