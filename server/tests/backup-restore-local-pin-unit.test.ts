import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RestoreService } from '../src/modules/backup/restore/service.js';
import { decryptAgeArchive } from '../src/modules/backup/restore/decrypt.js';

vi.mock('node:fs/promises', async original => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, copyFile: vi.fn(fs.copyFile) };
});
vi.mock('../src/modules/backup/restore/decrypt.js', () => ({
  resolveOperatorIdentity: () => 'fixture',
  decryptAgeArchive: vi.fn(),
}));

const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
let root: string;
let source: string;
let service: RestoreService;

beforeEach(async () => {
  vi.clearAllMocks();
  root = await mkdtemp(path.join(os.tmpdir(), 'br7-local-pin-'));
  source = path.join(root, 'local.sbk.age');
  service = new RestoreService({ workspaceRoot: path.join(root, 'work') });
});

afterEach(async () => {
  try {
    expect(await readdir(path.join(root, 'work'))).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects a pin matching only the replacement source before decrypting the copied bytes', async () => {
  const original = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const replacement = Buffer.from('replacement');
  await writeFile(source, 'original');
  vi.mocked(copyFile).mockImplementationOnce(async (from, to) => {
    await original.copyFile(from, to);
    await writeFile(source, replacement);
  });
  await expect(service.verify({ archiveOrId: source, expectedSha256: hash(replacement) }))
    .rejects.toMatchObject({ code: 'RESTORE_CHECKSUM_FAILED' });
  expect(decryptAgeArchive).not.toHaveBeenCalled();
});

it('reports the size and digest of the staged bytes even if the source changes around the copy', async () => {
  const original = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  const dump = Buffer.from('test dump');
  const manifest = {
    format: 'servora-backup', formatVersion: 1, backupId: '11111111-2222-4333-8444-555555555555',
    createdAt: '2026-08-23T10:00:00.000Z', application: { applicationVersion: '0.1.0', gitCommit: null },
    backupScope: 'DATABASE', origin: 'MANUAL', retentionClass: 'MANUAL',
    database: { engine: 'postgresql', serverVersion: '16.13', dumpVersion: '1.15', dumpToolVersion: '16.13', schemaVersion: '033_backup_worker_runtime' },
    contents: { database: { file: 'database.dump', bytes: dump.length, sha256: hash(dump) }, files: null },
    checksums: { file: 'checksums.sha256' },
  };
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
  await writeFile(path.join(root, 'database.dump'), dump);
  await writeFile(path.join(root, 'checksums.sha256'), hash(dump) + '  database.dump\n');
  execFileSync('tar', ['-cf', 'fixture.tar', 'manifest.json', 'database.dump', 'checksums.sha256'], { cwd: root });
  const staged = Buffer.from('staged ciphertext');
  await writeFile(source, 'old');
  vi.mocked(copyFile).mockImplementationOnce(async (from, to) => {
    await writeFile(source, staged);
    await original.copyFile(from, to);
    await writeFile(source, 'new');
  });
  vi.mocked(decryptAgeArchive).mockImplementationOnce(async ({ ciphertextPath, plaintextPath }) => {
    expect(await readFile(ciphertextPath)).toEqual(staged);
    await original.copyFile(path.join(root, 'fixture.tar'), plaintextPath);
  });
  await expect(service.inspect({ archiveOrId: source, expectedSha256: hash(staged) }))
    .resolves.toMatchObject({ ciphertextBytes: staged.length, ciphertextSha256: hash(staged) });
});
