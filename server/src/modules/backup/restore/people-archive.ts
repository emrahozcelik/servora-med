import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, realpath, unlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { validateHybridRecipient } from '../encryption.js';
import { capturePeopleLedger, checkpoint } from './people.js';

const limit = 64 * 1024 * 1024;
const digest = /^[a-f0-9]{64}$/;

function requireState(ok: unknown): asserts ok {
  if (!ok) throw new Error('People archive verification failed');
}

function setting(key: string) {
  const value = process.env[key];
  requireState(value);
  return value;
}

async function connect<T>(key: string, run: (client: PoolClient) => Promise<T>) {
  const pool = new Pool({ connectionString: setting(key), max: 1, connectionTimeoutMillis: 5000,
    statement_timeout: 60_000, options: '-c default_transaction_read_only=on' });
  try {
    const client = await pool.connect();
    try { return await run(client); } finally { client.release(); }
  } finally { await pool.end(); }
}

// The pin comes from the frozen primary, independently of the archive.
// A matching physical standby must have replayed at least this WAL position.
async function position(client: PoolClient) {
  const { rows } = await client.query(`
    SELECT concat_ws(':', (pg_control_system()).system_identifier,
      (SELECT oid FROM pg_database WHERE datname=current_database()),
      (pg_control_checkpoint()).timeline_id, pg_current_wal_flush_lsn()) AS fence
    WHERE NOT pg_is_in_recovery() AND current_setting('fsync')='on'
      AND current_setting('synchronous_commit')='remote_apply'
      AND current_setting('synchronous_standby_names')='people_witness'
      AND (SELECT count(*) FROM pg_stat_replication WHERE application_name='people_witness'
           AND state='streaming' AND sync_state='sync')=1`);
  requireState(rows.length === 1);
  return rows[0].fence as string;
}

async function witnessed(fence: string) {
  requireState(/^\d+:\d+:\d+:[0-9A-F]+\/[0-9A-F]+$/.test(fence));
  return connect('PEOPLE_RECOVERY_WITNESS_URL', async client => {
    const check = async () => {
      const result = await client.query(`
        SELECT 1 WHERE pg_is_in_recovery() AND current_setting('fsync')='on'
          AND NOT pg_is_wal_replay_paused()
          AND (pg_control_system()).system_identifier::text=$1
          AND (SELECT oid::text FROM pg_database WHERE datname=current_database())=$2
          AND (pg_control_checkpoint()).timeline_id::text=$3
          AND pg_last_wal_replay_lsn() >= $4::pg_lsn`, fence.split(':'));
      requireState(result.rowCount === 1);
    };
    await check();
    const data = await capturePeopleLedger(client);
    await check();
    return data;
  });
}

async function confirmedSnapshot() {
  return connect('PEOPLE_RECOVERY_SOURCE_URL', async client => {
    const expected = checkpoint(await capturePeopleLedger(client));
    const fence = await position(client);
    const data = await witnessed(fence);
    requireState(checkpoint(data) === expected);
    return { pin: fence + ':' + expected, data };
  });
}

export async function pinPeopleArchive() {
  return (await confirmedSnapshot()).pin;
}

async function privatePath(path: string, directory: boolean) {
  const info = await lstat(path);
  requireState(isAbsolute(path) && await realpath(path) === path && info.uid === process.getuid?.()
    && !(info.mode & 0o077) && (directory ? info.isDirectory() : info.isFile()));
}

async function readObject(path: string) {
  await privatePath(path, false);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    requireState(stat.isFile() && stat.size > 0 && stat.size <= limit);
    return await file.readFile();
  } finally { await file.close(); }
}

async function syncDirectory(root: string) {
  const dir = await open(root, 'r');
  try { await dir.sync(); } finally { await dir.close(); }
}

// Link without replacement. The caller must sync the directory before
// publishing a dependent record, even if it found the link on a retry.
async function publish(root: string, name: string, bytes: Buffer) {
  const temp = join(root, randomUUID() + '.partial');
  const file = await open(temp, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
    await link(temp, join(root, name));
  } finally {
    await file.close();
    await unlink(temp);
  }
}

function age(args: string[], input: Buffer) {
  const result = execFileSync(process.env.AGE_BIN || 'age', args, {
    input, timeout: 60_000, maxBuffer: limit, stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, LANG: 'C' },
  });
  requireState(result.length > 0 && result.length <= limit);
  return result;
}

function hash(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function encrypted(root: string, id: string) {
  const name = (await readObject(join(root, id + '.receipt'))).toString();
  requireState(digest.test(name));
  const bytes = await readObject(join(root, name + '.age'));
  requireState(hash(bytes) === name);
  return bytes;
}

async function exists(path: string) {
  return lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
}

export async function archivePeople() {
  const root = setting('PEOPLE_ARCHIVE_DIR');
  await privatePath(root, true);
  const key = validateHybridRecipient(setting('PEOPLE_ARCHIVE_RECIPIENT'));
  requireState(key.ok);
  const pins = setting('PEOPLE_PIN_DIR');
  await privatePath(pins, true);
  requireState(pins !== root && !pins.startsWith(root + '/') && !root.startsWith(pins + '/'));
  const { data, pin } = await confirmedSnapshot();
  requireState(Buffer.byteLength(data) <= limit);
  const id = checkpoint(data);
  const receipt = join(root, id + '.receipt');
  if (!await exists(receipt)) {
    const bytes = age(['-r', key.recipient], Buffer.from(data));
    const name = hash(bytes);
    await publish(root, name + '.age', bytes);
    await syncDirectory(root);
    await publish(root, id + '.receipt', Buffer.from(name));
  }
  await encrypted(root, id);
  await syncDirectory(root);
  // Keep the primary fence separate from the archive. No mutable latest
  // pointer can be rolled back or left pointing at a partial object.
  const name = pin.replaceAll(':', '-').replace('/', '_') + '.pin';
  if (!await exists(join(pins, name))) await publish(pins, name, Buffer.from(pin));
  requireState((await readObject(join(pins, name))).toString() === pin);
  await syncDirectory(pins);
}

// No decrypted ledger on disk. A stale archive and its own stale pin are
// insufficient, even if both are internally consistent.
export async function openPeopleArchive() {
  const root = setting('PEOPLE_ARCHIVE_DIR');
  const identity = setting('PEOPLE_ARCHIVE_IDENTITY');
  const pin = setting('PEOPLE_ARCHIVE_PIN');
  const expected = pin.slice(pin.lastIndexOf(':') + 1);
  requireState(digest.test(expected));
  await privatePath(root, true);
  await privatePath(identity, false);
  requireState(!identity.startsWith(root + '/'));
  const bytes = await encrypted(root, expected);
  const data = age(['-d', '-i', identity], bytes).toString();
  requireState(checkpoint(data) === expected);
  requireState(checkpoint(await witnessed(pin.slice(0, pin.lastIndexOf(':')))) === expected);
  return { data, expected };
}
