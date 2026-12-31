import { describe, expect, it } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { engProfileV1, engProfileV2, engProfileV3 } from '../src/db/eng-acl-digest.js';
import { parseRestoreManifest } from '../src/modules/backup/restore/manifest.js';
import { inspectPackageArchive, parseChecksumSidecar, validateArchiveMemberName } from '../src/modules/backup/restore/archive.js';

const backupId = '11111111-2222-4333-8444-555555555555';

const validManifest = () => ({
  format: 'servora-backup',
  formatVersion: 1,
  backupId,
  createdAt: '2026-08-23T10:00:00.000Z',
  application: { applicationVersion: '0.1.0', gitCommit: null },
  backupScope: 'DATABASE',
  origin: 'SCHEDULED',
  retentionClass: 'DAILY',
  database: {
    engine: 'postgresql',
    serverVersion: '16.13',
    dumpVersion: '1.15',
    dumpToolVersion: '16.13',
    schemaVersion: '033_backup_worker_runtime',
  },
  contents: {
    database: { file: 'database.dump', bytes: 12, sha256: 'a'.repeat(64) },
    files: null,
  },
  checksums: { file: 'checksums.sha256' },
});

describe('BR7 restore manifest contract', () => {
  it('parses a strict V1 manifest and retains only typed fields', () => {
    const result = parseRestoreManifest({ ...validManifest(), unexpected: 'ignored' });

    expect(result.backupId).toBe(backupId);
    expect(result.database.schemaVersion).toBe('033_backup_worker_runtime');
    expect(result.contents.database.file).toBe('database.dump');
    expect(result).not.toHaveProperty('unexpected');
  });

  it('fails closed for a future manifest format before restore work', () => {
    expect(() => parseRestoreManifest({ ...validManifest(), formatVersion: 3 }))
      .toThrow(/newer than this restore tool/);
  });

  it.each([
    [engProfileV1, '087_eng_meeting_history'],
    [engProfileV2, '088_eng_declaration_guard'],
    [engProfileV2, '089_callback_source_evidence'],
    [engProfileV3, '090_eng_visit_ledger'],
  ] as const)('requires exact V5b profile, commit and checksum membership for format 2 (%s, %s)', (contract, schemaVersion) => {
    const { fencedAclDigest, ...platformProfile } = contract;
    const v2 = { ...validManifest(), formatVersion: 2, platformProfile,
      database: { ...validManifest().database, schemaVersion },
      application: { applicationVersion: '1', gitCommit: 'e'.repeat(40) } };
    expect(parseRestoreManifest(v2)).toMatchObject({ formatVersion: 2, platformProfile });
    for (const change of [{ platformProfile: null }, { platformProfile: contract },
      { database: { ...v2.database, schemaVersion: contract.profileVersion === 3
        ? '089_callback_source_evidence' : '090_eng_visit_ledger' } },
      { platformProfile: { ...platformProfile, activeAclDigest: fencedAclDigest } },
      { application: validManifest().application }, { formatVersion: 1 }]) {
      expect(() => parseRestoreManifest({ ...v2, ...change })).toThrow();
    }
    const components = 'a'.repeat(64) + '  database.dump\n';
    const manifest = 'b'.repeat(64) + '  manifest.json\n';
    expect(parseChecksumSidecar(components + manifest, false, 2)['manifest.json']).toBe('b'.repeat(64));
    expect(() => parseChecksumSidecar(components, false, 2)).toThrow();
    expect(() => parseChecksumSidecar(components + manifest + manifest, false, 2)).toThrow();
    expect(() => parseChecksumSidecar(components + manifest, false, 1)).toThrow();
  });

  it('accepts only the flat package members in the checksum sidecar', () => {
    expect(parseChecksumSidecar(
      `${'a'.repeat(64)}  database.dump\n`,
      false,
    )).toEqual({
      'database.dump': 'a'.repeat(64),
    });
  });

  it('rejects traversal, links and unexpected archive paths before extraction', () => {
    expect(() => validateArchiveMemberName('../database.dump')).toThrow(/traversal/);
    expect(() => validateArchiveMemberName('/tmp/database.dump')).toThrow(/absolute/);
    expect(() => validateArchiveMemberName('nested/database.dump')).toThrow(/unexpected/);
    expect(() => validateArchiveMemberName('database.dump')).not.toThrow();
  });

  it('rejects a symlink entry from the tar verbose listing before extraction', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'br7-archive-'));
    const archive = path.join(root, 'package.tar');
    const fakeTar = path.join(root, 'tar');
    await writeFile(archive, 'placeholder');
    await writeFile(fakeTar, `#!/bin/sh
if [ "$1" = "-tf" ]; then
  printf '%s\\n' manifest.json database.dump checksums.sha256
else
  printf '%s\\n' 'lrwxrwxrwx user group 0 2026-01-01 manifest.json -> /etc/passwd'
fi
`, { mode: 0o700 });
    await chmod(fakeTar, 0o700);
    try {
      await expect(inspectPackageArchive(archive, fakeTar)).rejects.toThrow(/non-regular/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
