// Installed candidate only. The invoking helper holds the persistent host lock.
// Never import a release module or source its environment as root.
import { sealFreshBackup } from './host-evidence.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';

const releases = '/opt/servora-med/releases';
const state = '/var/lib/servora-med/deploy';
const live = '/var/lib/servora-med-platform/profile.json';
const filename = 'v5b-rebind-transaction.json';
const stages = ['STARTED','PENDING_WRITTEN','MIGRATED','REBIND_VERIFIED','PROFILE_ACTIVATED',
  'SCHEMA_CHECK_PASSED','POINTER_SWITCHED','COMPLETED'];
const sha = /^[a-f0-9]{40}$/;
const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fqdn = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const version = /^\d{3}_[A-Za-z0-9_]+$/;
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');
export const digest = values => checksum(JSON.stringify(values));
function requireProof(ok) {
  if (!ok) throw new Error('V5B_REBIND_INCOMPLETE_RECOVERY_REQUIRED');
}
function syncDir(dir) {
  const fd = fs.openSync(dir,fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function atomic(file, data, mode) {
  const temp = file + '.' + randomUUID();
  const fd = fs.openSync(temp,'wx',0o600);
  try {
    try {
      fs.writeFileSync(fd,data);
      fs.fchmodSync(fd,mode);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temp,file);
  } catch (error) {
    fs.unlinkSync(temp);
    throw error;
  }
  syncDir(dirname(file));
}
function trusted(dir, uid = 0) {
  const stat = fs.lstatSync(dir);
  requireProof(stat.isDirectory() && stat.uid === uid && !(stat.mode & 0o022));
  if (uid === 0 && dir !== '/') trusted(dirname(dir));
}
function read(file, mode, uid = 0) {
  trusted(dirname(file),uid);
  const stat = fs.lstatSync(file);
  requireProof(stat.isFile() && stat.uid === uid && stat.nlink === 1 && (stat.mode & 0o7777) === mode);
  return fs.readFileSync(file,'utf8');
}
export function parseRebindJournal(raw) {
  const {checksum: sum,...tx} = JSON.parse(raw);
  requireProof(sum === digest(tx) && raw === JSON.stringify({...tx,checksum:sum})+'\n');
  checkTx(tx);
  return tx;
}
export function journal(dir, uid = 0) {
  const file = join(dir,filename);
  trusted(dir,uid);
  return {
    load() {
      if (!fs.lstatSync(file,{throwIfNoEntry:false})) return null;
      return parseRebindJournal(read(file,0o600,uid));
    },
    archived(id) {
      requireProof(uuid.test(id));
      const tx = parseRebindJournal(read(join(dir,'v5b-rebind-'+id+'.json'),0o600,uid));
      requireProof(tx.invocationId === id && tx.stage === 'COMPLETED');
      return tx;
    },
    reopen(tx) {
      requireProof(!this.load() && equal(tx,this.archived(tx.invocationId)));
      fs.renameSync(join(dir,'v5b-rebind-'+tx.invocationId+'.json'),file);
      syncDir(dir);
    },
    save(tx) {
      atomic(file, JSON.stringify({...tx,checksum:digest(tx)})+'\n',0o600);
    },
    close(tx) {
      requireProof(tx.stage === 'COMPLETED' && uuid.test(tx.invocationId) && equal(tx,this.load()));
      const archive = join(dir,'v5b-rebind-'+tx.invocationId+'.json');
      requireProof(!fs.lstatSync(archive,{throwIfNoEntry:false}));
      fs.renameSync(file,archive);
      syncDir(dir);
    },
  };
}

function validCounts(counts) {
  return Array.isArray(counts) && counts.length === 7 && counts.every(n=>Number.isSafeInteger(n) && n>=0);
}

function checkTx(tx) {
  const preparing = tx.stage === 'PREPARING';
  requireProof((preparing || stages.includes(tx.stage)) && uuid.test(tx.invocationId) && sha.test(tx.oldReleaseSha)
    && sha.test(tx.candidateReleaseSha)
    && tx.oldTargetLink === releases+'/'+tx.oldReleaseSha && tx.expectedTargetLink === releases+'/'+tx.candidateReleaseSha
    && tx.oldEnvReleaseSha === tx.oldReleaseSha && hash.test(tx.candidateArtifactSha256)
    && hash.test(tx.preMigrationLedgerDigest) && version.test(tx.preMigrationLedgerHead)
    && typeof tx.fqdn === 'string' && fqdn.test(tx.fqdn) && typeof tx.post === 'boolean'
    && tx.units?.every(unit=>units.includes(unit)) && Array.isArray(tx.restart)
    && tx.restart.every(unit=>tx.units.includes(unit) && (unit===worker || unit.endsWith('.timer')))
    && typeof tx.allow === 'boolean' && typeof tx.rollback === 'boolean'
    && (tx.attempt === null || uuid.test(tx.attempt)) && Array.isArray(tx.units)
    && tx.units.includes('servora-med.service') && (preparing
      ? tx.counts === null && !tx.rollback
      : validCounts(tx.counts)));
  if (tx.rollbackCounts !== undefined) {
    requireProof(tx.rollback && tx.attempt === null && validCounts(tx.rollbackCounts));
  }
  if (tx.oldReleaseSha === tx.candidateReleaseSha) {
    // A normal rerun may refresh the invocation, never the artifact or ledger.
    requireProof(!tx.post && tx.attempt === null && tx.predeployBackup === undefined
      && tx.candidateArtifactSha256 === tx.original.artifactSha256
      && (tx.migrationsApplied === null || (tx.migrationsApplied === 0
        && tx.postMigrationLedgerDigest === tx.preMigrationLedgerDigest
        && tx.postMigrationLedgerHead === tx.preMigrationLedgerHead)));
  }
  if (tx.attempt && tx.rollback) {
    requireProof(tx.abortStart === 'reserved' || (tx.abortStart === 'issued'
      && stages.indexOf(tx.stage) >= stages.indexOf('SCHEMA_CHECK_PASSED')));
  } else requireProof(tx.abortStart === undefined);
  if (tx.predeployBackup !== undefined) {
    const receipt = tx.predeployBackup;
    requireProof(tx.allow && !tx.post && receipt && Object.keys(receipt).length === 2
      && hash.test(receipt.sha256) && new Date(receipt.completedAtUTC).toISOString() === receipt.completedAtUTC);
  }
  const measured = stages.indexOf(tx.stage) >= 2;
  requireProof(measured
    ? Number.isSafeInteger(tx.migrationsApplied) && tx.migrationsApplied >= 0
      && hash.test(tx.postMigrationLedgerDigest) && version.test(tx.postMigrationLedgerHead)
    : tx.migrationsApplied === null && tx.postMigrationLedgerDigest === null && tx.postMigrationLedgerHead === null);
  const old = tx.original;
  requireProof(old.status === 'active' && old.releaseSha === tx.oldReleaseSha
    && old.ledgerDigest === tx.preMigrationLedgerDigest && old.ledgerHead === tx.preMigrationLedgerHead
    && hash.test(old.artifactSha256) && hash.test(old.hostProfileDigest) && hash.test(old.activeAclDigest)
    && /^\d{1,20}:\d{1,10}$/.test(old.databaseIdentity) && uuid.test(old.invocationId));
}
function ledger(tx, observed, catalog, {afterSwitch=false}={}) {
  const {versions, databaseIdentity, counts} = observed;
  const n = catalog.indexOf(tx.preMigrationLedgerHead)+1;
  requireProof(n > 0 && digest(catalog.slice(0,n)) === tx.preMigrationLedgerDigest
    && databaseIdentity === tx.original.databaseIdentity && validCounts(counts)
    && (afterSwitch || equal(counts,tx.rollbackCounts ?? tx.counts))
    && versions.length >= n && equal(versions,catalog.slice(0,versions.length)));
  const delta = versions.length-n;
  if (tx.migrationsApplied !== null) {
    requireProof(tx.migrationsApplied === delta && tx.postMigrationLedgerDigest === digest(versions)
      && tx.postMigrationLedgerHead === versions.at(-1));
  }
  return delta;
}

// Reconcile the adjacent write windows (profile, env, symlink) independently
// of the last durable stage. Neither a process flag nor a zero default is proof.
function reconcile(tx, observed, candidate) {
  const {link,env,profile:p} = observed;
  const old = tx.oldReleaseSha, next = tx.candidateReleaseSha;
  const index = stages.indexOf(tx.stage);
  requireProof([old,next].includes(link) && [old,next].includes(env)
    && p.databaseIdentity === tx.original.databaseIdentity && p.hostProfileDigest === tx.original.hostProfileDigest
    && [old,next].includes(p.releaseSha));
  const expected = p.releaseSha === old ? tx.original : candidate.definition;
  requireProof(p.profileVersion === expected.profileVersion && p.activeAclDigest === expected.activeAclDigest);
  if (tx.stage === 'PREPARING') {
    requireProof(link === old && env === old && equal(p,tx.original));
    return;
  }
  if (tx.rollback && index === 0 && equal(p,tx.rollbackFrom)) {
    return;
  }
  const target = tx.rollback ? old : next;
  if (!tx.rollback) {
    requireProof((index < 4 ? env === old : index > 4 ? env === next : true)
      && (index < 5 ? link === old : index > 5 ? link === next : true));
  } else requireProof((index < 5 || env === old) && (index < 6 || link === old));
  if (!tx.rollback && index === 0 && equal(p,tx.original)) return;
  requireProof(p.releaseSha === target && p.invocationId === tx.invocationId
    && p.artifactSha256 === (tx.rollback ? tx.original.artifactSha256 : tx.candidateArtifactSha256));
  if (p.status === 'pending') {
    requireProof(index <= 3 && p.ledgerHead === tx.preMigrationLedgerHead && p.ledgerDigest === tx.preMigrationLedgerDigest);
  } else {
    requireProof(p.status === 'active' && index >= 3 && p.ledgerHead === tx.postMigrationLedgerHead
      && p.ledgerDigest === tx.postMigrationLedgerDigest);
  }
}

export function rebind(host, log, request, checkpoint = () => {}) {
  const {action,sha:requested,attempt} = request;
  const r4 = action.startsWith('r4-');
  const abort = ['r4-abort','r4-abort-state','r4-abort-issue','r4-abort-complete'].includes(action);
  const rollback = action === 'rollback' || action === 'r4-abort';
  const begin = ['deploy','post-rollback','r4-begin'].includes(action);
  requireProof(sha.test(requested) && (begin || abort || ['resume','rollback','r4-probe','r4-verify','r4-rearm','r4-complete'].includes(action)));
  let tx = log.load();
  const archived = !tx && action === 'r4-rearm';
  if (archived) tx = log.archived(host.inspect().profile.invocationId);
  function save(stage) {
    tx.stage = stage;
    checkTx(tx);
    log.save(tx);
    checkpoint(stage);
  }
  function finish() {
    host.cleanup(tx.units);
    if (!r4) {
      reconcile(tx,host.inspect(),host.release(tx.candidateReleaseSha));
      host.health(tx.rollback ? tx.oldReleaseSha : tx.candidateReleaseSha,tx);
      requireProof(host.restoredUnits(tx.restart));
    }
    log.close(tx);
    return tx;
  }
  if (begin) {
    requireProof(!tx && typeof request.fqdn === 'string' && fqdn.test(request.fqdn) && (r4 ? uuid.test(attempt) : !attempt));
    const {link,env,profile} = host.inspect();
    requireProof(link === env && link === profile.releaseSha && profile.status === 'active' && sha.test(link));
    const post = action === 'post-rollback';
    if (post) {
      requireProof(request.delta === 0 && sha.test(request.old));
      if (link === request.old) {
        host.schema(link);
        return 'ROLLBACK=NOT_REQUIRED';
      }
      requireProof(link === requested);
    }
    const next = post ? request.old : requested;
    const candidate = host.release(next);
    const previous = host.release(link);
    verifyPredecessor(candidate,profile);
    requireProof((link !== next || (action === 'deploy' && equal(previous,candidate)))
      && previous.artifact === profile.artifactSha256
      && (post || candidate.artifact === request.artifact)
      && (post ? equal(previous.versions,candidate.versions) : equal(previous.versions,candidate.versions.slice(0,previous.versions.length)))
      && (request.allow || equal(previous.versions,candidate.versions)));
    const {units,restart} = host.inventory();
    tx = { invocationId:randomUUID(), oldReleaseSha:link, candidateReleaseSha:next,
      candidateArtifactSha256:candidate.artifact, oldTargetLink:releases+'/'+link, expectedTargetLink:releases+'/'+next,
      oldEnvReleaseSha:env, preMigrationLedgerDigest:profile.ledgerDigest, preMigrationLedgerHead:profile.ledgerHead,
      postMigrationLedgerDigest:null, postMigrationLedgerHead:null, migrationsApplied:null,
      units, restart, original:profile, counts:null, fqdn:request.fqdn, attempt:attempt ?? null,
      allow:!post && request.allow === true, post, rollback:false };
    if (action === 'deploy' && candidate.versions.length > previous.versions.length) {
      tx.predeployBackup = host.seal(tx.invocationId,request.backup,request.started);
      requireProof(tx.predeployBackup);
    }
    save('PREPARING');
  } else {
    requireProof(tx);
    checkTx(tx);
    requireProof(r4 ? uuid.test(attempt) && tx.candidateArtifactSha256 === request.artifact
      && (tx.attempt === attempt || (tx.attempt === null && ['r4-probe','r4-verify'].includes(action) && !tx.post && !tx.rollback
        && request.old === tx.oldReleaseSha && request.databaseIdentity === tx.original.databaseIdentity
        && request.preDigest === tx.preMigrationLedgerDigest))
      : tx.attempt === null && request.invocationId === tx.invocationId);
    requireProof(requested === (action === 'rollback' ? tx.oldReleaseSha : tx.candidateReleaseSha));
    if (abort) {
      requireProof(tx.attempt === attempt && !tx.post && request.old === tx.oldReleaseSha
        && request.databaseIdentity === tx.original.databaseIdentity && request.preDigest === tx.preMigrationLedgerDigest
        && (action !== 'r4-abort-complete' || tx.rollback));
    }
    requireProof(!tx.rollback || rollback || abort);
  }
  const old = tx.oldReleaseSha, next = tx.candidateReleaseSha;
  const candidate = host.release(next);
  verifyPredecessor(candidate,tx.original);
  requireProof(candidate.artifact === tx.candidateArtifactSha256 && host.release(old).artifact === tx.original.artifactSha256);
  const observed = host.inspect();
  reconcile(tx,observed,candidate);
  if (action === 'r4-probe') requireProof(tx.attempt === null && tx.predeployBackup);
  if (action === 'r4-abort-state' || action === 'r4-abort-issue') {
    requireProof(tx.rollback && tx.stage === 'SCHEMA_CHECK_PASSED' && tx.migrationsApplied === 0
      && observed.link === old && observed.env === old && ['reserved','issued'].includes(tx.abortStart));
    if (action === 'r4-abort-state') return tx.abortStart;
    requireProof(tx.abortStart === 'reserved');
    tx.abortStart = 'issued';
    save(tx.stage);
    return;
  }
  if (action === 'r4-abort') requireProof(!tx.rollback || tx.abortStart === 'reserved');
  if (action === 'r4-abort-complete') requireProof(tx.abortStart === 'issued');
  if (action === 'r4-rearm') {
    // The controller has verified START_FAILED and the remaining grant.
    // Reinstall all gates before quiescence. Only R4 can issue START_INTENT.
    requireProof(tx.attempt === attempt && !tx.rollback && !tx.post
      && request.old === old && request.databaseIdentity === tx.original.databaseIdentity
      && request.preDigest === tx.preMigrationLedgerDigest
      && ['SCHEMA_CHECK_PASSED','POINTER_SWITCHED','COMPLETED'].includes(tx.stage)
      && observed.link === next && observed.env === next && observed.profile.status === 'active'
      && equal(host.inventory().units,tx.units));
    if (archived) log.reopen(tx);
    host.stop();
    host.idle(tx.units);
    if (tx.stage === 'COMPLETED') save('POINTER_SWITCHED');
    return;
  }
  // A crash can leave a live API or a partially restored unit set before
  // COMPLETED. Only the original direction can adopt the running process.
  const switched = !r4 && tx.stage === 'POINTER_SWITCHED';
  if (switched) {
    requireProof(equal(host.inventory().units,tx.units));
    if (rollback && tx.migrationsApplied !== 0) throw new Error('V5B_FORWARD_RECOVERY_REQUIRED');
  }
  const adopt = switched && rollback === tx.rollback && host.active();
  if (tx.stage === 'COMPLETED' || adopt) {
    // COMPLETED records past health. A new boot may have lost both permits.
    // Never move the pointer, migrate again or spend an R4 start here.
    requireProof(r4 ? action === (tx.rollback ? 'r4-abort-complete' : 'r4-complete')
      : action === (tx.rollback ? 'rollback' : 'resume'));
    if (!r4) {
      const target = tx.rollback ? old : next;
      requireProof(equal(host.inventory().units,tx.units));
      if (!adopt && !host.active()) {
        host.stop();
        host.idle(tx.units);
        host.preflight(target);
        const live = host.snapshot(target);
        requireProof(live.databaseIdentity === tx.original.databaseIdentity
          && digest(live.versions) === tx.postMigrationLedgerDigest);
        host.schema(target);
        try { host.launch(target,tx); }
        catch (error) { host.stop(); throw error; }
      } else {
        host.schema(target);
        host.health(target,tx);
      }
      if (!host.restoredUnits(tx.restart)) host.restore(tx.units,tx.restart,tx);
    }
    if (adopt) save('COMPLETED');
    return finish();
  }
  if (switched) host.stop();
  if (tx.stage === 'PREPARING') {
    requireProof(begin || rollback || action === 'resume');
    requireProof(equal(host.inventory().units,tx.units));
    // Reapply policy and stop the entire original inventory after a partial stop.
    host.stop(old);
    host.idle(tx.units);
    host.preflight(old);
    const snap = host.snapshot(old);
    requireProof(equal(snap.versions,host.release(old).versions)
      && snap.databaseIdentity === tx.original.databaseIdentity
      && digest(snap.versions) === tx.preMigrationLedgerDigest && snap.versions.at(-1) === tx.preMigrationLedgerHead);
    tx.counts = snap.counts;
    save('STARTED');
  }
  if (action === 'r4-complete' || action === 'r4-abort-complete') {
    const target = abort ? old : next;
    requireProof(['SCHEMA_CHECK_PASSED','POINTER_SWITCHED'].includes(tx.stage)
      && observed.link === target && observed.env === target);
    save('POINTER_SWITCHED');
  } else {
    host.idle(tx.units,action === 'r4-probe');
    const snapshot = host.snapshot(next);
    if (rollback && digest(snapshot.versions) !== tx.preMigrationLedgerDigest) {
      throw new Error('V5B_FORWARD_RECOVERY_REQUIRED');
    }
    // Ordinary POINTER_SWITCHED recovery may follow committed API writes.
    // The physical DB, ordered history and recorded delta must still match.
    const applied = ledger(tx,snapshot,candidate.versions,{afterSwitch:switched});
    // Only an admitted R4 guard on the exact approved target may take over
    // an ordinary interrupted upgrade. It cannot run a migration itself.
    if (r4 && !tx.attempt) {
      requireProof(applied > 0 && equal(snapshot.versions,candidate.versions));
      if (action === 'r4-probe') return;
      tx.attempt = attempt;
      save(tx.stage);
    }
    if (rollback && !tx.rollback) {
      requireProof(applied === 0);
      tx.migrationsApplied = tx.postMigrationLedgerDigest = tx.postMigrationLedgerHead = null;
      // Pin the newly quiescent counts for every retry of this rollback.
      // Keep the original migration evidence intact.
      if (switched) tx.rollbackCounts = snapshot.counts;
      tx.rollback = true;
      if (abort) tx.abortStart = 'reserved';
      tx.rollbackFrom = observed.profile;
      save('STARTED');
    }
    const target = tx.rollback ? old : next;
    const catalog = tx.rollback ? host.release(old).versions : candidate.versions;
    const index = () => stages.indexOf(tx.stage);
    const definition = tx.rollback ? tx.original : candidate.definition;
    const record = (status) => ({...tx.original, releaseSha:target, status, invocationId:tx.invocationId,
      profileVersion:definition.profileVersion, activeAclDigest:definition.activeAclDigest,
      artifactSha256:tx.rollback ? tx.original.artifactSha256 : tx.candidateArtifactSha256,
      ledgerHead:status === 'pending' ? tx.preMigrationLedgerHead : tx.postMigrationLedgerHead,
      ledgerDigest:status === 'pending' ? tx.preMigrationLedgerDigest : tx.postMigrationLedgerDigest,
      updatedAt:new Date().toISOString()});
    if (index() === 0) {
      host.write(record('pending'));
      save('PENDING_WRITTEN');
    }
    if (action === 'r4-begin') return tx.invocationId;
    if (index() === 1) {
      if (!r4 && !tx.rollback && !tx.post && (applied === 0 || snapshot.versions.length < catalog.length)) {
        requireProof(tx.allow || equal(catalog,snapshot.versions));
        // The ordinary host has no admin credentials. Keep the matching
        // pending record until the isolated prepare / 090 / upgrade-v3
        // sequence has completed. A resume must observe the full ledger.
        if (candidate.definition.profileVersion === 3 && tx.original.profileVersion === 2) {
          throw new Error('V5B_V13_ADMIN_HANDOFF_REQUIRED');
        }
        host.migrate(target,tx);
      }
      const after = host.snapshot(target);
      requireProof(equal(after.versions,catalog));
      tx.migrationsApplied = ledger(tx,after,catalog);
      tx.postMigrationLedgerDigest = digest(after.versions);
      tx.postMigrationLedgerHead = after.versions.at(-1);
      save('MIGRATED');
    }
    requireProof(tx.postMigrationLedgerDigest === digest(catalog));
    if (index() <= 3) {
      if (host.inspect().profile.status === 'pending') host.verify(target,tx.invocationId);
      else host.preflight(target);
      save('REBIND_VERIFIED');
      host.write(record('active'));
      save('PROFILE_ACTIVATED');
    }
    reconcile(tx,host.inspect(),host.release(tx.candidateReleaseSha));
    host.preflight(target);
    if (!abort) host.align(target,tx);
    host.schema(target);
    if (index() < 5) save('SCHEMA_CHECK_PASSED');
    if (r4) { host.permit?.(tx); return; }
    if (index() < 6) {
      host.point(target,tx);
      save('POINTER_SWITCHED');
    }
    reconcile(tx,host.inspect(),host.release(tx.candidateReleaseSha));
  }
  try {
    if (!r4) host.launch(tx.rollback ? old : next,tx);
    host.restore(tx.units,tx.restart,tx);
  } catch (error) {
    // R4 already recorded ABORTED or HEALTH_PASSED. Its next handoff must
    // observe the same healthy API, even if a timer or worker failed.
    if (!r4) host.stop();
    throw error;
  }
  save('COMPLETED');
  return finish();
}

const helper = '/usr/local/libexec/servora-med/deploy-production-host';
const envFile = '/etc/servora-med/servora-med.env';
const service = 'servora-med.service';
const worker = 'servora-med-backup-worker.service';
const units = ['servora-med-backup.timer','servora-med-people-archive.timer',
  'servora-med-backup.service','servora-med-people-archive.service',worker,service];
const pathEnv = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const execute = (command,args) => execFileSync(command,args,{
  env:{PATH:pathEnv},encoding:'utf8',timeout:900000,stdio:['ignore','pipe','pipe'],
}).trim();
const shell = (script,...args) => execute('/bin/bash',['--noprofile','--norc','-c',
  'source '+helper+'; trap cleanup EXIT; '+script,'rebind',...args]);
const system = (...args) => execute('/usr/bin/systemctl',args);
function property(unit,name) {
  try {
    return system('show',unit,'--property='+name,'--value');
  } catch (error) {
    // systemctl can return EXIT_PROGRAM_OR_SERVICES_STATUS_UNKNOWN for absent units.
    if (name === 'LoadState' && error.status === 4 && error.stdout?.trim() === 'not-found') {
      return 'not-found';
    }
    throw error;
  }
}
const permit = '/run/servora-med-v5b-start';
const auxiliaryPermit = '/run/servora-med-v5b-aux';
function revokePermits() {
  fs.rmSync(permit,{force:true});
  fs.rmSync(auxiliaryPermit,{force:true});
}
export function unitPolicy(unit) {
  requireProof(units.includes(unit));
  // A mandatory condition ANDs with the API unit's existing R4 trigger group.
  // Both permits disappear on reboot. Workers wait for verified API health.
  const gate = unit === service ? permit : auxiliaryPermit;
  return '[Unit]\nConditionPathExists='+gate+'\n'
    +(unit.endsWith('.service') ? '[Service]\nRestart=no\n' : '');
}
function policy(unit,enable) {
  requireProof(units.includes(unit));
  const dir = '/etc/systemd/system/'+unit+'.d';
  const file = dir+'/91-servora-rebind.conf';
  const data = unitPolicy(unit);
  if (!fs.lstatSync(dir,{throwIfNoEntry:false})) fs.mkdirSync(dir,{mode:0o755});
  trusted(dir);
  if (fs.lstatSync(file,{throwIfNoEntry:false})) {
    requireProof(read(file,0o600) === data);
    if (!enable) { fs.unlinkSync(file); syncDir(dir); }
  } else if (enable) atomic(file,data,0o600);
}
// This standalone, pinned helper cannot import the application as root.
// Keep these contracts aligned with the reviewed PG17 profiles.
const v12Head = '089_callback_source_evidence';
const v13Head = '090_eng_visit_ledger';
const releaseContracts = [
  [10, '087_eng_meeting_history', 1],
  [11, '088_eng_declaration_guard', 2],
  [12, v12Head, 2],
  [13, v13Head, 3],
];
const aclDigests = new Map([
  [1, { activeAclDigest:'d4e2f2c694a50753a9e84314a4265ab3c37000a387920879e87ea0a5f6966273',
    fencedAclDigest:'f199bf2bae9329e6bb324f8b9045db248356a556c04b652be1167b8a2ab62e92' }],
  [2, { activeAclDigest:'afc588d7dddaa87e4d609d8ed01a5940b634cf969a95ee1f721e171cc099c84b',
    fencedAclDigest:'dc8f60ebe61e77a195b0c148d1374fdfc8e2a0252a3ccc532f87249e54d7081b' }],
  [3, { activeAclDigest:'621741e1f08f4fad4fa57ed5b34a539740aea7931de05115a2f11499c96a3b3d',
    fencedAclDigest:'35ae7f14d35e9f8033fdf9b11d729445610492ce989c2a646ece34c4e29171f3' }],
]);

export function verifyReleaseDefinition(marker,head,raw) {
  const contract = releaseContracts.find(([number,expected]) =>
    marker === 'servora-platform-db-access-v'+number+'\n' && head === expected);
  requireProof(contract && raw.match(/"\s*:/g)?.length === 4);
  const profileVersion = contract[2];
  const expected = {profileName:'servora-eng-guard-profile', profileVersion, ...aclDigests.get(profileVersion)};
  requireProof(equal(JSON.parse(raw),expected));
  return expected;
}

function verifyPredecessor(candidate,profile) {
  if (candidate.definition.profileVersion !== 3) return;
  const count = candidate.versions.indexOf(profile.ledgerHead)+1;
  requireProof(((profile.profileVersion === 2 && profile.ledgerHead === v12Head)
    || (profile.profileVersion === 3 && profile.ledgerHead === v13Head))
    && profile.activeAclDigest === aclDigests.get(profile.profileVersion).activeAclDigest
    && count > 0 && profile.ledgerDigest === digest(candidate.versions.slice(0,count)));
}

export function installedRelease(id) {
  requireProof(sha.test(id));
  const root = releases+'/'+id;
  const manifest = read(root+'/.servora-release-content.sha256',0o600).split('\n');
  const artifact = read(root+'/.servora-release-artifact.sha256',0o600);
  requireProof(hash.test(artifact.slice(0,-1)) && artifact.endsWith('\n'));
  const db = root+'/server/dist/db/';
  function bound(name) {
    const file = db+name;
    const relative = './server/dist/db/'+name;
    const bytes = read(file,fs.lstatSync(file).mode & 0o004 ? 0o644 : 0o640);
    requireProof(equal(manifest.filter(line=>line.split(' ')[1]===relative),['f '+relative+' '+checksum(bytes)]));
    return bytes;
  }
  const marker = bound('platform-db-access.version');
  const versions = fs.readdirSync(db+'migrations').sort().map((file,index)=>{
    requireProof(file.endsWith('.sql') && version.test(file.slice(0,-4)) && Number(file.slice(0,3)) === index+1);
    bound('migrations/'+file);
    return file.slice(0,-4);
  });
  const definition = verifyReleaseDefinition(marker,versions.at(-1),bound('platform-db-access-profile.json'));
  return {versions,artifact:artifact.trim(),definition};
}
function inspect() {
  const link = fs.realpathSync('/opt/servora-med/current');
  const env = read(envFile,0o640).split('\n').filter(line=>line.startsWith('SERVORA_RELEASE_SHA='));
  requireProof(env.length===1 && sha.test(env[0].slice(20)) && link.startsWith(releases+'/')
    && sha.test(link.slice(releases.length+1)));
  const info = fs.lstatSync(live);
  requireProof(info.gid === 0);
  const profile = JSON.parse(read(live,0o644));
  const release = installedRelease(profile.releaseSha);
  requireProof(profile.profileName === release.definition.profileName && profile.profileVersion === release.definition.profileVersion
    && profile.activeAclDigest === release.definition.activeAclDigest && profile.artifactSha256 === release.artifact
    && Object.keys(profile).length===13 && hash.test(profile.hostProfileDigest) && hash.test(profile.ledgerDigest)
    && version.test(profile.ledgerHead) && uuid.test(profile.invocationId)
    && ['active','pending'].includes(profile.status) && /^\d{1,20}:\d{1,10}$/.test(profile.databaseIdentity)
    && [profile.createdAt,profile.updatedAt].every(value=>new Date(value).toISOString()===value));
  const count = release.versions.indexOf(profile.ledgerHead)+1;
  requireProof(count > 0 && digest(release.versions.slice(0,count)) === profile.ledgerDigest
    && (count === release.versions.length || (profile.status === 'pending'
      && (profile.profileVersion !== 3 || profile.ledgerHead === v12Head))));
  return {env:env[0].slice(20),link:link.slice(releases.length+1),profile};
}
function linuxHost(heldGuard,clock) {
  // All application code executes as a non-root account with its own protected file.
  function probe(id,action,...args) {
    requireProof(sha.test(id));
    return JSON.parse(execute('/usr/bin/sudo',['-u','servora-med','--','/usr/bin/env','-i',
      'PATH='+pathEnv,'NODE_ENV=production','SERVORA_RELEASE_SHA='+id,'SERVORA_REBIND_HELD_GUARD='+(heldGuard?'1':'0'),
      '/usr/bin/node','--env-file='+envFile,releases+'/'+id+'/server/dist/db/platform-access-cli.js',action,...args]));
  }
  return {
    inspect, release:installedRelease,
    inventory() {
      const present = units.filter(unit=>{
        const loaded = property(unit,'LoadState');
        requireProof(loaded==='loaded' || (unit!==service && loaded==='not-found'));
        return loaded==='loaded';
      });
      const restart = present.filter(unit=>(unit===worker || unit.endsWith('.timer')) && property(unit,'ActiveState')==='active');
      return {units:present,restart};
    },
    stop(current) {
      const {units:present} = this.inventory();
      revokePermits();
      for (const unit of present) policy(unit,true);
      system('daemon-reload');
      if (current && !heldGuard) shell('v5b_stop_and_probe "$1"',releases+'/'+current);
      else for (const unit of present) system('stop',unit);
    },
    seal(id,file,started) {
      requireProof(uuid.test(id) && /^[0-9]{10}$/.test(started));
      return sealFreshBackup('rebind-'+id,'pre',file,Number(started)*1000,clock);
    },
    idle(present,probeOnly=false) {
      if (!probeOnly) revokePermits();
      for (const unit of units) {
        if (!present.includes(unit)) { requireProof(property(unit,'LoadState')==='not-found'); continue; }
        requireProof(property(unit,'LoadState')==='loaded' && property(unit,'ActiveState')==='inactive'
          && (!unit.endsWith('.service') || property(unit,'Restart')==='no'));
      }
    },
    snapshot(id) {
      const snapshot = probe(id,'rebind-snapshot');
      const counts = shell('read_migration_state "$1"; echo "$STATE_ORGANIZATIONS $STATE_ADMINS $STATE_STAFF $STATE_CUSTOMERS $STATE_PRODUCTS $STATE_JOBS $STATE_DEMO_DATA"',
        releases+'/'+id).split(' ').map(Number);
      return {...snapshot,counts};
    },
    write(record) {
      const evidence = dirname(live)+'/evidence';
      trusted(evidence);
      const current = read(live,0o644);
      atomic(evidence+'/'+randomUUID()+'.json',current,0o600);
      atomic(live,JSON.stringify(record)+'\n',0o644);
    },
    preflight(id) { requireProof(probe(id,'rebind-preflight').releaseSha===id); },
    verify(id,invocation) { requireProof(probe(id,'verify-rebind','--invocation-id',invocation).invocationId===invocation); },
    migrate(id,tx) {
      shell('v5b_migrate "$1" "$2" "$3"',id,tx.invocationId,tx.original.databaseIdentity);
    },
    align(id,tx) {
      shell('STATE_CATALOG_HEAD="$1"; MIGRATIONS_APPLIED="$2"; transition_health_schema_version; transition_release_sha "$3"',
        tx.postMigrationLedgerHead,String(tx.migrationsApplied),id);
    },
    schema(id) { shell('run_schema_check "$1"',releases+'/'+id); },
    point(id,tx) {
      const rollback = tx.rollback || tx.post;
      shell('SHA="$1"; OLD_RELEASE="$2"; MIGRATIONS_APPLIED="$3"; write_state "$RELEASE_ROOT/$SHA" "$4"; atomic_switch "$5"; sync -f /opt/servora-med',
        tx.post ? tx.oldReleaseSha : tx.candidateReleaseSha,tx.post ? tx.expectedTargetLink : tx.oldTargetLink,
        String(tx.migrationsApplied),rollback?'rolled_back':'not_run',releases+'/'+id);
    },
    permit(tx) { atomic(permit,tx.invocationId+'\n',0o600); },
    active() {
      const status = property(service,'ActiveState');
      requireProof(['active','inactive','failed'].includes(status));
      return status === 'active';
    },
    restoredUnits(restart) { return restart.every(unit=>property(unit,'ActiveState')==='active'); },
    health(id,tx) {
      const pid = property(service,'MainPID');
      requireProof(/^[1-9][0-9]*$/.test(pid) && fs.realpathSync('/proc/'+pid+'/cwd') === releases+'/'+id+'/server');
      shell('FQDN="$1"; validate_fqdn; assert_service_and_health; verify_release_identity "$2"',tx.fqdn,id);
      requireProof(property(service,'MainPID') === pid);
    },
    launch(id,tx) {
      this.permit(tx);
      shell('FQDN="$1"; validate_fqdn; systemctl start "$SERVICE"; assert_service_and_health; verify_release_identity "$2"',tx.fqdn,id);
    },
    restore(present,restart,tx) {
      atomic(auxiliaryPermit,tx.invocationId+'\n',0o600);
      try {
        for (const unit of restart) {
          requireProof(present.includes(unit) && (unit===worker || unit.endsWith('.timer')));
          if (property(unit,'ActiveState') !== 'active') system('start',unit);
          requireProof(property(unit,'ActiveState')==='active');
        }
      } catch (error) {
        fs.rmSync(auxiliaryPermit,{force:true});
        throw error;
      }
    },
    cleanup(present) {
      revokePermits();
      for (const unit of present) policy(unit,false);
      system('daemon-reload');
    },
  };
}

async function main([action,id,arg,artifact,fqdnValue,allow,preDigest,started]) {
  requireProof(process.getuid()===0 && process.getgid()===0);
  const log = journal(state);
  if (action === 'check') {
    requireProof(!log.load());
    const {link,env,profile} = inspect();
    requireProof(link === env && link === profile.releaseSha && profile.status === 'active'
      && (!id || link===id));
    return;
  }
  const r4 = action.startsWith('r4-');
  const clock = action === 'deploy' ? await import('./trusted-time.mjs') : undefined;
  const host = linuxHost(action==='r4-probe' || action==='r4-verify' || action==='r4-abort',clock);
  const result = rebind(host,log,{action,sha:id,artifact,backup:preDigest,started,fqdn:fqdnValue,allow:allow==='true',
    attempt:r4?arg:undefined,invocationId:arg,old:r4?fqdnValue:arg,databaseIdentity:allow,preDigest,delta:action==='post-rollback'?Number(artifact):undefined});
  if (action==='r4-begin') {
    console.log(result+':'+log.load().original.databaseIdentity);
  } else if (typeof result==='string') console.log(result);
  else if (result && !r4) {
    if (result.rollback || result.post) console.log('ROLLBACK=COMPLETE');
    else console.log(['SCHEMA_CHECK=PASS','MIGRATIONS_APPLIED='+result.migrationsApplied,
      'HEALTH=PASS','ACTIVATION=PASS','OLD_RELEASE='+result.oldTargetLink,
      'NEW_RELEASE='+result.expectedTargetLink,'READY_FOR_BROWSER_SMOKE=YES'].join('\n'));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    console.error(['V5B_FORWARD_RECOVERY_REQUIRED','V5B_V13_ADMIN_HANDOFF_REQUIRED'].includes(error.message) ? error.message :
      'V5B_REBIND_INCOMPLETE_RECOVERY_REQUIRED');
    process.exitCode=1;
  }
}
