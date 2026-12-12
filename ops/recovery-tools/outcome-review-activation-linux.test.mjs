// Disposable Linux root acceptance for outcome-review-activation. The real
// wrapper, host-operation-lock.sh, flock, root ownership and the installed
// B1-01 fence wrapper run for real. Service, database and attempt data are
// synthetic; no systemd restart or production host is claimed. Never run
// against an installed host.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import {dirname} from 'node:path';
import {BOOTSTRAP_TRANSITION_SOURCE_FILES} from './bootstrap-transition-host.mjs';
import {environmentBaseline} from '../scripts/deployment-controller.mjs';
import {FLAG_LINE, PRODUCTION_PATHS, envelope} from './outcome-review-activation.mjs';

const enabled = process.env.OUTCOME_REVIEW_ACTIVATION_CONTAINER_TEST === '1'
  && process.platform === 'linux' && process.getuid?.() === 0 && fs.existsSync('/.dockerenv');
const STATE = '/var/lib/servora-med/deploy';
const BOOT = STATE + '/bootstrap';
const LIB = '/usr/local/libexec/servora-med';
const TOOLDIR = '/usr/local/libexec/servora-med-outcome-activation';
const TOOL = TOOLDIR + '/outcome-review-activation';
const ENVFILE = '/etc/servora-med/servora-med.env';
const ENV = `NODE_ENV=production\nHEALTH_SCHEMA_VERSION=083_outcome_review\nSERVORA_RELEASE_SHA=${'c'.repeat(40)}\n`
  + 'PAST_MEETING_RECOVERY_ENABLED=true\nJOB_ASSIGNMENT_WINDOW_ENABLED=true\nLATENESS_ALERTS_ENABLED=true\nCALENDAR_ENABLED=true\nWEB_PUSH_ENABLED=true\n';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = file => fs.readFileSync(new URL('../../' + file, import.meta.url));
const run = (file, args = []) => spawnSync(file, args, {encoding: 'utf8', timeout: 30000,
  env: {PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C', LC_ALL: 'C'}});
const output = r => r.stdout + r.stderr;
const ok = r => { assert.equal(r.status, 0, output(r)); return r.stdout; };
const write = (file, bytes, mode = 0o600, directoryMode = 0o755) => {
  fs.mkdirSync(dirname(file), {recursive: true, mode: directoryMode});
  fs.writeFileSync(file, bytes); fs.chmodSync(file, mode); fs.chownSync(file, 0, 0);
};
const snapshot = () => Object.fromEntries([ENVFILE, STATE + '/profile.json',
  ...['manifest.json', 'closed.json', 'verification.json', 'release-authorization.json', 'released.json']
    .map(name => BOOT + '/' + name)].map(file => [file, sha(fs.readFileSync(file))]));

function installHost() {
  for (const file of ['/var/lib/servora-med', '/etc/servora-med', TOOLDIR]) {
    assert.equal(fs.existsSync(file), false, 'refusing existing host state: ' + file);
  }
  ok(run('/usr/sbin/groupadd', ['--system', 'servora-med']));
  if (!fs.existsSync('/usr/bin/node')) fs.copyFileSync(process.execPath, '/usr/bin/node');
  fs.chmodSync('/usr/bin/node', 0o755);
  write('/etc/machine-id', '1'.repeat(32) + '\n', 0o444);
  for (const tool of BOOTSTRAP_TRANSITION_SOURCE_FILES) write(tool.path, source(tool.source), tool.mode);
  write('/etc/systemd/system/servora-med.service', '[Service]\nExecStart=/usr/bin/node dist/index.js\n', 0o644);
  write('/etc/chrony/chrony.conf', 'server time.example.test iburst\n', 0o644);
  fs.mkdirSync(STATE, {recursive: true, mode: 0o700}); fs.chmodSync(STATE, 0o700);
  write(STATE + '/host.lock', '', 0o600);
  fs.mkdirSync('/etc/servora-med', {mode: 0o750});
  fs.chownSync('/etc/servora-med', 0, Number(ok(run('/usr/bin/getent', ['group', 'servora-med'])).split(':')[2]));
  fs.writeFileSync(ENVFILE, ENV); fs.chmodSync(ENVFILE, 0o640);
  fs.chownSync(ENVFILE, 0, fs.statSync('/etc/servora-med').gid);
  const contracts = Object.fromEntries(PRODUCTION_PATHS.contractSpecs.map(spec =>
    [spec.key, sha(fs.readFileSync(spec.realpath ? fs.realpathSync(spec.path) : spec.path))]));
  const profile = JSON.stringify({formatVersion: 2, machineId: '1'.repeat(32), fqdn: 'app.example.test',
    databaseIdentity: {clusterId: '7', databaseOid: '16384', databaseName: 'servora_med'},
    envBaselineSha256: environmentBaseline(ENV), contracts}) + '\n';
  write(STATE + '/profile.json', profile);
  const lock = fs.lstatSync(STATE + '/host.lock');
  const manifest = envelope({formatVersion: 1, kind: 'BOOTSTRAP_MANAGEMENT_MANIFEST',
    files: BOOTSTRAP_TRANSITION_SOURCE_FILES.map(tool => ({path: tool.path, mode: tool.mode,
      sha256: sha(fs.readFileSync(tool.path))})).sort((a, b) => a.path < b.path ? -1 : 1)});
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
  fs.mkdirSync(BOOT, {mode: 0o700}); fs.chmodSync(BOOT, 0o700);
  for (const [name, bytes] of Object.entries({'manifest.json': manifest, 'closed.json': closed,
    'verification.json': verification, 'release-authorization.json': authorization, 'released.json': released})) {
    write(BOOT + '/' + name, bytes);
  }
  fs.mkdirSync(TOOLDIR, {mode: 0o755});
  write(TOOL, source('ops/recovery-tools/outcome-review-activation'), 0o750);
  write(TOOL + '.mjs', source('ops/recovery-tools/outcome-review-activation.mjs'), 0o644);
}

const fenceDeploy = () => run(LIB + '/bootstrap-fence', ['deploy']);
const tool = args => run(TOOL, args);
const json = r => JSON.parse(ok(r));

test('root activation and rollback keep normal deploy and R4 aligned', {skip: !enabled}, async () => {
  installHost();
  ok(fenceDeploy());
  const original = snapshot();
  write('/usr/bin/systemctl', `#!/bin/sh
test "$1" = show || exit 2
printf 'ActiveState=inactive\nSubState=dead\nMainPID=0\nControlPID=0\nControlGroup=\nNeedDaemonReload=no\nLoadState=loaded\nJob=\nDropInPaths=/etc/systemd/system/%s.d/85-outcome-maintenance.conf\n' "$2"
`,0o755);
  const units=['servora-med','servora-med-backup-worker','servora-med-backup','servora-med-backup-manual','servora-med-postdeploy-backup'];
  const writerSet=sha(JSON.stringify({writers:units.map(n=>n+'.service'),timer:'servora-med-backup.timer'})+'\n');
  for(const name of units){
    write('/etc/systemd/system/'+name+'.service.d/85-outcome-maintenance.conf',
      source('ops/recovery-tools/85-outcome-maintenance.conf'),0o644);
  }
  const status = json(tool(['--status']));
  assert.equal(status.flag, 'ABSENT');
  assert.equal(status.envBaselineMatchesProfile, true);
  assert.equal(status.fenceAllowsNormalDeploy, true);

  // Refusals leave every byte unchanged.
  assert.match(output(tool(['--apply', 'enable'])), /OUTCOME_REVIEW_ACTIVATION_ARGUMENTS_INVALID/);
  const holder = spawn('/usr/bin/flock', [STATE + '/host.lock', '/bin/sleep', '30'], {stdio: 'ignore', detached: true});
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.match(output(tool(['--check', 'enable'])), /HOST_DEPLOYMENT_LOCK_BUSY/);
  const exited = new Promise(resolve => holder.on('exit', resolve));
  process.kill(-holder.pid, 'SIGKILL');
  await exited;
  await new Promise(resolve => setTimeout(resolve, 200));
  write(STATE + '/active.json', '{}\n');
  assert.match(output(tool(['--check', 'enable'])), /RECOVERY_ATTEMPT_PENDING/);
  fs.rmSync(STATE + '/active.json');
  fs.appendFileSync(TOOL + '.mjs', '// tampered\n');
  assert.match(output(tool(['--status'])), /OUTCOME_REVIEW_ACTIVATION_TOOL_UNTRUSTED/);
  write(TOOL + '.mjs', source('ops/recovery-tools/outcome-review-activation.mjs'), 0o644);
  assert.deepEqual(snapshot(), original);


  const record=(name,v)=>write(STATE+'/'+name+'.json',JSON.stringify(v)+'\n');
  const blocked=STATE+'/activation.block';
  const injected=['1','2'].includes(process.env.OUTCOME_CRASH_TEST);
  const cut=process.env.OUTCOME_CRASH_TEST==='2'?'sync/':'rename/';
  if(injected){
    // Only this disposable test build has a fault injector. The separate
    // unmodified run verifies the reviewed module and wrapper byte-for-byte.
    const injectedModule=source('ops/recovery-tools/outcome-review-activation.mjs').toString()+
      `\nconst realRename=fsDefault.renameSync,realSync=fsDefault.fsyncSync;
let last='';
function killAt(point){
  if(fsDefault.existsSync('/kill-point')&&fsDefault.readFileSync('/kill-point','utf8')===point)
    process.kill(process.pid,'SIGKILL');
}
const unlink=fsDefault.unlinkSync;
fsDefault.unlinkSync=file=>{
  unlink(file);
  if(file.endsWith('.block'))killAt('unlink/'+path.basename(file));
};
fsDefault.renameSync=(from,to)=>{
  const name=to.includes('/.stage-')?'stage/'+path.basename(to):to.endsWith('.json')||to.endsWith('.env')||to.endsWith('.block')?path.basename(to):'archive';
  killAt('before/'+name);
  realRename(from,to);
  last=name;
  killAt('rename/'+name);
};
fsDefault.fsyncSync=fd=>{realSync(fd);if(last){killAt('sync/'+last);last='';}};
`;
    write(TOOL+'.mjs',injectedModule,0o644);
    write(TOOL,source('ops/recovery-tools/outcome-review-activation').toString().replace(/MODULE_SHA256=\w+/,
      'MODULE_SHA256='+sha(injectedModule)),0o750);
  }
  for(const direction of ['enable','disable']){
    const pre=snapshot();
    const drain=STATE+'/outcome-writers.block';
    write(drain,JSON.stringify({kind:'OUTCOME_WRITER_DRAIN',direction,writerGeneration:sha('writer')})+'\n');
    await new Promise(resolve=>setTimeout(resolve,20));
    record('outcome-preflight',{release:'c'.repeat(40),schema:'083_outcome_review',pendingIntents:0,pendingAttempts:0,
      pendingRestores:0,extendedMetadata:false,detachedWriters:0,writerSet,profile:pre[STATE+'/profile.json'],pid:1234,startedAt:Date.now()-1000,observedAt:Date.now(),
      writerGeneration:sha('writer'),ledger:sha('ledger'),database:sha(JSON.stringify(JSON.parse(fs.readFileSync(STATE+'/profile.json')).databaseIdentity)+'\n'),localHealth:sha('local'),externalHealth:sha('public')});
    const evidenceFile=STATE+'/outcome-preflight.json';
    const evidence=JSON.parse(fs.readFileSync(evidenceFile));
    record('outcome-preflight',{...evidence,observedAt:Math.floor(fs.lstatSync(drain).ctimeMs)-1});
    assert.match(output(tool(['--check',direction])),/WRITER_BARRIER_MISMATCH/);
    record('outcome-preflight',{...evidence,pid:process.pid});
    assert.match(output(tool(['--check',direction])),/OLD_PROCESS_PRESENT/);
    record('outcome-preflight',{...evidence,detachedWriters:1});
    assert.match(output(tool(['--check',direction])),/PREFLIGHT_INVALID/);
    record('outcome-preflight',evidence);
    const svc=fs.readFileSync('/usr/bin/systemctl','utf8');
    write('/usr/bin/systemctl',svc.replace('ActiveState=inactive','ActiveState=active'),0o755);
    assert.match(output(tool(['--check',direction])),/TIMER_NOT_DRAINED/);
    write('/usr/bin/systemctl',svc.replace('ControlGroup=','ControlGroup=/live'),0o755);
    assert.match(output(tool(['--check',direction])),/WRITER_NOT_DRAINED/);
    write('/usr/bin/systemctl',svc,0o755);
    const check=json(tool(['--check',direction]));
    assert.equal(check.digest,sha(JSON.stringify(check.plan)+'\n'));
    const {nonce,deadline}=check.plan;
    const grant={operation:'apply',direction,digest:check.digest,nonce,deadline};
    const args=op=>['--'+op,direction,'--digest',grant.digest];
    record('outcome-approval',{...grant,digest:'f'.repeat(64)});
    assert.match(output(tool(args('apply'))),/APPROVAL_INVALID/);
    record('outcome-approval',{...grant,deadline:1});
    assert.match(output(tool(args('apply'))),/APPROVAL_EXPIRED/);
    record('outcome-approval',grant);
    assert.deepEqual(snapshot(),pre);
    const live=fs.readFileSync(ENVFILE);
    fs.appendFileSync(ENVFILE,'OTHER=true\n');
    assert.notEqual(tool(args('apply')).status,0);
    fs.writeFileSync(ENVFILE,live);
    let op='apply',count=0;
    const crash=point=>{
      write('/kill-point',point);
      const r=tool(args(op));
      assert.equal(r.signal,'SIGKILL',point+': '+output(r));
      fs.unlinkSync('/kill-point');
      count++;
    };
    if(injected){
      for(const n of ['stage/preflight.json','stage/plan.json','stage/grant.json','archive']) {
        crash('before/'+n);
        if(n!=='archive')crash(cut+n);
      }
      crash(cut+'archive');
      assert.match(output(tool(args('apply'))),/APPROVAL_USED/);
      op='resume';
      crash('before/activation.block');
      crash(cut+'activation.block');
      fs.unlinkSync(STATE+'/outcome-preflight.json');
      assert.equal(json(tool(['--status'])).writersBlocked,true);
      const system=fs.readFileSync('/usr/bin/systemctl');
      write('/usr/bin/systemctl',system.toString().replace('MainPID=0','MainPID=1234'),0o755);
      assert.match(output(tool(args(op))),/WRITER_NOT_DRAINED/);
      write('/usr/bin/systemctl',system,0o755);
      assert.deepEqual(snapshot(),pre);
      for(const n of ['profile.json','servora-med.env','verification.json','release-authorization.json','released.json','receipt.json']){
        crash('before/'+n);
        crash(cut+n);
        assert.ok(fs.existsSync(blocked));
        assert.notEqual(tool(['--check',direction]).status,0);
        if(n==='verification.json'){
          const candidate=fs.readFileSync(ENVFILE);
          fs.writeFileSync(ENVFILE,live);
          assert.match(output(tool(args(op))),/INVALID_PREFIX/);
          fs.writeFileSync(ENVFILE,candidate);
        }
        if(n==='profile.json'){
          fs.appendFileSync(ENVFILE,'DRIFT=true\n');
          assert.match(output(tool(args(op))),/CAS_FAILED/);
          fs.writeFileSync(ENVFILE,live);
        }
      }
    }
    const result=json(tool(args(op)));
    assert.equal(result.status,'RECEIPT_VERIFIED');
    assert.ok(fs.existsSync(blocked));
    assert.deepEqual(json(tool(args('resume'))),result);
    assert.notEqual(tool(args('finish')).status,0);
    const receiptPath=STATE+'/transitions/outcome-review-flag/'+grant.digest+'/receipt.json';
    assert.equal(sha(fs.readFileSync(receiptPath)),result.receiptSha256);
    assert.equal(fs.readFileSync(ENVFILE,'utf8'),direction==='enable'?ENV+FLAG_LINE+'\n':ENV);
    record('outcome-finish',{operation:'release-maintenance',digest:grant.digest,receiptSha256:result.receiptSha256,
      deadline:Date.now()+120000});
    op='finish';
    if(injected){
      crash(cut+'closed.json');
      crash('unlink/outcome-writers.block');
      crash('unlink/activation.block');
    }
    assert.equal(json(tool(args(op))).status,'OFFLINE_VERIFIED');
    assert.equal(fs.existsSync(blocked),false);
    assert.equal(fs.existsSync(drain),false);
    assert.equal(json(tool(args(op))).status,'OFFLINE_VERIFIED');
    assert.notEqual(tool(args('apply')).status,0);
    assert.match(output(tool(args('resume'))),/APPROVAL_USED/);
    ok(fenceDeploy());
    console.log(direction,'verified, SIGKILL points',count);
  }
  assert.deepEqual(snapshot(),original);
});
