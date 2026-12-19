// Shared host-only backup evidence. No approval, attempt or activation state.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readFileSync, readdirSync, readSync, unlinkSync, writeSync } from 'node:fs';

const STATE_ROOT = '/var/lib/servora-med/deploy';
const PG_RESTORE_BIN = '/usr/bin/pg_restore';
const COMMAND_ENV = {PATH:'/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'};
const digest = value => createHash('sha256').update(value).digest('hex');

function existsSync(path) {
  // A dangling link is an existing, untrusted resource; never treat it as
  // permission to recreate a barrier, permit, approval or active owner.
  try { lstatSync(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function flushDirectory(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

/** Private temporary names of the sealed-dump publication protocol. A crash
 * between the exclusive link and the temp unlink, or before the link, leaves
 * exactly these artifacts; they are provably ours in the protected directory.
 */
const SEALED_RESIDUE = /^\.backup-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function reconcileSealedResidues(directory) {
  for (const name of readdirSync(directory)) {
    if (!SEALED_RESIDUE.test(name)) continue;
    const path = `${directory}/${name}`;
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.uid !== 0 || info.gid !== 0
      || (info.mode & 0o7777) !== 0o600 || ![1, 2].includes(info.nlink)) {
      throw new Error('RECOVERY_BACKUP_UNTRUSTED');
    }
    unlinkSync(path);
    flushDirectory(directory);
  }
}

export function validateBackupObservationBinding(document,artifactSha256,sidecarSha256,trigger,clock) {
  const proof=document?.latestVerifiedProof;
  try {clock.validateCurrentTimeEvidence(proof?.before);clock.validateCurrentTimeEvidence(proof?.after);}
  catch {throw new Error('RECOVERY_BACKUP_UNTRUSTED');}
  if(document?.schemaVersion!==2||document.latestAttemptResult!=='success'||document.latestAttemptTrigger!==trigger
    ||document.latestVerifiedTrigger!==trigger||!proof||Object.keys(proof).length!==8||proof.formatVersion!==1
    ||typeof proof.attemptId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(proof.attemptId)
    ||proof.attemptId!==document.latestAttemptId||proof.trigger!==trigger||proof.startedAt!==document.latestAttemptStartedAt
    ||JSON.stringify(proof.before)!==JSON.stringify(document.latestAttemptTime)
    ||proof.artifactSha256!==artifactSha256||proof.sidecarSha256!==sidecarSha256
    ||document.latestAttemptCompletedAt!==document.latestVerifiedAt
    ||typeof proof.after?.wallAtUTC!=='string'||proof.after.wallAtUTC.slice(0,19)+'Z'!==document.latestVerifiedAt
    ||clock.elapsedTime(proof.before,proof.after).status!=='KNOWN')throw new Error('RECOVERY_BACKUP_UNTRUSTED');
}

function assertBackupObservationBinding(uid,gid,artifactSha256,sidecarSha256,trigger,clock) {
  const directory='/var/lib/servora-med-backup',info=lstatSync(directory);
  if(!info.isDirectory()||info.isSymbolicLink()||info.uid!==uid||info.gid!==gid||(info.mode&0o7777)!==0o700)throw new Error('RECOVERY_BACKUP_UNTRUSTED');
  const fd=openSync(directory+'/observation-v1.json',constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.nlink!==1||stat.uid!==uid||stat.gid!==gid||(stat.mode&0o7777)!==0o600||stat.size>65536)throw new Error('RECOVERY_BACKUP_UNTRUSTED');
    validateBackupObservationBinding(JSON.parse(readFileSync(fd,'utf8')),artifactSha256,sidecarSha256,trigger,clock);
  } finally {closeSync(fd);}
}

// Preserve the same immutable archive and observation proof before ordinary
// migration. An R4 grant issued later must never cause a new post-change dump
// to be labelled as the pre-migration backup.
export function sealFreshBackup(key,kind,file,earliestMs,clock) {
  if (!/^(?:rebind-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
    || !['pre','post'].includes(kind) || (key.startsWith('rebind-') && kind !== 'pre')) {
    throw new Error('RECOVERY_BACKUP_UNTRUSTED');
  }
  if (!/^\/var\/backups\/servora-med\/servora-med-[0-9]{8}T[0-9]{6}Z\.dump$/.test(file)
    || !Number.isSafeInteger(earliestMs) || earliestMs <= 0) throw new Error('RECOVERY_BACKUP_UNTRUSTED');
  const uid = Number(execFileSync('/usr/bin/id',['-u','servora-med'],{encoding:'utf8'}));
  const gid = Number(execFileSync('/usr/bin/id',['-g','servora-med'],{encoding:'utf8'}));
  const sourceDir = lstatSync('/var/backups/servora-med');
  if (!sourceDir.isDirectory() || sourceDir.isSymbolicLink() || sourceDir.uid !== uid || sourceDir.gid !== gid
    || (sourceDir.mode & 0o7777) !== 0o700) throw new Error('RECOVERY_BACKUP_UNTRUSTED');
  const source = openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  const checksum = openSync(file+'.sha256',constants.O_RDONLY|constants.O_NOFOLLOW);
  const directory = STATE_ROOT+'/backups';
  let temporary;
  try {
    for (const fd of [source,checksum]) {
      const info = fstatSync(fd);
      if (!info.isFile() || info.uid !== uid || info.gid !== gid || info.nlink !== 1
        || (info.mode & 0o7777) !== 0o600 || info.mtimeMs < earliestMs) {
        throw new Error('RECOVERY_BACKUP_UNTRUSTED');
      }
    }
    const line = readFileSync(checksum,'utf8');
    const name = file.split('/').at(-1);
    const expected = line.match(/^([0-9a-f]{64})  ([^\s/]+)\n$/);
    if (!expected || expected[2] !== name) throw new Error('RECOVERY_BACKUP_UNTRUSTED');
    if (!existsSync(directory)) { mkdirSync(directory,{mode:0o700}); flushDirectory(STATE_ROOT); }
    const info = lstatSync(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== 0 || info.gid !== 0 || (info.mode & 0o7777) !== 0o700) throw new Error('RECOVERY_BACKUP_UNTRUSTED');
    reconcileSealedResidues(directory);
    temporary = directory+'/.backup-'+randomUUID();
    const output = openSync(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    const hash = createHash('sha256');
    try {
      const buffer = Buffer.alloc(1024*1024);
      for (let count; (count = readSync(source,buffer,0,buffer.length,null)) > 0;) {
        hash.update(buffer.subarray(0,count));
        for (let offset = 0; offset < count;) offset += writeSync(output,buffer,offset,count-offset);
      }
      fsyncSync(output);
    } finally { closeSync(output); }
    const sha256 = hash.digest('hex');
    if (sha256 !== expected[1]) throw new Error('RECOVERY_BACKUP_UNTRUSTED');
    assertBackupObservationBinding(uid,gid,sha256,digest(line),kind==='pre'?'predeploy':'postdeploy',clock);
    // The copied root-private bytes must themselves be a real PostgreSQL
    // archive: digest agreement with the equally service-writable sidecar is
    // not proof, and the source pathname may have been swapped between the
    // helper's verification and this sealed copy.
    try {
      execFileSync(PG_RESTORE_BIN,['--list',temporary],{env:COMMAND_ENV,timeout:30000,stdio:['ignore','ignore','ignore']});
    } catch (error) {
      if (error.code === 'ENOENT') throw new Error('RECOVERY_BACKUP_VALIDATION_UNAVAILABLE');
      throw new Error('RECOVERY_BACKUP_ARCHIVE_INVALID');
    }
    linkSync(temporary,`${directory}/${key}-${kind}.dump`); unlinkSync(temporary); temporary = null; flushDirectory(directory);
    return {sha256,completedAtUTC:new Date().toISOString()};
  } finally { closeSync(source); closeSync(checksum); if (temporary && existsSync(temporary)) unlinkSync(temporary); }
}
