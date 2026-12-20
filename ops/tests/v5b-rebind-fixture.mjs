import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rebind, journal, digest } from '../recovery-tools/v5b-rebind.mjs';

export const old = 'a'.repeat(40), next = 'b'.repeat(40);
export const id = '11111111-1111-4111-8111-111111111111';
const target = '123:456', artifact = '1'.repeat(64);
const before = ['001_first'];
export const start = { action: 'deploy', sha: next, artifact, fqdn: 'fixture.invalid', allow: true };
export function fixture(t, delta = false, existing) {
  const dir = existing ?? mkdtempSync(join(tmpdir(), 'rebind-'));
  t?.after(() => rmSync(dir,{recursive:true,force:true}));
  const host = {
    dir, link: old, env: old, versions: before, units: ['servora-med.service'], running: false,
    profile: { profileVersion:1, releaseSha:old, status:'active', artifactSha256:artifact, invocationId:id,
      databaseIdentity:target, ledgerDigest:digest(before), ledgerHead:before.at(-1),
      hostProfileDigest:artifact, activeAclDigest:artifact },
    release(sha) {
      return { artifact, definition:{profileVersion:1,activeAclDigest:artifact}, versions: sha === next && delta ? [...before,'002_next'] : before };
    },
    inspect() { return { link:this.link, env:this.env, profile:this.profile }; },
    snapshot() {
      if (this.session || this.running) throw Error('BUSY');
      return { databaseIdentity:target, versions:this.versions, counts:[1,2,3,this.customers ?? 4,5,6,7] };
    },
    seal() { return {sha256:digest('sealed-predeploy'),completedAtUTC:'2026-10-12T08:55:00.000Z'}; },
    inventory() { return {units:this.units,restart:this.restart ?? []}; },
    stop() { this.running=false; return this.units; },
    idle() { if (this.running || this.stuck) throw Error('BUSY'); },
    write(record) { this.profile=record; },
    migrate() { this.versions=this.release(next).versions; this.calls++; }, calls:0,
    verify(sha, invocation) {
      assert.equal(this.profile.invocationId,invocation);
      assert.equal(this.profile.releaseSha,sha);
      assert.equal(this.profile.status,'pending');
    },
    align(sha) { this.env=sha; },
    schema(sha) {
      assert.equal(this.profile.status,'active');
      assert.equal(this.env,sha);
      if (this.failSchema) throw Error('SCHEMA');
    },
    point(sha) { this.link=sha; },
    active() { return this.running; },
    restoredUnits(restart) { return !restart.length || this.restored; },
    health(sha) {
      assert.equal(this.link,sha);
      if (!this.running || this.failHealth) throw Error('HEALTH');
    },
    launch(sha) {
      assert.equal(this.env,sha); assert.equal(this.link,sha);
      this.running=true;
      if (this.failHealth) throw Error('HEALTH');
    },
    restore() { this.restored=true; },
    preflight() {},
    cleanup() {},
  };
  const file = join(dir,'v5b-rebind-transaction.json');
  const run = (args, crash) => rebind(host, journal(dir, process.getuid()), args, stage => {
    if (stage === crash) throw Error('CRASH');
  });
  const read = () => JSON.parse(readFileSync(file,'utf8'));
  const recovery = (rollback=false) => ({ action: rollback?'rollback':'resume', sha:rollback?old:next,
    invocationId: read().invocationId });
  return { host,run,file,read,recovery };
}


// A killed child cannot return a live object to its successor.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [dir,phase,stage] = process.argv.slice(2);
  const {host,recovery} = fixture(null,false,dir);
  const observations = join(dir,'observations.json');
  if (phase === 'recover') Object.assign(host,JSON.parse(readFileSync(observations,'utf8')));
  // PG14b invokes this fixture with a disposable runtime login. Never
  // persist a connection string in the host observations or journal.
  if (process.env.PG14B_SNAPSHOT === '1') {
    const db = fileURLToPath(new URL('../../server/dist/db/',import.meta.url));
    const measure = () => JSON.parse(execFileSync(process.execPath,
      [join(db,'platform-access-cli.js'),'rebind-snapshot'],{encoding:'utf8'}));
    const initial = measure();
    if (phase === 'begin') {
      host.profile = JSON.parse(readFileSync(join(dir,'old.json'),'utf8'));
      host.versions = initial.versions;
    }
    host.release = () => ({artifact,versions:host.versions,definition:host.profile});
    host.snapshot = () => ({...measure(),counts:[1,2,3,4,5,6,7]});
  }
  if (phase === 'begin' && stage === 'API_LAUNCHED') {
    const launch = host.launch.bind(host);
    host.launch = (...args) => {
      launch(...args);
      writeFileSync(observations,JSON.stringify(host));
      process.kill(process.pid,'SIGKILL');
    };
  }
  rebind(host,journal(dir,process.getuid()),phase === 'recover' ? recovery(stage === 'rollback') : start, current=>{
    if (current===stage) {
      writeFileSync(observations,JSON.stringify(host));
      process.kill(process.pid,'SIGKILL');
    }
  });
  writeFileSync(observations,JSON.stringify(host));
}
