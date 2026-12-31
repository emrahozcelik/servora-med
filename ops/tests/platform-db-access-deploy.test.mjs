import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
    const normal = source.slice(source.indexOf('deploy_phase() {'), source.indexOf('retain_release_artifact() {'));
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
    markers.set(candidate, 'servora-platform-db-access-v12\n');
    sandbox.runTargetSchemaCheck(context);
    assert.ok(calls.at(-1).includes('SERVORA_REQUIRE_PLATFORM_ACCESS=1'));
    markers.set(candidate, 'servora-platform-db-access-v13\n');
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
    // Import the exact candidate with its unchanged installed dependencies.
    for (const name of ['deployment-attempt','deployment-db-guard','migration-reconciliation',
      'trusted-time','historical-recovery-evidence']) {
      copyFileSync(new URL('../scripts/'+name+'.mjs',import.meta.url),path.join(scripts,name+'.mjs'));
    }
    const candidateModule=await import(path.join(scripts,'deployment-controller.mjs'));
    assert.equal(typeof candidateModule.currentAttempt,'function');
    const staged = readFileSync(helper,'utf8');
    assert.match(staged,/for file in deployment-controller.*v5b-rebind\.mjs; do/);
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

// Run the staged admission chain, including trustedFile and the actual systemctl
// parser. Fixture boundaries are OS I/O, approval/checkpoint persistence,
// sealed releases and the database guard. No host profile check is stubbed.
async function controllerProfile(t, stage, takeover=false) {
  const parent=mkdtempSync(path.join(tmpdir(),'r4-profile-'));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const scripts=path.join(stagePlatformDbAccessHost(path.join(parent,'candidate')),'ops/scripts');
  const source=readFileSync(path.join(scripts,'deployment-controller.mjs'),'utf8');
  const {fixture,id,old,next,start}=await import('./v5b-rebind-fixture.mjs');
  const {unitPolicy,parseRebindJournal}=await import(path.join(scripts,'v5b-rebind.mjs'));
  const {run,host,file}=fixture(t,true);
  const begin={...start,action:'r4-begin',attempt:id};
  if (takeover) assert.throws(()=>run(start,'MIGRATED'),/CRASH/);
  else if (stage==='PREPARING') assert.throws(()=>run(begin,stage),/CRASH/);
  else {
    run(begin);
    if (stage==='COMPLETED') {
      host.versions=host.release(next).versions;
      run({...begin,action:'r4-verify'});
      host.link=next;
      assert.throws(()=>run({...begin,action:'r4-complete'},stage),/CRASH/);
    }
  }
  const root='/var/lib/servora-med/deploy';
  const tx=root+'/v5b-rebind-transaction.json';
  const base='/etc/systemd/system/servora-med.service';
  const r4=base+'.d/90-servora-recovery.conf', v5b=base+'.d/91-servora-rebind.conf';
  const api=unitPolicy('servora-med.service');
  const files=new Map([[tx,readFileSync(file,'utf8')],[v5b,api]]);
  if (!takeover) files.set(r4,'[Service]\nRestart=no\n');
  const env='/etc/servora-med/servora-med.env';
  const digest=value=>createHash('sha256').update(value).digest('hex');
  const context={approval:{attemptId:id,releaseSha:next,oldReleaseSha:old,artifactSha256:start.artifact,
    oldCatalog:[{version:'001_first'}],allowForwardRecovery:true},approvalSha256:'a'.repeat(64)};
  const profile={machineId:'machine',contracts:new Proxy({}, {get:()=>digest('sealed')}),
    envBaselineSha256:digest(''),databaseIdentity:{clusterId:'123',databaseOid:'456'}};
  const owner={attemptId:id,approvalSha256:context.approvalSha256};
  const barrier={...owner};
  const counts={organizations:1,admins:2,staff:3,customers:4,products:5,jobs:6,demo_data:7};
  const props={User:'servora-med',Group:'servora-med',WorkingDirectory:'/opt/servora-med/current/server',
    FragmentPath:base,EnvironmentFiles:env+' (ignore_errors=no)',NeedDaemonReload:'no',Restart:'no',
    ExecStart:'{ path=/usr/bin/node ; argv[]=/usr/bin/node dist/index.js ; ignore_errors=no ; pid=1 }',
    DropInPaths:takeover?v5b:r4+' '+v5b};
  const modes=new Map();
  const checkpoint={phase:stage==='COMPLETED'?'HEALTH_PASSED':'FENCED'};
  const box={Buffer,ENV_FILE:env,STATE_ROOT:root,INSTALLED:'/usr/local/libexec/servora-med',
    COMMAND_ENV:{},digest,unitPolicy,parseRebindJournal,constants:{O_RDONLY:0,O_NOFOLLOW:1},
    realpathSync:p=>p,openSync:p=>p,closeSync:()=>{},
    lstatSync:p=>{
      if (!files.has(p) && (p.endsWith('.conf') || p===tx)) throw Object.assign(Error(),{code:'ENOENT'});
      return {uid:0,mode:0o755,isDirectory:()=>true,isSymbolicLink:()=>false};
    },
    fstatSync:p=>({uid:0,gid:0,nlink:1,isFile:()=>true,mode:modes.get(p) ??
      (files.has(p)?0o600:p===env?0o640:p.endsWith('/node') || p.endsWith('/deploy-production-host')?0o755:0o644)}),
    readFileSync:p=>p==='/etc/machine-id'?'machine':Buffer.from(p===env?
      'HEALTH_SCHEMA_VERSION=001_first\nSERVORA_RELEASE_SHA='+old+'\n':files.get(p)??'sealed'),
    execFileSync:(cmd,args)=>{
      assert.equal(cmd,'/usr/bin/systemctl');assert.equal(args[0],'show');
      return Object.entries(props).map(([k,v])=>k+'='+v).join('\n');
    },
    readRootApproval:()=>context,readRootProfile:()=>profile,readProtectedRecord:p=>({record:p.endsWith("activation.block")?barrier:owner}),
    readLatestCheckpoint:()=>({record:checkpoint}),
    advanceAttempt:(_,ctx,event)=>({phase:event.kind}),
    verifyAttemptRelease:()=>{},assertRetainedBackups:()=>{},assertStoppedWriters:()=>{},
    withGuard:(_,direction,run)=>{assert.equal(direction,'old');return run(()=>{},()=>counts,()=>{});},
    appendRootCheckpoint:(_,next)=>next,
  };
  const section=(a,b)=>{
    const i=source.indexOf(a),j=source.indexOf(b,i+1);
    assert.ok(i>=0 && j>i,a);
    return source.slice(i,j).replace(/^export /gm,'');
  };
  vm.runInNewContext([
    section('function existsSync(', 'function flushDirectory('),
    section('export function currentAttempt(', 'function writeAttemptBarrier('),
    section('function assertBarrier(', 'export function alignAttemptPointer('),
    section('function trustedFile(', 'export function alignIdentityEnvironment('),
    section('function systemctl(', 'function trustedBackupDirectory('),
    section('export async function recordFreshMigrationIntent(', 'function assertApprovedPointer('),
  ].join('\n'),box);
  const intent=()=>box.recordFreshMigrationIntent(id,{...counts,demoData:counts.demo_data});
  return {box,section,counts,run,host,file,root,id,verify:()=>box.currentAttempt(id),intent,checkpoint,files,tx,r4,v5b,props,owner,barrier,modes,profile,context};
}

test('staged migration-intent revalidates the live rebind policy before checkpointing',async t=>{
  const {intent,files,v5b}=await controllerProfile(t,'PENDING_WRITTEN');
  assert.equal((await intent()).phase,'MIGRATION_INTENT');
  files.set(v5b,'[Service]\nRestart=no\n');
  await assert.rejects(intent(),/RECOVERY_SERVICE_CONTRACT_MISMATCH/);
});

test('staged currentAttempt admits owned 90+91 and matching standalone 91 takeover',async t=>{
  for (const takeover of [false,true]) {
    const {verify}=await controllerProfile(t,'PENDING_WRITTEN',takeover);
    assert.equal(verify().checkpoint.record.phase,'FENCED');
  }
});

test('staged controller accepts only the correct publication and cleanup windows',async t=>{
  const install=await controllerProfile(t,'PREPARING');
  install.props.DropInPaths=install.r4;
  assert.throws(install.verify,/CONTRACT_MISMATCH/);
  install.props.NeedDaemonReload='yes';
  install.verify();
  install.files.delete(install.v5b);
  assert.throws(install.verify,/CONTRACT_MISMATCH/);
  install.props.NeedDaemonReload='no';
  install.verify();

  const cleanup=await controllerProfile(t,'COMPLETED');
  cleanup.files.delete(cleanup.v5b);
  assert.throws(cleanup.verify,/CONTRACT_MISMATCH/);
  cleanup.props.NeedDaemonReload='yes';
  cleanup.verify();
  cleanup.checkpoint.phase='FENCED';
  assert.throws(cleanup.verify,/CONTRACT_MISMATCH/);
  cleanup.checkpoint.phase='HEALTH_PASSED';
  cleanup.props.DropInPaths=cleanup.r4;
  cleanup.props.NeedDaemonReload='no';
  cleanup.verify();
  cleanup.files.delete(cleanup.tx);
  cleanup.verify();
  cleanup.files.delete(cleanup.r4);
  cleanup.props.DropInPaths='';
  cleanup.props.Restart='on-failure';
  cleanup.verify();
});

test('staged controller rejects unowned, altered, missing or unrelated rebind evidence',async t=>{
  const {verify,files,tx,r4,v5b,props,owner,barrier,modes,profile,context}=await controllerProfile(t,'PENDING_WRITTEN');
  for (const [target,key,bad] of [
    [props,'DropInPaths',r4+' '+v5b+' /tmp/other.conf'],[props,'DropInPaths',v5b+' '+r4],
    [props,'DropInPaths',v5b],[props,'DropInPaths',r4],[props,'Restart','on-failure'],
    [props,'NeedDaemonReload','yes'],[props,'User','root'],[owner,'approvalSha256','wrong'],
    [barrier,'attemptId','wrong'],[context.approval,'attemptId','wrong'],
    [context.approval,'artifactSha256','0'.repeat(64)],[context.approval,'releaseSha','c'.repeat(40)],
    [context.approval,'oldReleaseSha','d'.repeat(40)],[context.approval,'oldCatalog',[]],
    [profile.databaseIdentity,'databaseOid','999'],
  ]) {
    const saved=target[key];
    target[key]=bad;
    assert.throws(verify,/RECOVERY_/,key);
    target[key]=saved;
  }
  for (const file of [tx,r4,v5b]) {
    const saved=files.get(file);
    modes.set(file,0o644);
    assert.throws(verify,/UNTRUSTED/);
    modes.delete(file);
    files.set(file,saved+' ');
    assert.throws(verify,/MISMATCH|INCOMPLETE/);
    files.delete(file);
    props.NeedDaemonReload='yes';
    assert.throws(verify,/MISMATCH/);
    props.NeedDaemonReload='no';
    files.set(file,saved);
  }
  verify();
});

test('standalone 91 requires the exact forward takeover and tolerates pending 90 install',async t=>{
  const {verify,context,files,r4,props}=await controllerProfile(t,'MIGRATED',true);
  context.approval.allowForwardRecovery=false;
  assert.throws(verify,/CONTRACT_MISMATCH/);
  context.approval.allowForwardRecovery=true;
  files.set(r4,'[Service]\nRestart=no\n');
  props.NeedDaemonReload='yes';
  verify();
  files.set(r4,'[Service]\nRestart=always\n');
  assert.throws(verify,/CONTRACT_MISMATCH/);
});

// Empty R4 state. Use the staged initialization, owner, checkpoint, barrier,
// forward controller and rebind functions. Redirect root paths into a private
// directory and emulate the DB lock, systemd and signed external inputs.
async function interruptedDeploy(t) {
  const fs=await import('node:fs');
  const attempt=await import('../scripts/deployment-attempt.mjs');
  const {timeEvidenceAt,approvalFixture}=await import('./trusted-time-fixture.mjs');
  const f=await controllerProfile(t,'MIGRATED',true);
  const {box,section,host,files,props,run,file,tx,context,root,id,r4,v5b,counts}=f;
  const local=p=>path.join(host.dir,p.slice(root.length));
  const disk=p=>p.startsWith(root+'/') && p!==tx;
  const a=context.approval;
  const catalog=host.versions.map(version=>({version,sha256:'e'.repeat(64)}));
  context.approval={...approvalFixture(),...a,oldArtifactSha256:host.profile.artifactSha256,
    oldCatalog:catalog.slice(0,1),targetCatalog:catalog};
  const now=timeEvidenceAt(Date.parse('2026-10-12T09:30:00.000Z'));
  const read=p=>({record:JSON.parse(readFileSync(local(p),'utf8')),sha256:box.digest(readFileSync(local(p)))});
  const dir=root+'/attempts/'+id;
  const latest=()=>read(dir+'/'+fs.readdirSync(local(dir)).sort().at(-1));
  const phases=()=>fs.readdirSync(local(dir)).sort().map(name=>read(dir+'/'+name).record.phase);
  const {lstatSync,readFileSync:readHost,execFileSync:execute}=box;
  const backup=root+'/backups/rebind-'+JSON.parse(files.get(tx)).invocationId+'-pre.dump';
  mkdirSync(local(root+'/backups'),{mode:0o700});
  writeFileSync(local(backup),JSON.stringify('sealed-predeploy'),{mode:0o600});
  let interrupt;
  Object.assign(box,{
    INITIALIZATIONS:root+'/initializations',PERMIT_FILE:root+'/permit',OPS_R4_002_POLICY:{},
    constants:fs.constants,process,validateBackupDatabase:()=>{},assertApprovedPointer:()=>{},
    validateIdentityTuple:()=>{},trustedBackupDirectory:()=>root+'/backups',
    readProtectedRecord:read,readLatestCheckpoint:latest,
    initialAttempt:c=>attempt.initialAttempt(c,now),
    advanceAttempt:(j,c,e)=>attempt.advanceAttempt(j,c,e,now),
    validateInitialAttemptRecord:attempt.validateInitialAttemptRecord,
    publishRootAdmissionConfirmation:()=>{},
    appendRootCheckpoint:(_,record)=>{
      const name=String(record.sequence).padStart(4,'0')+'.json';
      writeFileSync(local(dir+'/'+name),JSON.stringify(record),{flag:'wx',mode:0o600});
      if (interrupt===record.phase) {interrupt=null;throw Error('POWER_LOSS');}
      return latest();
    },
    lstatSync:p=>disk(p)?Object.assign(fs.lstatSync(local(p)),{uid:0,gid:0}):lstatSync(p),
    mkdirSync:(p,o)=>fs.mkdirSync(local(p),o),readdirSync:p=>fs.readdirSync(local(p)),
    linkSync:(x,y)=>fs.linkSync(local(x),local(y)),renameSync:(x,y)=>fs.renameSync(local(x),local(y)),
    unlinkSync:p=>fs.unlinkSync(local(p)),flushDirectory:()=>{},
    openSync:(p,...args)=>disk(p)?fs.openSync(local(p),...args):p,
    closeSync:fd=>{if(typeof fd==='number')fs.closeSync(fd);},
    fstatSync:fd=>typeof fd==='number'?Object.assign(fs.fstatSync(fd),{uid:0,gid:0}):
      {uid:0,gid:0,nlink:1,isFile:()=>true,mode:files.has(fd)?0o600:fd===box.ENV_FILE?0o640:
        fd.endsWith('/node')||fd.endsWith('/deploy-production-host')?0o755:0o644},
    fsyncSync:fs.fsyncSync,writeFileSync:fs.writeFileSync,
    readFileSync:(fd,...args)=>typeof fd==='number'?fs.readFileSync(fd,...args):readHost(fd,...args),
    withGuard:(_,direction,op)=>{
      assert.equal(direction,'target');
      return op(()=>assert.deepEqual(host.versions,catalog.map(e=>e.version)),()=>counts,()=>host.idle());
    },
    execFileSync:(cmd,args)=>{
      if (cmd==='/usr/bin/pgrep') throw Object.assign(Error('no writers'),{status:1});
      if (cmd==='/bin/bash') {
        assert.match(args.at(-1),/r4_suppress_restarts/);
        files.set(r4,'[Service]\nRestart=no\n');props.DropInPaths=files.has(v5b)?r4+' '+v5b:r4;
      } else if (cmd==='/usr/bin/node') {
        const [,action,sha,attempt,artifact,old,databaseIdentity,preDigest]=args;
        try {
          run({action,sha,attempt,artifact,old,databaseIdentity,preDigest},
            action==='r4-complete' ? interrupt : undefined);
        } finally {
          if (fs.existsSync(file)) files.set(tx,readFileSync(file,'utf8'));
          else {files.delete(tx);files.delete(v5b);props.DropInPaths=r4;}
        }
      } else if (args[0]==='show' && args.at(-1)==='--value') {
        return {Restart:'no',MainPID:'0',ActiveState:host.running?'active':'inactive',
          LoadState:'loaded',UnitFileState:host.workerEnabled?'enabled':'disabled'}[args[3]];
      }
      else if (args[0]==='show') return execute(cmd,args);
      else if (args[0]==='start') host.running=true;
      return '';
    },
    grantStartPermit:()=>assert.equal(latest().record.phase,'START_INTENT'),revokeStartPermit:()=>{},
    alignAttemptEnvironment:()=>host.align(a.releaseSha),alignAttemptPointer:()=>host.point(a.releaseSha),
    runTargetSchemaCheck:()=>host.schema(a.releaseSha),assertProcessAndHealth:()=>assert.ok(host.running),
  });
  vm.runInNewContext([
    section('function initializationRecord(', '/** Re-entry into the initial'),
    section('export function admitAttempt(', 'export function currentAttempt('),
    section('function writeAttemptBarrier(', 'function assertBarrier('),
    section('function assertRetainedBackups(', 'function retireCompletedOwner('),
    section('function assertIdleWriters(', '/** The stopped, owned fence'),
    section('function rebindAttempt(', 'function handBackToSystemd('),
  ].join('\n'),box);
  return {...f,local,backup,phases,recover:phase=>{interrupt=phase;return box.recoverAttempt(id);}};
}

test('normal COMMIT to R4 starts without an owner and survives checkpoint interruptions',async t=>{
  const {recover,host,phases,local,root}=await interruptedDeploy(t);
  for (const name of ['active.json','activation.block','attempts']) assert.throws(()=>readFileSync(local(root+'/'+name)),/ENOENT/);
  for (const phase of ['BACKED_UP','FENCED','MIGRATION_INTENT','DB_EXACT']) {
    await assert.rejects(recover(phase),/POWER_LOSS/);
    assert.equal(phases().at(-1),phase);
  }
  assert.match(await recover(),/HEALTH_PASSED_PENDING_ACCEPTANCE/);
  assert.deepEqual(phases(),['ADMITTED','BACKED_UP','FENCED','MIGRATION_INTENT','DB_EXACT',
    'ENV_INTENT','ENV_ALIGNED','POINTER_INTENT','POINTER_ALIGNED','START_INTENT','HEALTH_PASSED']);
  assert.equal(host.calls,1);
  assert.equal(host.running,true);
  assert.equal(host.profile.status,'active');
});

test('forward admission rejects drift before creating any R4 owner',async t=>{
  const {recover,local,root,context,counts,backup,host}=await interruptedDeploy(t);
  host.workerEnabled=true;
  await assert.rejects(recover(),/WRITERS_NOT_QUIESCENT/);
  host.workerEnabled=false;
  context.approval.allowPostdeployBackup=false;
  await assert.rejects(recover(),/NOT_AUTHORIZED/);
  context.approval.allowPostdeployBackup=true;
  counts.jobs++;
  await assert.rejects(recover(),/INVARIANT_CHANGED/);
  counts.jobs--;
  writeFileSync(local(backup),'altered');
  await assert.rejects(recover(),/BACKUP_UNTRUSTED/);
  assert.throws(()=>readFileSync(local(root+'/active.json')),/ENOENT/);
});

test('normal V5b deploy reaches migration without a controller, R4 grant or attempt ID',t=>{
  const parent=mkdtempSync(path.join(tmpdir(),'normal-v5b-'));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const scripts=path.join(stagePlatformDbAccessHost(path.join(parent,'candidate')),'ops/scripts');
  const helper=path.join(scripts,'deploy-production-host.sh');
  const output=execFileSync('/bin/bash',['-c',`
    SERVORA_DEPLOY_TEST_MODE=1 SERVORA_TEST_RELEASE_ROOT="$2" source "$1"
    ATTEMPT_ID=""
    SHA=$(printf '%040d' 1)
    mkdir -p "$RELEASE_ROOT/$SHA/server/dist/db"
    touch "$RELEASE_ROOT/$SHA/$V5B_DEFINITION"
    ARTIFACT_SHA=$(printf '%064d' 2)
    FQDN=fixture.invalid
    ALLOW_MIGRATIONS=true
    for name in require_commands validate_sha validate_fqdn validate_artifact assert_env_contract \
      assert_host_backup_contract assert_release_dir enable_service_for_boot assert_service_and_health \
      verify_archive_entries verify_artifact_checksum stage_release validate_release_tree \
      assert_candidate_backup_contract require_platform_migration_config capture_data_invariants; do
      eval "$name() { :; }"
    done
    current_release() { echo "/fixture/old"; }
    servora_assert_no_pending_attempt() { echo CHECK_OWNER; }
    r4_controller() { exit 92; }
    r4_deploy_attempt() { exit 93; }
    r4_retain_artifact() { exit 94; }
    v5b_present() { return 0; }
    retain_release_artifact() { echo RETAIN; }
    run_predeploy_backup() { VERIFIED_BACKUP_PATH=/fixture/pre.dump; VERIFIED_PREDEPLOY_START=1700000000; }
    read_migration_state() { STATE_APPLIED_COUNT=1; STATE_MIGRATION_STATUS=PREFIX_WITH_PENDING; }
    v5b_transition() {
      if [[ "$1" == check ]]; then return 0; fi
      [[ "$1" == deploy && -z "$3" && "$6" == true && "$7" == /fixture/pre.dump && "$8" == 1700000000 ]]
      echo DEPLOY
    }
    deploy_phase
  `,'fixture',helper,parent],{encoding:'utf8'});
  assert.deepEqual(output.trim().split('\n'),['CHECK_OWNER','RETAIN','DEPLOY']);
  const rebind=readFileSync(path.join(scripts,'v5b-rebind.mjs'),'utf8');
  assert.doesNotMatch(rebind,/r4_controller|deployment-controller|seal-rebind/);
  assert.match(rebind,/sealFreshBackup/);
});

for (const cleanup of ['installed','removed','archived']) {
  test('R4 revalidates the same owner after COMPLETED health loss, policy '+cleanup,async t=>{
    const {recover,host,phases,files,props,r4,v5b}=await interruptedDeploy(t);
    if (cleanup==='archived') await recover();
    else await assert.rejects(recover('COMPLETED'),/CRASH/);
    assert.equal(phases().at(-1),'HEALTH_PASSED');
    host.running=false;
    const stop=host.stop;
    host.stop=function() {
      files.set(v5b,'[Unit]\nConditionPathExists=/run/servora-med-v5b-start\n[Service]\nRestart=no\n');
      props.DropInPaths=r4+' '+v5b;
      return stop.call(this);
    };
    if (cleanup==='removed') { files.delete(v5b); props.DropInPaths=r4; }
    await assert.rejects(recover('START_FAILED'),/POWER_LOSS/);
    assert.match(await recover(),/HEALTH_PASSED_PENDING_ACCEPTANCE/);
    assert.deepEqual(phases().slice(-3),['START_FAILED','START_INTENT','HEALTH_PASSED']);
    assert.equal(phases().filter(phase=>phase==='START_INTENT').length,2);
    assert.equal(host.calls,1);
    assert.equal(host.running,true);
  });
}

test('R4 health loss after COMPLETED cannot exceed the signed start budget',async t=>{
  const {recover,host,phases,context}=await interruptedDeploy(t);
  context.approval.maxStarts=1;
  await assert.rejects(recover('COMPLETED'),/CRASH/);
  host.running=false;
  await assert.rejects(recover(),/ATTEMPT_START_BUDGET_EXHAUSTED/);
  assert.equal(phases().filter(phase=>phase==='START_INTENT').length,1);
  assert.equal(host.running,false);
});

test('normal and R4 sealing share the same protected bytes without controller admission',async t=>{
  const fs=await import('node:fs');
  const clock=await import('../scripts/trusted-time.mjs');
  const {timeEvidenceAt}=await import('./trusted-time-fixture.mjs');
  const parent=mkdtempSync(path.join(tmpdir(),'host-evidence-'));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const scripts=path.join(stagePlatformDbAccessHost(path.join(parent,'candidate')),'ops/scripts');
  const source=readFileSync(path.join(scripts,'host-evidence.mjs'),'utf8');
  assert.doesNotMatch(source,/deployment-controller|deployment-attempt|readRootApproval/);
  const file='/var/backups/servora-med/servora-med-20261027T090000Z.dump';
  const state='/var/lib/servora-med/deploy';
  const observation='/var/lib/servora-med-backup/observation-v1.json';
  const local=p=>path.join(parent,p);
  for (const dir of [path.dirname(file),path.dirname(observation),state]) {
    mkdirSync(local(dir),{recursive:true,mode:0o700});
  }
  const at='2026-10-27T09:00:00Z';
  const now=timeEvidenceAt(Date.parse(at));
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const bytes='synthetic backup';
  const line=hash(bytes)+'  '+path.basename(file)+'\n';
  const proof={formatVersion:1,attemptId:ID,trigger:'predeploy',startedAt:at,
    artifactSha256:hash(bytes),sidecarSha256:hash(line),before:now,after:now};
  const doc={schemaVersion:2,latestAttemptId:ID,latestAttemptTime:now,latestAttemptTrigger:'predeploy',
    latestAttemptStartedAt:at,latestAttemptCompletedAt:at,latestAttemptResult:'success',
    latestVerifiedAt:at,latestVerifiedTrigger:'predeploy',latestVerifiedProof:proof};
  for (const [name,data] of [[file,bytes],[file+'.sha256',line],[observation,JSON.stringify(doc)]]) {
    writeFileSync(local(name),data,{mode:0o600});
  }
  const rootStat=info=>Object.assign(info,{uid:0,gid:0});
  const box={...fs,Buffer,createHash,randomUUID:(await import('node:crypto')).randomUUID,
    lstatSync:p=>rootStat(fs.lstatSync(local(p))),fstatSync:fd=>rootStat(fs.fstatSync(fd)),
    openSync:(p,...args)=>fs.openSync(local(p),...args),mkdirSync:(p,opts)=>mkdirSync(local(p),opts),
    readdirSync:p=>fs.readdirSync(local(p)),unlinkSync:p=>fs.unlinkSync(local(p)),
    linkSync:(a,b)=>fs.linkSync(local(a),local(b)),
    execFileSync:(cmd,args)=>{
      if (cmd==='/usr/bin/id') return '0';
      assert.equal(cmd,'/usr/bin/pg_restore');
      assert.equal(args[0],'--list');
      assert.equal(readFileSync(local(args[1]),'utf8'),bytes);
    }};
  vm.runInNewContext(source.slice(source.indexOf('const STATE_ROOT')).replace(/^export /gm,''),box);
  for (const key of ['rebind-'+ID,ID]) {
    const receipt=box.sealFreshBackup(key,'pre',file,1,clock);
    assert.equal(receipt.sha256,hash(bytes));
    assert.equal(readFileSync(local(state+'/backups/'+key+'-pre.dump'),'utf8'),bytes);
  }
  proof.sidecarSha256='0'.repeat(64);
  writeFileSync(local(observation),JSON.stringify(doc));
  assert.throws(()=>box.sealFreshBackup('rebind-'+ID,'pre',file,1,clock),/BACKUP_UNTRUSTED/);
  assert.throws(()=>box.sealFreshBackup('../escape','pre',file,1,clock),/BACKUP_UNTRUSTED/);
});
