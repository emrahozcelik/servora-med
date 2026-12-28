import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RestoreService } from '../src/modules/backup/restore/service.js';
import { decryptAgeArchive } from '../src/modules/backup/restore/decrypt.js';
import { loadInstalledRecoveryCatalog } from '../src/db/recovery-catalog.js';

const db = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn(), end: vi.fn() }));
vi.mock('pg', async (original) => ({
  ...await original<typeof import('pg')>(),
  Pool: class {
    query = db.query;
    end = db.end;
    async connect() { return db; }
  },
}));
vi.mock('../src/db/recovery-catalog.js', () => ({ loadInstalledRecoveryCatalog: vi.fn() }));
vi.mock('../src/modules/backup/restore/decrypt.js', () => ({
  resolveOperatorIdentity: () => 'fixture',
  decryptAgeArchive: vi.fn(),
}));

const id = 'aaaaaaaa-2222-4333-8444-555555555555';
const key = `production/Clinic-01/v1/manual/${id}.sbk.age`;
const other = key.replace('Clinic', 'clinic');
const body = Buffer.from('fixture ciphertext');
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const pin = hash(body);
const headObject = vi.fn(async () => ({
  contentLength: body.length, etag: null,
  metadata: { 'servora-sha256': pin, 'servora-format': '1', 'servora-backup-id': id },
}));
const getObject = vi.fn(async () => ({
  contentLength: body.length, metadata: {},
  body: (async function* () { yield body; })(),
}));
const storage = {
  headObject, getObject,
  listObjects: async () => ({ objects: [{ key: other }, { key }], nextContinuationToken: null }),
};
let root: string;
let service: RestoreService;
let abort: AbortController;

beforeEach(async () => {
  vi.clearAllMocks();
  root = await mkdtemp(path.join(os.tmpdir(), 'br7-source-'));
  abort = new AbortController();
  service = new RestoreService({
    storage, instanceId: 'Clinic-01', workspaceRoot: root, signal: abort.signal,
    controlDatabaseUrl: 'postgresql://localhost/control', targetAdminDatabaseUrl: 'postgresql://localhost/target',
  });
  db.query.mockImplementation(async (sql: string) => {
    if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }] };
    if (sql.includes('pg_advisory_unlock')) return { rows: [] };
    if (/INSERT INTO restore_runs|UPDATE restore_runs/.test(sql)) return { rows: [{}] };
    throw new Error('unexpected database operation');
  });
  vi.mocked(decryptAgeArchive).mockRejectedValue(new Error('stop at decryption'));
});

afterEach(async () => {
  try {
    expect(await readdir(root)).toEqual([]);
    if (db.query.mock.calls.length) {
      expect(db.query.mock.calls.map(([sql]) => sql.trim().split(/\s+/)[0])).toEqual(['SELECT', 'INSERT', 'UPDATE', 'SELECT']);
      expect(db.query.mock.calls.at(-1)?.[0]).toContain('pg_advisory_unlock');
      expect(db.release).toHaveBeenCalledOnce();
      expect(db.end).toHaveBeenCalledOnce();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function restore(archiveOrId: string, expectedSha256 = pin) {
  return service.restore({
    archiveOrId, remote: true, expectedSha256, mode: 'REHEARSAL',
    acknowledgeDestructiveRestore: true, targetDatabase: 'isolated_target',
    targetFilesRoot: path.join(root, 'must-not-exist'),
  });
}

describe.each(['inspect', 'verify', 'restore'] as const)('%s source boundary', (command) => {
  function run(source: string, expectedSha256 = pin) {
    return command === 'restore' ? restore(source, expectedSha256)
      : service[command]({ archiveOrId: source, remote: true, expectedSha256 });
  }

  it.each([other, key.replace('manual', 'Manual'), key.replace('.age', '.AGE'),
    key.replace(id, id.toUpperCase()), './' + id])('rejects %s before remote I/O', async source => {
    await expect(run(source)).rejects.toThrow();
    expect(headObject).not.toHaveBeenCalled();
    expect(getObject).not.toHaveBeenCalled();
    expect(decryptAgeArchive).not.toHaveBeenCalled();
    if (command === 'restore') expect(db.query.mock.calls[2][1][1]).toBe('FAILED');
  });

  it.each([key, id.toUpperCase()])('selects only the exact installation for %s', async source => {
    await expect(run(source)).rejects.toThrow();
    expect(headObject.mock.calls).toEqual([[key]]);
    expect(getObject.mock.calls).toEqual([[key, undefined]]);
    expect(decryptAgeArchive).toHaveBeenCalledOnce();
  });

  it('rejects a wrong pin before decryption and target creation', async () => {
    await expect(run(key, '0'.repeat(64))).rejects.toMatchObject({ code: 'RESTORE_CHECKSUM_FAILED' });
    expect(decryptAgeArchive).not.toHaveBeenCalled();
    expect(loadInstalledRecoveryCatalog).not.toHaveBeenCalled();
    if (command === 'restore') {
      expect(db.query.mock.calls[2][1].slice(1, 5)).toEqual(['FAILED', expect.any(Date), null, 'RESTORE_CHECKSUM_FAILED']);
    }
  });
});

it('cancels an unverified UUID without attaching it to the journal', async () => {
  vi.mocked(decryptAgeArchive).mockImplementationOnce(async () => { abort.abort(); throw new Error('cancelled'); });
  await expect(restore(id)).rejects.toMatchObject({ name: 'RestoreCancelledError' });
  expect(db.query.mock.calls[1][1][1]).toBeNull();
  expect(db.query.mock.calls[2][1].slice(1, 5)).toEqual(['CANCELLED', expect.any(Date), null, null]);
});

it.each([key, id.toUpperCase()])('journals the same verified source even if release lookup fails for %s', async source => {
  vi.mocked(decryptAgeArchive).mockImplementationOnce(async ({ plaintextPath }) => {
    const dump = Buffer.from('dump');
    const manifest = {
      format: 'servora-backup', formatVersion: 1, backupId: id, createdAt: '2026-08-23T10:00:00.000Z',
      application: { applicationVersion: '0.1.0', gitCommit: null },
      backupScope: 'DATABASE', origin: 'MANUAL', retentionClass: 'MANUAL',
      database: { engine: 'postgresql', serverVersion: '16.13', dumpVersion: '1.15', dumpToolVersion: '16.13', schemaVersion: '033_backup_worker_runtime' },
      contents: { database: { file: 'database.dump', bytes: dump.length, sha256: hash(dump) }, files: null },
      checksums: { file: 'checksums.sha256' },
    };
    const cwd = await mkdtemp(path.join(path.dirname(plaintextPath), 'fixture-'));
    await writeFile(path.join(cwd, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(path.join(cwd, 'database.dump'), dump);
    await writeFile(path.join(cwd, 'checksums.sha256'), hash(dump) + '  database.dump\n');
    execFileSync('tar', ['-cf', plaintextPath, 'manifest.json', 'database.dump', 'checksums.sha256'], { cwd });
  });
  vi.mocked(loadInstalledRecoveryCatalog).mockRejectedValueOnce(new Error('stop before target'));
  await expect(restore(source)).rejects.toThrow();
  expect(loadInstalledRecoveryCatalog).toHaveBeenCalledOnce();
  expect(db.query.mock.calls[1][1][1]).toBeNull();
  const values = db.query.mock.calls[2][1];
  expect(values[1]).toBe('FAILED');
  expect(JSON.parse(values[3])).toEqual({ backupId: id });
  expect(values.slice(5)).toEqual([id, key, pin, body.length]);
});
