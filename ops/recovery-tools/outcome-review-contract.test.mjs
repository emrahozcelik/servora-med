// Contract rehearsal only. No CLI, live paths, filesystem writes or service controls.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { environmentBaseline } from '../scripts/deployment-controller.mjs';
import { envelope } from './pm-recovery-activation.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const encode = value => JSON.stringify(value)+'\n';
const flag = 'JOB_OUTCOME_REVIEW_ENABLED=true\n';
const base = 'NODE_ENV=production\nHEALTH_SCHEMA_VERSION=083_outcome_review\n'
  + 'SERVORA_RELEASE_SHA='+'c'.repeat(40)+'\n'
  + 'JOB_ASSIGNMENT_WINDOW_ENABLED=true\nLATENESS_ALERTS_ENABLED=true\nPAST_MEETING_RECOVERY_ENABLED=true\n';
function image(env) {
  const profile = encode({formatVersion:2, machineId:'a'.repeat(32), fqdn:'test.invalid',
    databaseIdentity:{clusterId:'7',databaseOid:'16384',databaseName:'fixture'},
    contracts:{fixed:sha('unchanged')}, envBaselineSha256:environmentBaseline(env)});
  const verification = envelope({kind:'BOOTSTRAP_RELEASE_VERIFICATION',profileSha256:sha(profile)});
  const authorization = envelope({kind:'BOOTSTRAP_RELEASE_AUTHORIZATION',profileSha256:sha(profile),
    verificationSha256:sha(verification)});
  const released = envelope({kind:'BOOTSTRAP_FENCE_RELEASED',verificationSha256:sha(verification),
    authorizationSha256:sha(authorization)});
  return {env,profile,verification,authorization,released};
}
const hashes = files => Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,sha(bytes)]));
function check(files,direction,context) {
  assert.ok(['enable','disable'].includes(direction));
  assert.deepEqual(files,image(direction==='enable'?base:base+flag));
  const next = image(direction==='enable'?base+flag:base);
  return {next,digest:sha(encode({context,direction,before:hashes(files),after:hashes(next)}))};
}
function fixture() {
  const used=new Set();
  const context={ticket:randomUUID(),release:sha('release'),wrapper:sha('wrapper'),module:sha('module'),
    writer:randomUUID(),deadline:2000,mode:0o640,lock:sha('fixture-lock')};
  function consume(files,direction,approval,now,barrier) {
    assert.equal(barrier,true);
    assert.ok(now<context.deadline && !used.has(context.ticket));
    const plan=check(files,direction,context);
    assert.equal(plan.digest,approval);
    used.add(context.ticket);
    return plan.next;
  }
  return {consume,context};
}
test('R4 contract binds the writer, full plan, one-use ticket and both directions',()=>{
  const original=image(base);
  const {consume,context}=fixture();
  const {digest}=check(original,'enable',context);
  assert.throws(()=>consume(original,'enable',digest,1000,false));
  assert.throws(()=>consume(original,'enable',digest,2000,true));
  assert.throws(()=>consume(original,'enable',sha(original.profile),1000,true));
  assert.throws(()=>consume(original,'enable',check(original,'enable',{...context,writer:randomUUID()}).digest,1000,true));
  for(const name of Object.keys(original)) {
    assert.throws(()=>consume({...original,[name]:original[name]+' '},'enable',digest,1000,true));
  }
  const enabled=consume(original,'enable',digest,1000,true);
  assert.equal(enabled.env,base+flag);
  assert.throws(()=>consume(original,'enable',digest,1000,true));
  const inverse=fixture();
  const back=check(enabled,'disable',inverse.context);
  assert.throws(()=>inverse.consume(enabled,'disable',digest,1000,true));
  assert.deepEqual(inverse.consume(enabled,'disable',back.digest,1000,true),original);
});
test('publishing the final fence alone cannot release the maintenance barrier',()=>{
  const canResume = ({published,synced,receipt,verified,owner}) => published && synced && receipt && verified && owner;
  const complete={published:true,synced:true,receipt:true,verified:true,owner:true};
  for(const stage of Object.keys(complete)) assert.equal(canResume({...complete,[stage]:false}),false);
  assert.equal(canResume(complete),true);
});
