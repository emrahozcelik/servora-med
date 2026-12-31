import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, statSync, writeFileSync, unlinkSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { fixture, old, next, id, start } from './v5b-rebind-fixture.mjs';
import { digest, verifyReleaseDefinition } from '../recovery-tools/v5b-rebind.mjs';

const v12 = '089_callback_source_evidence', v13 = '090_eng_visit_ledger';
const v2 = {profileName:'servora-eng-guard-profile', profileVersion:2,
  activeAclDigest:'afc588d7dddaa87e4d609d8ed01a5940b634cf969a95ee1f721e171cc099c84b',
  fencedAclDigest:'dc8f60ebe61e77a195b0c148d1374fdfc8e2a0252a3ccc532f87249e54d7081b'};
const v3 = {profileName:v2.profileName, profileVersion:3,
  activeAclDigest:'621741e1f08f4fad4fa57ed5b34a539740aea7931de05115a2f11499c96a3b3d',
  fencedAclDigest:'35ae7f14d35e9f8033fdf9b11d729445610492ce989c2a646ece34c4e29171f3'};

test('the installed V13 contract pins both digests and cannot borrow a V12 definition',()=>{
  const v13Marker='servora-platform-db-access-v13\n', v12Marker='servora-platform-db-access-v12\n';
  assert.deepEqual(verifyReleaseDefinition(v12Marker,v12,JSON.stringify(v2)),v2);
  assert.deepEqual(verifyReleaseDefinition(v13Marker,v13,JSON.stringify(v3)),v3);
  for (const [marker,head,definition] of [
    [v13Marker,v12,v3], [v12Marker,v13,v3], [v12Marker,v12,v3], [v13Marker,v13,v2],
    [v13Marker,v13,{...v3,activeAclDigest:v2.activeAclDigest}],
    [v13Marker,v13,{...v3,fencedAclDigest:v2.fencedAclDigest}],
  ]) assert.throws(()=>verifyReleaseDefinition(marker,head,JSON.stringify(definition)),/INCOMPLETE/);
  assert.throws(()=>verifyReleaseDefinition(v13Marker,v13,'{"profileVersion":2,'+JSON.stringify(v3).slice(1)),/INCOMPLETE/);
});

test('V13 rebind rejects stale predecessor proof before the journal, backup or stop', t=>{
  const {host,run,read,recovery}=fixture(t,true);
  const original=host.release;
  host.release=sha=>({...original(sha),definition:sha===next?v3:v2,versions:sha===next?[v12,v13]:[v12]});
  host.versions=[v12];
  const before={...host.profile,profileVersion:2,activeAclDigest:v2.activeAclDigest,ledgerHead:v12,ledgerDigest:digest([v12])};
  host.running=true;
  for (const change of [{ledgerHead:'088_eng_declaration_guard'}, {ledgerDigest:digest([v13])},
    {profileVersion:1}, {activeAclDigest:v3.activeAclDigest}]) {
    host.profile={...before,...change};
    assert.throws(()=>run(start),/INCOMPLETE/);
    assert.throws(read,/ENOENT/);
    assert.equal(host.running,true);
  }
  host.profile=before;
  assert.throws(()=>run(start),/V13_ADMIN_HANDOFF_REQUIRED/);
  assert.equal(read().stage,'PENDING_WRITTEN');
  assert.equal(host.running,false);
  assert.equal(host.profile.status,'pending');
  assert.equal(host.profile.ledgerHead,v12);
  assert.throws(()=>run(recovery()),/V13_ADMIN_HANDOFF_REQUIRED/);
  assert.equal(host.calls,0);
  host.versions=[v12,v13];
  assert.throws(()=>run(recovery(true)),/FORWARD/);
  const verify=host.verify;
  host.verify=()=>{throw Error('UNVERIFIED_ACL');};
  assert.throws(()=>run(recovery()),/UNVERIFIED_ACL/);
  assert.equal(host.running,false);
  assert.equal(host.profile.status,'pending');
  host.verify=verify;
  run(recovery());
  assert.equal(host.profile.profileVersion,3);
  assert.equal(host.profile.ledgerHead,v13);
  assert.equal(host.profile.ledgerDigest,digest([v12,v13]));
  assert.equal(host.profile.activeAclDigest,v3.activeAclDigest);
  assert.equal(host.profile.status,'active');
});

for (const stage of ['STARTED','PENDING_WRITTEN','MIGRATED','REBIND_VERIFIED','PROFILE_ACTIVATED',
  'SCHEMA_CHECK_PASSED','POINTER_SWITCHED','COMPLETED']) {
  test('restart after '+stage+' revalidates and completes the original operation', t => {
    const {host,run,file,read,recovery}=fixture(t);
    assert.throws(()=>run(start,stage),/CRASH/);
    assert.equal(statSync(file).mode & 0o777,0o600);
    assert.equal(read().stage,stage);
    assert.equal(host.running,stage==='COMPLETED');
    assert.throws(()=>run(start),/INCOMPLETE/);
    assert.throws(()=>run({...recovery(), invocationId:id}),/INCOMPLETE/);
    assert.throws(()=>run({...recovery(), sha:old}),/INCOMPLETE/);
    run(recovery());
    assert.equal(host.link,next); assert.equal(host.running,true);
    assert.equal(host.restored,true); assert.equal(host.calls,1);
    assert.throws(read,/ENOENT/);
    assert.equal(readdirSync(host.dir).length,1);
  });
}
test('schema failure never restarts OLD and permits explicit zero-delta rollback',t=>{
  const {host,run,read,recovery}=fixture(t);
  host.failSchema=true;
  assert.throws(()=>run(start),/SCHEMA/);
  assert.equal(read().stage,'PROFILE_ACTIVATED');
  assert.equal(host.link,old); assert.equal(host.profile.releaseSha,next);
  assert.throws(()=>run({...start, action:'post-rollback', old}),/INCOMPLETE/);
  host.failSchema=false;
  run(recovery(true));
  assert.equal(host.profile.releaseSha,old); assert.equal(host.env,old);
  assert.equal(host.running,true);
});
test('advanced history blocks rollback even when interrupted before MIGRATED',t=>{
  const {host,run,recovery}=fixture(t,true);
  assert.throws(()=>run(start,'PENDING_WRITTEN'),/CRASH/);
  host.versions=host.release(next).versions;
  assert.throws(()=>run(recovery(true)),/FORWARD/);
  assert.equal(host.running,false);
  run(recovery());
  assert.equal(host.profile.ledgerHead,'002_next');
});
test('stuck service, live session, link, environment, database and profile conflicts stop recovery',t=>{
  const {host,run,recovery,read,file}=fixture(t);
  assert.throws(()=>run(start,'SCHEMA_CHECK_PASSED'),/CRASH/);
  for (const [key,value] of Object.entries({ stuck:true,session:true,link:'c'.repeat(40),env:old,
    profile:{...host.profile,databaseIdentity:'9:9'},versions:[] })) {
    const prev=host[key]; host[key]=value;
    assert.throws(()=>run(recovery())); assert.equal(host.running,false); host[key]=prev;
  }
  const args=recovery();
  writeFileSync(file,JSON.stringify({...read(),preMigrationLedgerDigest:null}));
  assert.throws(()=>run(args));
  writeFileSync(file,'{');
  assert.throws(()=>run(args)); assert.equal(host.running,false);
});
test('health failure stops the API and preserves the transaction',t=>{
  const {host,run,read,recovery}=fixture(t);
  host.failHealth=true;
  assert.throws(()=>run(start),/HEALTH/);
  assert.equal(host.running,false); assert.equal(read().stage,'POINTER_SWITCHED');
  host.failHealth=false; run(recovery(true)); assert.equal(host.link,old);
});
test('R4 requires the bound attempt, exact target and a successful health checkpoint',t=>{
  const {host,run,read}=fixture(t,true);
  run({...start,action:'r4-begin',attempt:id});
  assert.equal(read().stage,'PENDING_WRITTEN');
  const forward={...start,action:'r4-verify',attempt:id};
  assert.throws(()=>run(forward));
  host.versions=host.release(next).versions;
  assert.throws(()=>run({...forward,attempt:'invalid'}));
  run(forward);
  assert.equal(host.running,false); assert.equal(host.link,old);
  assert.throws(()=>run({...forward,action:'r4-complete'}));
  host.link=next;
  run({...forward,action:'r4-complete'});
  assert.throws(read,/ENOENT/);
});

for (const stage of ['PREPARING','PROFILE_ACTIVATED','SCHEMA_CHECK_PASSED','API_LAUNCHED','COMPLETED']) {
  test('new process resumes after SIGKILL at '+stage,t=>{
    const {host,read}=fixture(t);
    const child = fileURLToPath(new URL('./v5b-rebind-fixture.mjs',import.meta.url));
    const killed=spawnSync(process.execPath,[child,host.dir,'begin',stage]);
    assert.equal(killed.signal,'SIGKILL');
    const tx=read();
    assert.equal(tx.stage,stage==='API_LAUNCHED'?'POINTER_SWITCHED':stage);
    if (stage==='COMPLETED') {
      const path=join(host.dir,'observations.json');
      const state=JSON.parse(readFileSync(path,'utf8'));
      // A reboot loses the API, timer states and volatile /run permissions.
      writeFileSync(path,JSON.stringify({...state,running:false,restored:false}));
    }
    const resumed=spawnSync(process.execPath,[child,host.dir,'recover']);
    assert.equal(resumed.status,0,resumed.stderr.toString());
    const final=JSON.parse(readFileSync(join(host.dir,'observations.json'),'utf8'));
    assert.equal(final.profile.invocationId,tx.invocationId);
    assert.equal(final.link,next);
    assert.equal(final.running,true);
    assert.throws(read,/ENOENT/);
  });
}

test('missing or writable transaction cannot authorize a restart',t=>{
  const {run,host,recovery,file}=fixture(t);
  assert.throws(()=>run(start,'STARTED'),/CRASH/);
  const args=recovery();
  chmodSync(file,0o660);
  assert.throws(()=>run(args));
  unlinkSync(file);
  assert.throws(()=>run(args));
  assert.equal(host.running,false);
});

test('post-activation rollback checks delta, active identity and old release before deciding',t=>{
  const {run,host}=fixture(t);
  run(start);
  const back={...start,action:'post-rollback',old,delta:0};
  assert.throws(()=>run({...back,delta:1}));
  host.link=old;
  assert.throws(()=>run(back));
  host.link=next;
  run(back);
  assert.equal(host.link,old);
  assert.equal(host.profile.releaseSha,old);
  assert.equal(host.calls,1);
  assert.equal(run(back),'ROLLBACK=NOT_REQUIRED');
});

test('active write before checkpoint is recognized without a second migration',t=>{
  const {host,run,recovery,read}=fixture(t);
  const write=host.write;
  host.write=function(record) {
    write.call(this,record);
    if (record.status==='active') throw Error('POWER_LOSS');
  };
  assert.throws(()=>run(start),/POWER_LOSS/);
  assert.equal(read().stage,'REBIND_VERIFIED');
  assert.equal(host.profile.status,'active');
  host.write=write;
  run(recovery());
  assert.equal(host.calls,1);
  assert.equal(host.running,true);
});

test('an admitted R4 attempt can take over only an exact, advanced, matching transition',t=>{
  const {host,run,read,recovery}=fixture(t,true);
  assert.throws(()=>run(start,'MIGRATED'),/CRASH/);
  const resume=recovery();
  const forward={...start,action:'r4-verify',attempt:id,old,
    preDigest:read().preMigrationLedgerDigest,databaseIdentity:host.profile.databaseIdentity};
  for (const change of [{old:next},{preDigest:'d'.repeat(64)},{databaseIdentity:'1:1'},{artifact:'e'.repeat(64)}]) {
    assert.throws(()=>run({...forward,...change}),/INCOMPLETE/);
    assert.equal(read().attempt,null);
  }
  run(forward);
  assert.equal(read().attempt,id);
  assert.throws(()=>run(resume),/INCOMPLETE/);
  assert.equal(host.calls,1);
  host.link=next;
  run({...forward,action:'r4-complete'});
  assert.throws(read,/ENOENT/);
  for (const change of [{attempt:'22222222-2222-4222-8222-222222222222'},{preDigest:'d'.repeat(64)}]) {
    assert.throws(()=>run({...forward,action:'r4-rearm',...change}),/INCOMPLETE/);
    assert.throws(read,/ENOENT/);
  }
});

test('unapproved migrations and changed business invariants cannot activate a profile',t=>{
  const {host,run,read}=fixture(t,true);
  assert.throws(()=>run({...start,allow:false}),/INCOMPLETE/);
  assert.throws(read,/ENOENT/);
  const snapshot=host.snapshot;
  host.snapshot=function() {
    const result=snapshot.call(this);
    if (this.calls) result.counts[1]++;
    return result;
  };
  assert.throws(()=>run(start),/INCOMPLETE/);
  assert.equal(host.running,false);
  assert.equal(host.profile.status,'pending');
});

test('missing rollback release, artifact drift and pending invocation drift fail closed',t=>{
  const {host,run,recovery}=fixture(t);
  assert.throws(()=>run(start,'PENDING_WRITTEN'),/CRASH/);
  const rollback=recovery(true);
  const release=host.release;
  host.release=sha=>sha===old?null:release(sha);
  assert.throws(()=>run(rollback));
  host.release=()=>({...release(next),artifact:'b'.repeat(64)});
  assert.throws(()=>run(rollback));
  host.release=release;
  host.profile.invocationId=id;
  assert.throws(()=>run(rollback));
  assert.equal(host.running,false);
});

test('R4 abort binds OLD only for the admitted attempt and exact original ledger',t=>{
  const {host,run,read,recovery}=fixture(t,true);
  run({...start,action:'r4-begin',attempt:id});
  const abort={...start,action:'r4-abort',attempt:id,old,
    databaseIdentity:host.profile.databaseIdentity,preDigest:read().preMigrationLedgerDigest};
  assert.throws(()=>run(recovery(true)));
  for (const drift of [{old:next},{preDigest:'0'.repeat(64)},{attempt:read().invocationId},
    {databaseIdentity:'1:1'},{artifact:'e'.repeat(64)}]) assert.throws(()=>run({...abort,...drift}));
  host.versions=host.release(next).versions;
  assert.throws(()=>run(abort),/FORWARD/);
  host.versions=host.release(old).versions;
  assert.throws(()=>run(abort,'REBIND_VERIFIED'),/CRASH/);
  run(abort);
  assert.equal(host.profile.releaseSha,old);
  assert.equal(host.profile.status,'active');
  assert.equal(read().stage,'SCHEMA_CHECK_PASSED');
  assert.equal(host.calls,0);
  assert.equal(host.running,false);
  assert.throws(()=>run({...abort,action:'r4-complete'}));
  run({...abort,action:'r4-abort-issue'});
  run({...abort,action:'r4-abort-complete'});
  assert.throws(read,/ENOENT/);
});

test('preparation survives partial stops and preserves the initial restart inventory',t=>{
  const {host,run,read,recovery}=fixture(t);
  host.units.push('servora-med-backup.timer');
  host.restart=[host.units[1]];
  const stop=host.stop;
  host.stop=function(){ this.restart=[]; throw Error('STOP_FAILED'); };
  assert.throws(()=>run(start),/STOP_FAILED/);
  assert.equal(read().stage,'PREPARING');
  assert.deepEqual(read().restart,[host.units[1]]);
  host.stop=stop;
  host.session=true;
  assert.throws(()=>run(recovery()),/BUSY/);
  assert.equal(read().stage,'PREPARING');
  host.session=false;
  run(recovery(true));
  assert.equal(host.calls,0);
  assert.equal(host.link,old);
  assert.equal(host.running,true);
});

test('cleanup failure retains COMPLETED and retries only cleanup',t=>{
  const {host,run,read,recovery}=fixture(t);
  host.cleanup=()=>{throw Error('RELOAD_FAILED');};
  assert.throws(()=>run(start),/RELOAD_FAILED/);
  assert.equal(read().stage,'COMPLETED');
  const args=recovery();
  for (const key of ['launch','restore','stop','migrate','point']) host[key]=()=>assert.fail(key);
  host.cleanup=()=>{assert.equal(read().stage,'COMPLETED');};
  run(args);
  assert.throws(read,/ENOENT/);
});

for (const abort of [false,true]) {
  test('R4 cleanup retry after '+(abort?'abort':'forward recovery')+' preserves the healthy start',t=>{
    const {host,run,read}=fixture(t,true);
    const begin={...start,action:'r4-begin',attempt:id};
    if (abort) assert.throws(()=>run(begin,'PREPARING'),/CRASH/);
    else {
      run(begin);
      host.versions=host.release(next).versions;
    }
    const bound={...start,attempt:id,old,databaseIdentity:host.profile.databaseIdentity,
      preDigest:read().preMigrationLedgerDigest};
    run({...bound,action:abort?'r4-abort':'r4-verify'});
    if (abort) run({...bound,action:'r4-abort-issue'});
    host.link=abort?old:next;
    host.running=true;
    const finish={...bound,action:abort?'r4-abort-complete':'r4-complete'};
    host.cleanup=()=>{throw Error('RELOAD_FAILED');};
    assert.throws(()=>run(finish),/RELOAD_FAILED/);
    assert.equal(read().stage,'COMPLETED');
    assert.equal(host.running,true);
    host.restore=()=>assert.fail('duplicate restart');
    host.cleanup=()=>{};
    run(finish);
    assert.throws(read,/ENOENT/);
    assert.equal(host.running,true);
  });
}

function abortFixture(t) {
  const {host,run,read}=fixture(t,true);
  host.units.push('servora-med-backup-worker.service');
  host.restart=[host.units[1]];
  run({...start,action:'r4-begin',attempt:id});
  const abort=action=>run({...start,action:'r4-abort'+action,attempt:id,old,
    databaseIdentity:host.profile.databaseIdentity,preDigest:read().preMigrationLedgerDigest});
  abort('');
  return {host,abort,read};
}

test('ABORT_INTENT can resume before issue but never grants two starts',t=>{
  const {abort}=abortFixture(t);
  assert.equal(abort('-state'),'reserved');
  abort('');
  abort('-issue');
  assert.equal(abort('-state'),'issued');
  assert.throws(()=>abort('-issue'));
  assert.throws(()=>abort(''));
});

test('R4 worker restore failure preserves OLD API and retries only auxiliary starts',t=>{
  const {host,abort,read}=abortFixture(t);
  abort('-issue');
  host.running=true;
  host.restore=()=>{throw Error('WORKER_FAILED');};
  assert.throws(()=>abort('-complete'),/WORKER_FAILED/);
  assert.equal(host.running,true);
  assert.equal(read().stage,'POINTER_SWITCHED');
  host.restore=(_,restart)=>assert.deepEqual(restart,['servora-med-backup-worker.service']);
  abort('-complete');
  assert.equal(host.running,true);
  assert.throws(read,/ENOENT/);
});

test('V5b and R4 start gates are independent across reboot and permit windows',async()=>{
  const {unitPolicy}=await import('../recovery-tools/v5b-rebind.mjs');
  const base=readFileSync(new URL('../systemd/servora-med.service',import.meta.url),'utf8');
  const policy=unitPolicy('servora-med.service');
  const aux=unitPolicy('servora-med-backup.timer');
  assert.match(policy,/^ConditionPathExists=\/run\/servora-med-v5b-start$/m);
  assert.match(aux,/^ConditionPathExists=\/run\/servora-med-v5b-aux$/m);
  const conditions=[...(base+'\n'+policy).matchAll(/^ConditionPathExists=(.*)$/gm)].map(m=>m[1]);
  for (const blocked of [false,true]) for (const r4 of [false,true]) for (const v5b of [false,true]) {
    const files=new Set([blocked && '/var/lib/servora-med/deploy/activation.block',
      r4 && '/run/servora-med-recovery/start.permit',v5b && '/run/servora-med-v5b-start']);
    const passes=c=>c.startsWith('!')?!files.has(c.slice(1)):files.has(c);
    const trigger=conditions.filter(c=>c.startsWith('|')).some(c=>passes(c.slice(1)));
    assert.equal(trigger && conditions.filter(c=>!c.startsWith('|')).every(passes),v5b && (!blocked || r4));
  }
});

test('normal migration retains sealed predeploy evidence before the first stop',t=>{
  const {host,run,read}=fixture(t,true);
  host.seal=()=>{throw Error('SEAL_FAILED');};
  host.stop=()=>assert.fail('stopped before sealing');
  assert.throws(()=>run(start),/SEAL_FAILED/);
  assert.throws(read,/ENOENT/);
});

test('reboot after COMPLETED cannot retire a dead or unverified API',t=>{
  const {host,run,read,recovery}=fixture(t);
  host.units.push('servora-med-backup.timer');
  host.restart=[host.units[1]];
  assert.throws(()=>run(start,'COMPLETED'),/CRASH/);
  const args=recovery();
  host.running=false;
  host.restored=false;
  host.session=true;
  assert.throws(()=>run(args),/BUSY/);
  host.session=false;
  host.failHealth=true;
  assert.throws(()=>run(args),/HEALTH/);
  assert.equal(read().stage,'COMPLETED');
  host.failHealth=false;
  run(args);
  assert.equal(host.running,true);
  assert.equal(host.restored,true);
  assert.equal(host.calls,1);
  assert.throws(read,/ENOENT/);
});

test('COMPLETED rechecks live health before cleanup even when the process is active',t=>{
  const {host,run,read,recovery}=fixture(t);
  assert.throws(()=>run(start,'COMPLETED'),/CRASH/);
  host.failHealth=true;
  assert.throws(()=>run(recovery()),/HEALTH/);
  assert.equal(read().stage,'COMPLETED');
});

test('live API before COMPLETED requires health and restores missing workers without relaunch',t=>{
  const {run,host,read,recovery}=fixture(t);
  host.units.push('servora-med-backup-worker.service');
  host.restart=host.units.slice(1);
  assert.throws(()=>run(start,'POINTER_SWITCHED'),/CRASH/);
  host.launch(next);
  host.launch=host.stop=()=>assert.fail('unexpected restart');
  host.failHealth=true;
  assert.throws(()=>run(recovery()),/HEALTH/);
  assert.equal(read().stage,'POINTER_SWITCHED');
  assert.equal(host.restored,undefined);
  host.failHealth=false;
  run(recovery());
  assert.equal(host.restored,true);
  assert.throws(read,/ENOENT/);
});

test('live API before COMPLETED permits explicit rollback only before ledger advance',t=>{
  for (const advanced of [false,true]) {
    const {run,host,read,recovery}=fixture(t,advanced);
    assert.throws(()=>run(start,'POINTER_SWITCHED'),/CRASH/);
    host.launch(next);
    if (advanced) {
      assert.throws(()=>run(recovery(true)),/FORWARD_RECOVERY_REQUIRED/);
      assert.equal(host.link,next);
      assert.equal(host.running,true);
    } else {
      assert.throws(()=>run(recovery(true),'POINTER_SWITCHED'),/CRASH/);
      host.launch(old);
      host.launch=()=>assert.fail('duplicate OLD launch');
      run(recovery(true));
      assert.equal(host.link,old);
      assert.throws(read,/ENOENT/);
    }
  }
});

test('same SHA redeploy restarts the verified release and supports post-smoke rollback',t=>{
  const {run,host,read}=fixture(t);
  const retry={...start,sha:old,allow:false};
  host.running=true;
  const result=run(retry);
  assert.equal(result.oldReleaseSha,old);
  assert.equal(result.candidateReleaseSha,old);
  assert.equal(result.migrationsApplied,0);
  assert.equal(host.calls,1);
  assert.equal(host.running,true);
  assert.notEqual(host.profile.invocationId,id);
  assert.equal(host.profile.invocationId,result.invocationId);
  assert.equal(run({...retry,action:'post-rollback',old,delta:0}),'ROLLBACK=NOT_REQUIRED');
  assert.throws(()=>run({...retry,action:'post-rollback',old,delta:1}),/INCOMPLETE/);
  assert.throws(read,/ENOENT/);
});

test('same SHA recovery binds the exact invocation and does not replay migrations',t=>{
  for (const rollback of [false,true]) {
    const {run,host,read,recovery}=fixture(t);
    assert.throws(()=>run({...start,sha:old},'PROFILE_ACTIVATED'),/CRASH/);
    const request={...recovery(rollback),sha:old};
    assert.throws(()=>run({...request,invocationId:id}),/INCOMPLETE/);
    run(request);
    assert.equal(host.calls,1);
    assert.equal(host.link,old);
    assert.equal(host.running,true);
    assert.throws(read,/ENOENT/);
  }
});

test('same SHA cannot change artifacts, claim R4 or bypass ledger checks',t=>{
  const {run,read,host}=fixture(t);
  const retry={...start,sha:old};
  assert.throws(()=>run({...retry,artifact:'d'.repeat(64)}),/INCOMPLETE/);
  assert.throws(()=>run({...retry,action:'r4-begin',attempt:id}),/INCOMPLETE/);
  assert.throws(read,/ENOENT/);
  host.versions=['001_other'];
  assert.throws(()=>run(retry),/INCOMPLETE/);
  assert.equal(host.calls,0);
  assert.equal(host.running,false);
});

function afterCustomerWrite(t,advanced=false) {
  const f=fixture(t,advanced);
  const {host,run}=f;
  assert.throws(()=>run(start,'POINTER_SWITCHED'),/CRASH/);
  host.launch(next);
  host.customers=5;
  return f;
}

test('live writes allow reboot resume with the exact committed ledger and no migration replay',t=>{
  for (const advanced of [false,true]) {
    const {host,run,read,recovery}=afterCustomerWrite(t,advanced);
    host.running=false;
    const tx=run(recovery());
    assert.equal(tx.counts[3],4);
    assert.equal(tx.migrationsApplied,Number(advanced));
    assert.equal(host.customers,5);
    assert.equal(host.calls,1);
    assert.equal(host.link,next);
    assert.equal(host.running,true);
    assert.throws(read,/ENOENT/);
  }
});

test('live writes allow zero-delta rollback and preserve a separate stopped-writer baseline across crashes',t=>{
  const {host,run,read,recovery}=afterCustomerWrite(t);
  const back=recovery(true);
  assert.throws(()=>run(back,'STARTED'),/CRASH/);
  assert.equal(read().counts[3],4);
  assert.equal(read().rollbackCounts[3],5);
  assert.equal(host.running,false);
  host.customers=6;
  assert.throws(()=>run(back),/INCOMPLETE/);
  assert.equal(read().stage,'STARTED');
  host.customers=5;
  run(back);
  assert.equal(host.link,old);
  assert.equal(host.profile.releaseSha,old);
  assert.equal(host.running,true);
  assert.equal(host.calls,1);
  assert.throws(read,/ENOENT/);
});

test('live writes never authorize DB, ledger or counter format drift on reboot',t=>{
  const {host,run,read,recovery}=afterCustomerWrite(t,true);
  host.running=false;
  const snapshot=host.snapshot.bind(host);
  for (const change of [{databaseIdentity:'123:999'},{versions:['001_first']},{counts:[5]}]) {
    host.snapshot=()=>({...snapshot(),...change});
    assert.throws(()=>run(recovery()),/INCOMPLETE/);
    assert.equal(host.running,false);
    assert.equal(read().stage,'POINTER_SWITCHED');
  }
  host.snapshot=snapshot;
  assert.throws(()=>run(recovery(true)),/FORWARD_RECOVERY_REQUIRED/);
  run(recovery());
  assert.equal(host.running,true);
});

test('live writes survive SIGKILL after launch and a new recovery process',t=>{
  for (const rollback of [false,true]) {
    const {host,read}=fixture(t);
    const child=fileURLToPath(new URL('./v5b-rebind-fixture.mjs',import.meta.url));
    const killed=spawnSync(process.execPath,[child,host.dir,'begin','API_LAUNCHED']);
    assert.equal(killed.signal,'SIGKILL');
    const path=join(host.dir,'observations.json');
    const state=JSON.parse(readFileSync(path,'utf8'));
    assert.equal(state.running,true);
    assert.equal(read().counts[3],4);
    // One customer committed while the API was available. Only resume
    // simulates a reboot. Rollback must stop the still-running process.
    writeFileSync(path,JSON.stringify({...state,customers:5,running:rollback}));
    const result=spawnSync(process.execPath,[child,host.dir,'recover',rollback?'rollback':'resume']);
    assert.equal(result.status,0,result.stderr.toString());
    const final=JSON.parse(readFileSync(path,'utf8'));
    assert.equal(final.link,rollback?old:next);
    assert.equal(final.customers,5);
    assert.equal(final.running,true);
    assert.throws(read,/ENOENT/);
  }
});

test('upgrade binds v2 to pending and active records across a crash', t => {
  const {host,run,recovery} = fixture(t,true);
  const release = host.release.bind(host);
  const definition = {profileVersion:2,activeAclDigest:'2'.repeat(64)};
  host.release = sha => sha === next ? {...release(sha),definition} : release(sha);
  assert.throws(()=>run(start,'PENDING_WRITTEN'),/CRASH/);
  assert.equal(host.profile.profileVersion,2);
  assert.equal(host.profile.status,'pending');
  run(recovery(false));
  assert.equal(host.profile.status,'active');
  assert.equal(host.profile.activeAclDigest,definition.activeAclDigest);
});
