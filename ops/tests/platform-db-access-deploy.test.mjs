import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fenceFixture, ID } from './bootstrap-fence-fixture.mjs';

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

test('R4 checks the old runtime or the marked target before permitting a start', () => {
  const parent = mkdtempSync(path.join(tmpdir(), 'platform-r4-gates-'));
  try {
    const output = stagePlatformDbAccessHost(path.join(parent, 'candidate'));
    const controller = readFileSync(path.join(output, 'ops/scripts/deployment-controller.mjs'), 'utf8');
    const recover = controller.slice(controller.indexOf('export async function recoverAttempt('));
    assert.match(recover, /runTargetSchemaCheck\(context\);\s*await check\(\);\s*record\('START_INTENT'\)/);
    assert.match(controller, /alignAttemptPointer\(attemptId,'old'\);\s*runTargetSchemaCheck\(context,'old'\);\s*await check\(\);\s*try \{[\s\S]*'r4-abort-issue'\);\s*grantStartPermit/);

    const candidate = 'a'.repeat(40);
    const old = 'b'.repeat(40);
    const markers = new Map([[candidate, 'servora-platform-db-access-v2\n']]);
    const profiles = new Set();
    const markerFor = (file) => file.endsWith('platform-db-access-profile.json')
      ? (profiles.has(file.split('/')[4]) ? 'profile' : undefined)
      : markers.get(file.split('/')[4]);
    const calls = [];
    let drift = true;
    const sandbox = {
      existsSync: (file) => markerFor(file) !== undefined,
      readFileSync: (file) => markerFor(file),
      COMMAND_ENV: { PATH: '/usr/bin' },
      ENV_FILE: '/fixture/runtime.env',
      execFileSync: (command, args) => {
        assert.equal(command, '/usr/bin/sudo');
        calls.push(args);
        if (drift && args.includes('verify-legacy-rollback')) throw new Error('fixture ACL drift');
      },
    };
    const start = controller.indexOf('export function runTargetSchemaCheck(');
    const end = controller.indexOf('/** DB056 recovery', start);
    assert.ok(start >= 0 && end > start);
    vm.runInNewContext(controller.slice(start, end).replace('export function ', 'function '), sandbox);
    const context = { approval: { releaseSha: candidate, oldReleaseSha: old } };
    assert.throws(() => sandbox.runTargetSchemaCheck(context, 'old'), /RECOVERY_SCHEMA_CHECK_FAILED/);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('verify-legacy-rollback'));
    drift = false;
    sandbox.runTargetSchemaCheck(context, 'old');
    assert.ok(calls.at(-1).at(-1).includes('/'+old+'/'));
    sandbox.runTargetSchemaCheck(context);
    assert.ok(calls.at(-1).includes('SERVORA_REQUIRE_PLATFORM_ACCESS=1'));
    assert.ok(calls.at(-1).at(-1).includes('/'+candidate+'/'));
    markers.set(candidate, 'servora-platform-db-access-v10\n');
    sandbox.runTargetSchemaCheck(context);
    assert.ok(calls.at(-1).includes('SERVORA_REQUIRE_PLATFORM_ACCESS=1'));
    markers.set(old, 'servora-platform-db-access-v10\n');
    sandbox.runTargetSchemaCheck(context,'old');
    assert.ok(calls.at(-2).includes('verify'));
    profiles.add(old);
    calls.length=0;
    sandbox.runTargetSchemaCheck(context,'old');
    assert.equal(calls.length,1);
    assert.ok(calls[0].at(-1).endsWith('/'+old+'/server/dist/db/schema-check.js'));
    markers.set(old, 'unrecognized\n');
    assert.throws(() => sandbox.runTargetSchemaCheck(context, 'old'), /RECOVERY_SCHEMA_CHECK_FAILED/);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('V5b candidate stops timers and all installed DB clients before the session probe', async () => {
  const parent = mkdtempSync(path.join(tmpdir(), 'platform-stop-'));
  try {
    const output = stagePlatformDbAccessHost(path.join(parent, 'candidate'));
    const helper = path.join(output, 'ops/scripts/deploy-production-host.sh');
    const probe = (scenario) => execFileSync('/bin/bash', ['-c', `
      source "$1"
      systemctl() {
        local unit="$2"
        case "$1" in
          stop)
            echo "stop $unit"
            [[ "$scenario:$unit" != stop-failed:servora-med-backup-worker.service ]] ;;
          show)
            if [[ "$scenario" == unavailable ]]; then return 1; fi
            if [[ "$scenario:$unit" == missing:servora-med.service ||
                  "$scenario:$unit" == optional:servora-med-people-archive.timer ]]; then
              echo not-found
            elif [[ "$3" == --property=LoadState ]]; then echo loaded
            elif [[ "$scenario:$unit" == stuck:servora-med-people-archive.service ]]; then echo active
            else echo inactive; fi ;;
          *) return 1 ;;
        esac
      }
      run_release_node() {
        echo "probe $3"
        [[ "$scenario" != session ]]
      }
      if v5b_stop_and_probe /fixture; then echo READY; else echo STOP; fi
    `, 'fixture', helper], { encoding: 'utf8', env: { ...process.env, scenario } }).trim().split('\n');
    assert.deepEqual(probe('installed'), [
      'stop servora-med-backup.timer', 'stop servora-med-people-archive.timer',
      'stop servora-med-backup.service', 'stop servora-med-people-archive.service',
      'stop servora-med-backup-worker.service', 'stop servora-med.service',
      'probe rebind-preflight', 'READY',
    ]);
    const optional = probe('optional');
    assert.equal(optional.at(-1), 'READY');
    assert.ok(!optional.includes('stop servora-med-people-archive.timer'));
    for (const scenario of ['unavailable', 'missing', 'stuck', 'stop-failed']) {
      const lines = probe(scenario);
      assert.equal(lines.at(-1), 'STOP');
      assert.ok(!lines.includes('probe rebind-preflight'));
    }
    assert.equal(probe('session').at(-1), 'STOP');
    const scripts = path.join(output, 'ops/scripts');
    const wrapper = readFileSync(path.join(scripts, 'bootstrap-fence.sh'), 'utf8');
    const hash = createHash('sha256').update(readFileSync(path.join(scripts, 'bootstrap-fence.mjs'))).digest('hex');
    assert.ok(wrapper.includes('== ' + hash + ' ]]'));
    assert.equal(readFileSync(path.join(scripts,'v5b-rebind.mjs'),'utf8'),
      readFileSync(new URL('../recovery-tools/v5b-rebind.mjs',import.meta.url),'utf8'));
    const staged = readFileSync(helper,'utf8');
    assert.match(staged, /v5b_transition deploy[\s\S]*return[\s\S]*run_release_migrations/);
    assert.match(staged, /if \[\[ -e "\$V5B_TX"[\s\S]*V5B_REBIND_INCOMPLETE_RECOVERY_REQUIRED[\s\S]*rollback_phase/);
    const controller = readFileSync(path.join(scripts,'deployment-controller.mjs'),'utf8');
    assert.match(controller,/await quiescence\(\);\s*rebindAttempt\(context,'r4-verify'\);[\s\S]*record\('HEALTH_PASSED'\);[\s\S]*finally[\s\S]*rebindAttempt\(context,'r4-complete'\)/);
    assert.match(staged,/v5b-rebind-rollback\|forward-recovery\|pre-migration-abort\) ;;/);
    assert.match(controller,/rebindAttempt\(context,'r4-abort'\);[\s\S]*checkpointAttempt\(attemptId,'ABORT_INTENT'\)[\s\S]*checkpointAttempt\(attemptId,'ABORTED'\)[\s\S]*rebindAttempt\(context,'r4-abort-complete'\);\s*handBackToSystemd/);
    const fence = await import(path.join(output, 'ops/scripts/bootstrap-fence.mjs'));
    for (const operation of ['v5b-rebind-resume', 'v5b-rebind-rollback']) {
      const fixture = fenceFixture(fence.REQUIRED_MANAGEMENT_FILES);
      const guard = fence.createBootstrapFenceGuard(fixture.io);
      assert.throws(() => guard(operation), /BOOTSTRAP_FENCE_CLOSED/);
      fixture.releaseFence();
      assert.equal(guard(operation).state, 'RELEASED');
      assert.throws(() => guard(operation, ID), /OPERATION_INVALID/);
    }
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('staged controller resumes ABORT_INTENT once or adopts a proven healthy OLD',async t=>{
  const parent=mkdtempSync(path.join(tmpdir(),'r4-intent-'));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const output=stagePlatformDbAccessHost(path.join(parent,'candidate'));
  const source=readFileSync(path.join(output,'ops/scripts/deployment-controller.mjs'),'utf8');
  const code=source.slice(source.indexOf('export async function abortAttempt('),
    source.indexOf('if (process.argv[1] && import.meta.url')).replace('export async','async');
  for (const state of ['reserved','issued','unknown','unhealthy']) {
    const events=[];
    const noop=()=>{};
    const record={phase:'ABORT_INTENT',abortStarts:1,lastStart:'intent',migrationCommitted:false};
    const sandbox={
      STATE_ROOT:'/fixture',COMMAND_ENV:{},loadAttempt:noop,reconcileInitialization:noop,
      currentAttempt:()=>({approval:{allowPreMigrationAbort:true},checkpoint:{record}}),
      assertRetainedBackups:noop,verifyAttemptRelease:noop,assertApprovedPointer:noop,
      existsSync:()=>true,assertBarrier:noop,execFileSync:noop,settleGuard:noop,
      withGuard:(_,direction,run)=>{assert.equal(direction,'old');return run(noop,noop,noop);},
      rebindAttempt:(_,action)=>{
        events.push(action);
        if (action==='r4-abort-state') return state==='unhealthy'?'issued':state;
      },
      checkpointAttempt:(_,phase)=>events.push(phase),
      alignAttemptEnvironment:noop,alignAttemptPointer:noop,
      runTargetSchemaCheck:(_,direction)=>{assert.equal(direction,'old');events.push('schema');},
      systemctl:verb=>events.push(verb),grantStartPermit:()=>events.push('permit'),revokeStartPermit:noop,
      assertProcessAndHealth:()=>{if (state==='unhealthy') throw Error('UNHEALTHY');return 42;},
      handBackToSystemd:noop,unlinkSync:noop,flushDirectory:noop,
    };
    vm.runInNewContext(code,sandbox);
    if (state==='unknown' || state==='unhealthy') {
      await assert.rejects(sandbox.abortAttempt(ID),/AMBIGUOUS|UNHEALTHY/);
      assert.deepEqual(events,['r4-abort-state']);
      continue;
    }
    await sandbox.abortAttempt(ID);
    assert.deepEqual(events,['r4-abort-state',...(state==='reserved'
      ? ['stop','r4-abort','schema','reset-failed','r4-abort-issue','permit','start'] : ['schema']),
      'ABORTED','r4-abort-complete','COMPLETED_ABORT']);
  }
});
