import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

import { stagePlatformDbAccessHost } from '../recovery-tools/stage-platform-db-access-host.mjs';

test('a marked release invokes migrations as the separate OS user with a clean environment', () => {
  const release = mkdtempSync(path.join(tmpdir(), 'platform-deploy-'));
  try {
    const helper = path.join(stagePlatformDbAccessHost(path.join(release, 'host-candidate')), 'ops/scripts/deploy-production-host.sh');
    const db = path.join(release, 'server/dist/db');
    mkdirSync(db, { recursive: true });
    const output = () => execFileSync('/bin/bash', ['-c', `
      source "$1"
      run_release_node() {
        if [[ "\${3:-}" == connection-id ]]; then echo '123456:16385'
        else printf 'legacy|%s\n' "$2"; fi
      }
      require_platform_migration_config() { return 0; }
      sudo() { printf '%s\n' "$@"; }
      run_release_migrations "$2"
    `, 'fixture', helper, release], { encoding: 'utf8' });

    assert.match(output(), /^legacy\|.*migrate\.js/);
    writeFileSync(path.join(db, 'platform-db-access.version'), 'servora-platform-db-access-v1\n');
    const args = output().trim().split('\n');
    assert.deepEqual(args.slice(0, 5), ['-u', 'servora-med-migrate', '--', '/usr/bin/env', '-i']);
    assert.ok(args.includes('SERVORA_CONTROLLED_MIGRATION=1'));
    assert.ok(args.includes('MIGRATION_EXPECTED_IDENTITY=123456:16385'));
    assert.ok(args.includes('--env-file=/etc/servora-med/servora-med-migration.env'));
    assert.equal(args.at(-1), path.join(db, 'migrate.js'));
    assert.ok(args.every((argument) => !argument.includes('DATABASE_URL')));
  } finally {
    rmSync(release, { recursive: true, force: true });
  }
});

test('normal deploy and R4 both check ACL before activation', () => {
  const parent = mkdtempSync(path.join(tmpdir(), 'platform-r4-'));
  try {
    const output = stagePlatformDbAccessHost(path.join(parent, 'candidate'));
    const source = readFileSync(path.join(output, 'ops/scripts/deploy-production-host.sh'), 'utf8');
    const controller = readFileSync(path.join(output, 'ops/scripts/deployment-controller.mjs'), 'utf8');
    const normal = source.slice(source.indexOf('deploy_phase() {'), source.indexOf('r4_retain_artifact() {'));
    const r4 = source.slice(source.indexOf('r4_deploy_attempt() {'), source.indexOf('rollback_phase() {'));
    assert.match(normal, /verify_platform_access.*PLATFORM_DB_ACCESS_UNVERIFIED[\s\S]*run_release_migrations[\s\S]*verify_platform_access.*SERVICE_STOPPED[\s\S]*atomic_switch/);
    assert.match(r4, /run_release_migrations[\s\S]*verify_platform_access.*PLATFORM_DB_ACCESS_UNVERIFIED_FENCED[\s\S]*r4_controller recover/);
    assert.match(controller, /SERVORA_REQUIRE_PLATFORM_ACCESS=1/);
    assert.match(controller, /direction === 'old'[\s\S]*verify-legacy-rollback[\s\S]*run\(release/);
    assert.match(normal, /MIGRATIONS_APPLIED.*-eq 0[\s\S]*restart_previous_if_compatible/);
    execFileSync('/bin/bash', ['-n', path.join(output, 'ops/scripts/deploy-production-host.sh')]);
    execFileSync(process.execPath, ['--check', path.join(output, 'ops/scripts/deployment-controller.mjs')]);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test('zero migration delta never restarts the previous release without a fresh runtime check', () => {
  const parent = mkdtempSync(path.join(tmpdir(), 'platform-previous-runtime-'));
  try {
    const output = stagePlatformDbAccessHost(path.join(parent, 'candidate'));
    const helper = path.join(output, 'ops/scripts/deploy-production-host.sh');
    const old = path.join(parent, 'previous');
    const candidate = path.join(parent, 'marked');
    for (const directory of [old, candidate]) mkdirSync(path.join(directory, 'server/dist/db'), { recursive: true });
    writeFileSync(path.join(candidate, 'server/dist/db/platform-db-access.version'), 'servora-platform-db-access-v2\n');

    const execute = (passRole, passSchema) => execFileSync('/bin/bash', ['-c', `
      source "$1"
      OLD_RELEASE="$2"
      SERVICE_STOPPED=true
      assert_release_dir() { return 0; }
      current_release() { printf "%s\n" "$OLD_RELEASE"; }
      run_release_node() {
        [[ "$1" == "$candidate" && "$3" == verify-legacy-rollback && "$passRole" == yes ]]
      }
      run_schema_check() { [[ "$1" == "$OLD_RELEASE" && "$passSchema" == yes ]]; }
      systemctl() { printf 'STARTED\n' >&2; }
      if restart_previous_if_compatible "$3"; then echo START_ALLOWED; else echo FENCED; fi
    `, 'fixture', helper, old, candidate], { encoding: 'utf8', env: { ...process.env, candidate, passRole, passSchema } });
    assert.equal(execute('no', 'yes').trim(), 'FENCED');
    assert.equal(execute('yes', 'no').trim(), 'FENCED');
    assert.equal(execute('yes', 'yes').trim(), 'START_ALLOWED');
    writeFileSync(path.join(old, 'server/dist/db/platform-db-access.version'), 'unrecognized\n');
    assert.equal(execute('yes', 'yes').trim(), 'FENCED');
  } finally { rmSync(parent, { recursive: true, force: true }); }
});
